/* ============================================================
   INWO Engine — One Big Deck variant (official OBD)
   Rules source: World Domination Handbook v1.2 (Jan 2002)
   + project SPEC-RULES.md v2.0 corrections
   Exposes: window.Engine
   ============================================================ */
(function () {
'use strict';
var C = window.INWO_CARDS;
var E = {};
var S = null;

/* ---------------- utils ---------------- */
/* Semilla determinista (reto diario). Sin semilla usa Math.random en vivo
   (los tests lo stubean). */
var _seedFn=null;
function _rnd(){return _seedFn?_seedFn():Math.random();}
function mulberry(n){var st=(n>>>0)||1;return function(){st=(st+0x6D2B79F5)|0;var t=Math.imul(st^(st>>>15),1|st);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};}
E.setSeed=function(n){_seedFn=typeof n==='function'?n:mulberry(n);};
E.clearSeed=function(){_seedFn=null;};
function shuffle(a){for(var i=a.length-1;i>0;i--){var j=Math.floor(_rnd()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}return a;}
function d6(){return 1+Math.floor(_rnd()*6);}
function roll2d6(){
  var a=d6(), b=d6();
  /* Ultimo par de dados (para la animacion de dados de la UI). */
  if(S){ S.lastDice={a:a,b:b,sum:a+b,n:(S.rollSeq=(S.rollSeq||0)+1)}; }
  return a+b;
}
function clone(o){return JSON.parse(JSON.stringify(o));}
var OPPOSITES={'peaceful':'violent','violent':'peaceful','liberal':'conservative','conservative':'liberal','weird':'straight','straight':'weird'};
function isOpposite(a,b){return !!a&&!!b&&OPPOSITES[a]===b;}
function shareAlign(A,B){return shares(A,B);}
function shares(A,B){if(!A||!B)return false;for(var i=0;i<A.length;i++){if(B.indexOf(A[i])>=0)return true;}return false;}
function log(msg){S.log.push({t:S.turn,p:S.currentPid,msg:msg});if(S.log.length>500)S.log.splice(0,S.log.length-500);}

/* ---------------- card lookup ---------------- */
function card(ref){
  if(ref==null)return null;
  if(typeof ref==='number'&&C.cards[ref])return C.cards[ref];
  if(typeof ref==='string'){
    if(C.byId[ref])return C.byId[ref];
    var n=parseInt(ref,10);if(!isNaN(n)&&C.cards[n])return C.cards[n];
  }
  return null;
}

/* ---------------- tree helpers ---------------- */
/* P1-156 (L28): cuando un grupo SALE DE LA MESA (destruido, o devuelto a la mano
 * por Botched Contact/Sabotage), sus flechas extra (298/299) mueren con el.
 * Un takeover o una reorganizacion MUEVEN el grupo sin matarlo: ahi se conservan. */
function clearL18Extra(node){ if(!S||!S.l18extra)return; walk(node,function(n){ if(n.uid in S.l18extra) delete S.l18extra[n.uid]; }); }
function walk(node,fn){fn(node);for(var i=0;i<node.children.length;i++)walk(node.children[i],fn);}
function findInTree(node,uid){if(node.uid===uid)return node;for(var i=0;i<node.children.length;i++){var r=findInTree(node.children[i],uid);if(r)return r;}return null;}
function findNodeThatHas(node,uid){for(var i=0;i<node.children.length;i++){if(node.children[i].uid===uid)return node;var r=findNodeThatHas(node.children[i],uid);if(r)return r;}return null;}
function findNode(uid){
  for(var p=0;p<S.players.length;p++){
    var r=findInTree(S.players[p].structure,uid);if(r)return r;
  }
  return null;
}
function findOwnerPid(uid){
  for(var p=0;p<S.players.length;p++){if(findInTree(S.players[p].structure,uid))return p;}
  return -1;
}
/* P1-077 - buscador de Resources. Los Resources se guardan en `pl.resources`, un array
 * plano de entradas {uid:'r'+n, cardId, linkedTo, tokens, [drawHook], [stash]}, y NO en
 * el arbol de grupos, asi que findNode()/findOwnerPid() no los ven. Devuelve
 * {pid, entry} o null. Se recorre en el orden de los jugadores para que, si el mismo
 * uid se pidiera en dos mesas, gane la primera: los uid salen de un contador global
 * (S.uidCounter), asi que la colision no deberia ocurrir, pero el comportamiento queda
 * determinado en vez de depender del azar. NO se mete pl.resources dentro de findNode:
 * los nodos de grupo tienen `children`, `tokens` propio de grupo y se consumen en
 * spendGroupToken(), nodeAligns() y noTokensFlag(); una entrada de Resource no cumple
 * esa forma y romperia a todos esos consumidores a la vez. */
function findResourceEntry(uid){
  if(uid==null)return null;
  for(var p=0;p<S.players.length;p++){
    var rs=S.players[p].resources;
    for(var i=0;i<rs.length;i++){ if(rs[i].uid===uid) return {pid:p,entry:rs[i]}; }
  }
  return null;
}
function detach(parent,uid){
  for(var i=0;i<parent.children.length;i++){
    if(parent.children[i].uid===uid)return parent.children.splice(i,1)[0];
  }
  return null;
}
function subtreeList(node){var out=[];walk(node,function(n){if(n.cardId!=null)out.push(n);});return out;}
/* P1-023 — REGLA OFICIAL, inwo_rules_extracted.txt:373 (seccion "Control Arrows",
   p. 6): "Illuminati cards have four outgoing control arrows." Y :376-380 para
   cualquier otro grupo: "0 to 3 outgoing control arrows".

   DEFECTO: el discriminante era `cardId==null`, pero tras el setup la raiz YA
   TIENE cardId (el id-STRING de la faccion, que se le asigna al elegir el
   Illuminati). Medido sobre el mazo real: `cardId="bavarianilluminati1"` y
   `tokens:1`. Por tanto la rama de 4 flechas era INALCANZABLE en juego y el
   Illuminati tenia 3, una menos de las que manda el reglamento.

   El discriminante correcto es la IDENTIDAD con la raiz de alguna estructura,
   que es exactamente lo que la regla describe. No se anade ningun campo nuevo:
   la identidad ya es la unica fuente de verdad, y anadir `isRoot:true` a la
   raiz obligaria a mantenerlo sincronizado con cada sitio que construye la
   estructura. */
/* L18 - flechas de control salientes LIBRES de un grupo: las que le quedan
 * para controlar a otro grupo. P1-023 ya define la capacidad con maxChildren y
 * isOpenArrow; aqui solo se le da un nombre y se expone el registro de flechas
 * EXTRA que otorgan 298 y 299. El registro es POR JUEGO (S.l18extra, inicializado
 * junto a S.alignRetro) y va indexado por uid, el mismo molde que P1-011: asi
 * mover un grupo (E.moveGroup, E.organize) no pierde sus flechas extra y ningun
 * otro consumidor del motor tiene que enterarse de que existen. */
function extraArrowsOf(node){
  if(!node||!S||!S.l18extra)return 0;
  var v=S.l18extra[node.uid];
  return (typeof v==='number'&&v>0)?v:0;
}
/* {used, cap, free}: free es la magnitud que leen 298 y 299 ("outgoing control
 * arrows" del impreso). Se exporta como E.arrowCount para que la regresion afirme
 * el CONTADOR y no una linea de log. */
function outArrowsOf(node){
  var used=node.children.length, cap=maxChildren(node);
  return {used:used,cap:cap,free:cap-used,extra:extraArrowsOf(node),base:(isStructureRoot(node)?4:3)};
}
/* El "master" de un grupo segun el impreso ("that group or its master") es su
 * PADRE en el arbol de la Power Structure, y si cuelga directamente de la raiz
 * ese padre es la raiz, o sea el Illuminati. findNodeThatHas ya devuelve eso. */
function masterNodeOf(node){
  return findNodeThatHas(S.players[findOwnerPid(node.uid)].structure,node.uid);
}
/* ---------------------------------------------------------------- L21 -------
 * REGLA DE LAS CARTAS NEW WORLD ORDER. La clave de color es el campo `nwoColor`
 * que L16.b anadio al generador (14 cartas: 5 blue, 5 red, 4 yellow).
 *   - "Only one NWO card of each color can be in play" -> S.nwoInForce[color].
 *   - "the earlier one is discarded" -> se deshace su efecto y su carta sale.
 *   - "there can never be more than three NWO cards in effect at once" -> son
 *     tres colores, luego se cumple por construccion si el registro tiene 3.
 * Los modificadores permanentes se localizan por la etiqueta del nombre: */
function modFromCard21(mod, cardName){
  if(!mod||typeof mod.name!=='string'||!cardName)return false;
  /* coincidencia EXACTA o "Nombre (+N)": el nombre pelado lo usa 4540
   * ('Dictatorship') y ninguna NWO se llama asi, pero anteponer el prefijo
   * "Nombre (" evita que una carta captura otra que empiece por su nombre. */
  return mod.name===cardName||mod.name.indexOf(cardName+' (')===0;
}
function undoNwoOfColor21(color, prevRule21){
  if(!S||!S.nwoInForce)return null;
  var prev=S.nwoInForce[color];
  if(!prev)return null;
  var undone={card:prev.name,color:color,powerMods:0,resistanceMods:0,becomes:0,noTokens:0,alignRule:false,discarded:false};
  var prevCard=C.cards[prev.id]||null;
  var prevKind=(prevCard&&prevCard.effect)?prevCard.effect.kind:'';
  for(var qi=0;qi<S.players.length;qi++){
    var qRoot=S.players[qi].structure;
    walk(qRoot,function(n){
      if(n===qRoot)return; /* la raiz es el Illuminati, no es "un grupo" */
      if(Array.isArray(n.powerMods)){
        var b=n.powerMods.length;
        n.powerMods=n.powerMods.filter(function(m){return !modFromCard21(m,prev.name);});
        undone.powerMods+=b-n.powerMods.length;
      }
      if(Array.isArray(n.resistanceMods)){
        var b2=n.resistanceMods.length;
        n.resistanceMods=n.resistanceMods.filter(function(m){return !modFromCard21(m,prev.name);});
        undone.resistanceMods+=b2-n.resistanceMods.length;
      }
    });
  }
  /* La clausula `become` (339 / Political Correctness) ANADE la alineacion a
   * `alignsAdded` como texto pelado, SIN etiqueta de carta, asi que no se puede
   * filtrar por nombre. Por eso `applyBulkPower` registra que nodos toco cada
   * `become` de una carta NWO (ver el parche de abajo). */
  var bl=S.nwoBecome&&S.nwoBecome[prev.name];
  if(Array.isArray(bl))for(var k=0;k<bl.length;k++){
    var n2=findNode(bl[k].uid);
    if(n2&&Array.isArray(n2.alignsAdded)){
      var ix=n2.alignsAdded.indexOf(bl[k].align);
      if(ix>=0){n2.alignsAdded.splice(ix,1);undone.becomes++;}
    }
  }
  /* `noTokens` lo escribe UN solo sitio del motor (World Hunger, engine.js:4809),
   * asi que revertirlo no pisa el flag que otra carta hubiera puesto. */
  if(prevKind==='token_wither'){
    for(var wq=0;wq<S.players.length;wq++){
      var wRoot=S.players[wq].structure;
      walk(wRoot,function(n){
        if(n===wRoot)return;
        if(n.noTokens){n.noTokens=false;undone.noTokens++;}
      });
    }
  }
  if(S.alignRule&&prevRule21&&S.alignRule===prevRule21){
    delete S.alignRule;
    undone.alignRule=true;
  }
  /* "the earlier one is discarded": 255 Fear and Loathing es la unica NWO que se
   * deja expuesta en la mesa (engine.js:5114), asi que su carta se retira de
   * `exposedPlots` y va al descarte. `discardPlot` ademas abre la ventana de
   * suceso de 388 Stealing the Plans (P1-131): efecto colateral declarado. */
  if(prev.pid!=null&&prev.pid>=0&&prev.pid<S.players.length){
    var plPrev=S.players[prev.pid];
    var ex=plPrev.exposedPlots.indexOf(prev.id);
    if(ex>=0){plPrev.exposedPlots.splice(ex,1);discardPlot(prev.id,prev.pid);undone.discarded=true;}
  }
  delete S.nwoInForce[color];
  if(S.nwoBecome)delete S.nwoBecome[prev.name];
  return undone;
}
/* -------------------------------------------------------------------------- */

/* =================================================================== *
 * L22 — VENTANA DE NEGACION DE UN PLOT INMEDIATAMENTE ANTERIOR.
 * =================================================================== *
 * IMPRESO (Hoax y Secrets Man Was Not Meant to Know):
 *   "This card may be played immediately after any other Plot card is played,
 *    for any purpose. That card has no effect. Both cards are discarded."
 * IMPRESO (Computer Security):
 *   "This card completely negates any Plot card that concerns Computers or is
 *    used on a Computer group. It may be played at any time, as long as it used
 *    immediately after the other card is played."
 *
 * HALLAZGO DEL AUDIT: el motor NO tenia ningun registro del ultimo Plot jugado.
 * `lastPlot` solo aparecia como `out.lastPlotResult=`, que es el VALOR DE
 * RETORNO de E.playPlot, no estado; `pendingPlot` no existia. Sin registro no
 * hay forma de responder "inmediatamente despues de", luego L22 anade el
 * subsistema completo en S.pendingNegation.
 *
 * DISENO (por que la ventana se abre ANTES del switch de efectos):
 *   El Plot se ANUNCIA pero su efecto y su coste NO se aplican: se guarda el
 *   pedido en S.pendingNegation y E.playPlot retorna pronto. La carta SE QUEDA
 *   EN LA MANO (P1-126: una carta jugada sale de la mano exactamente UNA vez;
 *   aqui todavia no se ha jugado, luego la cola no debe tocarla, y el re-ingreso
 *   por E.playPlot no revienta con "Carta no esta en tu mano").
 *   - resolucion "pass": se re-invoca E.playPlot con noNegWindow -> el efecto y
 *     el coste se aplican entonces, y la carta sale de la mano por la cola P1-012.
 *   - resolucion "negate": el respondiente paga su coste, AMBAS cartas se
 *     descartan ("Both cards are discarded") y la Plot anulada no ha aplicado
 *     nada ("That card has no effect").
 *
 * POR QUE ES SEGURO PARA LAS SUITES EXISTENTES: si NADIE tiene en la mano una
 * carta de negacion aplicable NO se abre ventana y el Plot se aplica al
 * instante — el mismo criterio que openEventWindow (engine.js:3016), que solo
 * abre si P.responders.length. Con las 2 kinds nuevas solo las 3 cartas de L22
 * pueden responder, luego el comportamiento por defecto no cambia.
 *
 * POR QUE EL RESPONDIENTE JUEGA SU CARTA CON E.resolvePendingNegation Y NO CON
 * E.playPlot: para que la Plot anulada siga en la mano del actor, el respondiente
 * NO debe pasar por E.playPlot (re-entraria en la ventana y, sobre todo, la cola
 * P1-012 lo haria mal). Es la misma razon por la que las ventanas existentes se
 * resuelven con su propia API (E.resolvePendingEvent, E.resolvePendingRoll, ...).
 *
 * AMBITO DEL COSTE: el coste lo paga SIEMPRE el respondiente (quien juega la
 * carta de negacion), nunca el actor de la Plot anulada — el impreso de Hoax dice
 * "You must ALSO discard your OWN top undrawn Plot card", o sea el descarte es
 * del jugador de Hoax.
 */
function isNegationKind(eff){
  return !!(eff&&(eff.kind==='plot_negate_prev'||eff.kind==='plot_negate_computer'||eff.kind==='plot_negate_steal'));
}
/* DECLARACION DE INTERPRETACION (ya escrita en gen_cards.js, L22_FX): el
 * impreso de Computer Security es "any Plot card that concerns Computers or is
 * used on a Computer group". El reglamento no precisa mas, asi que se aceptan
 * las TRES lecturas y se declaran: (a) la Plot cuyo efecto exige o paga el
 * atributo computer, (b) la Plot cuyo texto impreso menciona "computer", (c) la
 * Plot cuyo objetivo declarado es un Computer group. */
function plotIsComputerPlot(c){
  if(!c)return false;
  var e=c.effect||{};
  if(e.payAttr==='computer')return true;
  if(e.requireAttr==='computer')return true;
  if(e.requireActionFromAttr==='computer')return true;
  if(Array.isArray(e.payAttrAny)&&e.payAttrAny.indexOf('computer')>=0)return true;
  if(Array.isArray(e.requireAttrAny)&&e.requireAttrAny.indexOf('computer')>=0)return true;
  if(Array.isArray(e.targetAttr)&&e.targetAttr.indexOf('computer')>=0)return true;
  if(/computer/i.test(String(c.text||'')))return true;
  return false;
}
/* COSTE "EN SECO" (precedente Embezzlement, engine.js:2964-2966): se comprueba
 * aqui para que la UI pueda razonar y la ventana siga ABIERTA para otro
 * jugador; se PAGA en payNegationCost, nunca antes. */
function negationCostWays(rpid,eff){
  var pl=S.players[rpid];
  var ways=[];
  if(!pl)return {ok:false,why:'ese jugador no existe',ways:ways};
  if(eff.costMode==='power6'){
    var need=eff.payMinPower||6,got=0;
    walk(pl.structure,function(n){
      if(need<=got)return;
      if(n===pl.structure)return;
      if(!n.tokens||n.tokens<1)return;
      if(noTokensFlag(n))return;
      var cc=card(n.cardId);
      if(!cc||cc.type!=='group')return;
      got+=curPower(n);
    });
    if(got>=(eff.payMinPower||6)&&(S.plotDeck.length>=(eff.topDiscard&&!eff.altCost?eff.topDiscard:0)))ways.push({via:'power',need:eff.payMinPower||6,got:got});
  }else if(eff.costMode==='illumAllOrDiscard2'){
    if(pl.illumTokens>=1)ways.push({via:'illumAll'});
    var nTop=eff.topDiscard||2;
    if(S.plotDeck.length>=nTop)ways.push({via:'topDiscard',n:nTop});
  }else if(eff.costMode==='illumAllGap'){
    if(pl.illumTokens<1)
      return {ok:false,why:'"You must spend all the Action tokens now on your Illuminati (minimum 1!)" — no tienes ninguna ficha de accion en tu Illuminati',ways:ways};
    if(S.plotDeck.length<1||S.groupDeck.length<1)
      return {ok:false,why:'"discard the top undrawn card from both your Plot and Groups decks" — uno de tus mazos esta vacio',ways:ways};
    ways.push({via:'illumAll'});
  }else if(eff.costMode==='groupOrIllum'){
    var nd=firstUsableAid(rpid,function(cc,nn){return hasAttr(cc,eff.payAttr,nn);});
    if(nd)ways.push({via:'grupo',uid:nd.uid,name:card(nd.cardId).name});
    var mc=illuCard(rpid);
    if(mc&&mc.effect&&mc.effect.code===eff.illumCode&&pl.illumTokens>=1)
      ways.push({via:'illuminati',name:mc.name});
  }else return {ok:false,why:'la carta no declara un coste (eff.costMode)',ways:ways};
  if(!ways.length){
    var why22;
    if(eff.costMode==='power6')why22='"action(s) by group(s) with a total power of at least '+(eff.payMinPower||6)+'" — tus grupos con ficha solo aportan Poder '+got;
    else if(eff.costMode==='illumAllOrDiscard2')why22='"spend all Action tokens on your Illuminati (minimum of 1!), or discard your top two undrawn Plot cards" — ni tienes ficha de accion en tu Illuminati ni te quedan '+nTop+' Plot en el mazo';
    else why22='"costs an action from the Network or any Computer group" — no tienes el Illuminati correcto ni un grupo Computer con ficha';
    return {ok:false,why:why22,ways:ways};
  }
  return {ok:true,ways:ways};
}
function payNegationCost(rpid,eff,via){
  var pl=S.players[rpid];
  var out={via:via.via};
  /* P1-144: Hoax imprime "You must ALSO discard your own top undrawn Plot card".
     Ese descarte NO es una via de coste (no trae eff.altCost), luego es
     OBLIGATORIO y se paga con CUALQUIER via. Secrets Man si trae altCost y su
     descarte lo paga el bloque de abajo, que es su via alternativa. La
     distincion sale del DATO, no del nombre de la carta. */
  if(eff.topDiscard&&!eff.altCost){
    var nxA=topOfDeck(S.plotDeck,eff.topDiscard);
    if(nxA.length<eff.topDiscard)
      throw new Error('"You must also discard your own top undrawn Plot card" — solo te quedan '+nxA.length+' Plot en el mazo');
    for(var mA=0;mA<nxA.length;mA++)S.plotDiscard.push(nxA[mA]);
    out.extraTop=nxA.length;
  }
  /* L30 — 18 and a Half Minute Gap: "discard the top undrawn card from both
     your Plot and Groups decks". Obligatorio, no es una via alternativa. */
  if(eff.gapDiscard){
    var gpP=topOfDeck(S.plotDeck,1);
    if(gpP.length<1)throw new Error('"discard the top undrawn card from both your Plot and Groups decks" — tu mazo de Plots esta vacio');
    S.plotDiscard.push(gpP[0]);
    var gpG=topOfDeck(S.groupDeck,1);
    if(gpG.length<1)throw new Error('"discard the top undrawn card from both your Plot and Groups decks" — tu mazo de Groups esta vacio');
    S.groupDiscard.push(gpG[0]);
    out.gapDiscard={plot:1,group:1};
  }
  if(via.via==='power'){
    var need=eff.payMinPower||6,used=[];
    walk(pl.structure,function(n){
      if(need<=0)return;
      if(n===pl.structure)return;
      if(!n.tokens||n.tokens<1)return;
      if(noTokensFlag(n))return;
      var cc=card(n.cardId);
      if(!cc||cc.type!=='group')return;
      need-=curPower(n);
      used.push(cc.name);
    });
    /* el gasto va DESPUES de recorrer: si algo lanzara, no se ha pagado nada
       (P1-033, el mismo criterio que case 'token_strip' de L4). */
    var gots=used.length;
    for(var i22=0;i22<gots;i22++){/* se re-resuelve con el mismo filtro, en orden */}
    var need2=eff.payMinPower||6;
    var uids=[];
    walk(pl.structure,function(n){
      if(need2<=0)return;
      if(n===pl.structure)return;
      if(!n.tokens||n.tokens<1)return;
      if(noTokensFlag(n))return;
      var cc=card(n.cardId);
      if(!cc||cc.type!=='group')return;
      need2-=curPower(n);
      uids.push(n.uid);
    });
    uids.forEach(function(u){spendGroupToken(rpid,u);});
    out.groups=used;
    return out;
  }
  if(via.via==='illumAll'){
    if(pl.illumTokens<1)throw new Error('ya no tienes fichas de accion en tu Illuminati');
    pl.illumTokens=0;   /* "all Action tokens currently on your Illuminati" */
    return out;
  }
  if(via.via==='topDiscard'){
    var n=via.n||2;
    var ixs=topOfDeck(S.plotDeck,n);
    if(ixs.length<n)throw new Error('no te quedan '+n+' Plot cards en el mazo para descartar');
    /* "without looking at them": van DIRECTAS a S.plotDiscard, sin discardPlot,
       porque discardPlot imprimiria sus nombres y abriria una ventana de suceso
       que el impreso aqui no pide. */
    for(var j22=0;j22<ixs.length;j22++)S.plotDiscard.push(ixs[j22]);
    out.discarded=ixs.length;
    return out;
  }
  if(via.via==='grupo'){
    spendGroupToken(rpid,via.uid);
    out.group=via.name;
    return out;
  }
  if(via.via==='illuminati'){
    if(pl.illumTokens<1)throw new Error('ya no tienes fichas de accion en tu Illuminati');
    pl.illumTokens--;
    out.illuminati=via.name;
    return out;
  }
  throw new Error('via de coste desconocida: '+via.via);
}
function negationAllowed(eff,pid,P){
  if(!isNegationKind(eff))return {ok:false,why:'no es una carta que pueda anular otra Plot'};
  if(pid===P.pid)return {ok:false,why:'la Plot que intentas anular la jugaste tu'};
  if(eff.kind==='plot_negate_computer'&&!plotIsComputerPlot(card(P.handIdx)))
    return {ok:false,why:'"any Plot card that concerns Computers or is used on a Computer group" — esa Plot no concierne a los Computers'};
  var w=negationCostWays(pid,eff);
  if(!w.ok)return {ok:false,why:w.why};
  return {ok:true,via:w.ways[0],ways:w.ways};
}
function negationWayLabel(eff,w){
  if(w.via==='power')return 'acciones de grupos con Poder total '+w.got+' (exige '+(w.need||6)+')';
  if(w.via==='illumAll')return 'todas las fichas de accion de tu Illuminati';
  if(w.via==='topDiscard')return 'descartar '+w.n+' Plot de la cima de tu mazo';
  if(w.via==='grupo')return 'accion de '+w.name;
  if(w.via==='illuminati')return 'accion de '+w.name;
  return w.via;
}
function isStructureRoot(node){
  if(!S||!S.players)return false;
  for(var i=0;i<S.players.length;i++)if(S.players[i].structure===node)return true;
  return false;
}
function maxChildren(node){return (isStructureRoot(node)?4:3)+extraArrowsOf(node);}
function isOpenArrow(node){
  /* open arrow = free OUTGOING slot on this group */
  if(node.cardId==null)return false;
  return node.children.length<maxChildren(node);
}
function openArrows(pid){
  var out=[];var pl=S.players[pid];
  walk(pl.structure,function(n){if(isOpenArrow(n))out.push(n.uid);});
  return out;
}
function depthOf(root,uid){
  /* depth 1 = direct puppet of Illuminati */
  function rec(n,d){if(n.uid===uid)return d;for(var i=0;i<n.children.length;i++){var r=rec(n.children[i],d+1);if(r>0)return r;}return 0;}
  return rec(root,0);
}
function positionBonus(pid,targetUid){
  var d=depthOf(S.players[pid].structure,targetUid);
  if(d===1)return 10;if(d===2)return 5;return 0;
}
function isNeutralUid(uid){
  for(var i=0;i<S.neutralArea.length;i++)if(S.neutralArea[i].uid===uid)return true;
  return false;
}
function curPower(node){
  var c=card(node.cardId);if(!c)return 0;
  var p=(typeof c.power==='number')?c.power:0;
  if(node.powerOverride!=null)p=node.powerOverride;
  /* L54 power_if_card (Church of Elvis). */
  if(c.effect&&c.effect.kind==='power_if_card'&&node.uid){
    var oP54=findOwnerPid(node.uid),hasP54=false,mineP54=false;
    for(var s54=0;s54<S.players.length;s54++){
      walk(S.players[s54].structure,function(x54){
        if(!hasP54&&x54.cardId!=null&&card(x54.cardId).id===c.effect.cardId){hasP54=true;if(s54===oP54)mineP54=true;}
      });
    }
    if(mineP54&&typeof c.effect.ctrl==='number')p=c.effect.ctrl;
    else if(hasP54&&typeof c.effect.alt==='number')p=c.effect.alt;
  }
  /* L2 / P1-028 — `powerMods`: modificadores ADITIVOS y apilables, distintos de
     `powerOverride` (que es un valor absoluto y por eso no admite "+2"). Se aplican
     DESPUES del override para que un "+2 de Dictatorship" sobreviva a un Anguish que
     fija el Poder a 1. Lo necesita la familia L2 (Dictatorship) y lo reserva
     plan.md L3 para el poder en masa ("+2 a todos los Corporates"). */
  var pm=(node&&Array.isArray(node.powerMods))?node.powerMods:null;
  if(pm)for(var m=0;m<pm.length;m++){ if(typeof pm[m].v==='number') p+=pm[m].v; }
  /* L35 — 394 Clipper Chip: "Increase the Power of all your Government groups
     by 2". Escaneo dinamico de los recursos del DUENO del nodo: si el grupo es
     Government y su dueno tiene el Clipper en juego, +2. 328 Celebrity
     Spokesman: "The Power of the Personality is increased to 4" — piso
     (solo sube, nunca baja). */
  if(node&&node.uid){
    var owCL=findOwnerPid(node.uid);
    if(owCL>=0){var rsCL=S.players[owCL]?S.players[owCL].resources:null;
      if(rsCL)for(var iCL=0;iCL<rsCL.length;iCL++){var ccCL=card(rsCL[iCL].cardId);
        if(ccCL&&ccCL.effect&&ccCL.effect.kind==='clipper_chip'&&hasAttr(c,'government',node)){p+=2;break;}}}
    if(node.powerFloor&&p<node.powerFloor)p=node.powerFloor;
    /* Unlimited: Video Games — "Gives +1 Power to all your other Computer groups!".
       Escaneo dinamico de la estructura del dueno; excluye el propio nodo. */
    if(hasAttr(c,'computer',node)){
      var owVG=findOwnerPid(node.uid);
      var stVG=owVG>=0&&S.players[owVG]?S.players[owVG].structure:null;
      if(stVG)walk(stVG,function(xVG){
        if(!xVG||xVG.cardId==null||xVG===node)return;
        var cVG=card(xVG.cardId);
        if(cVG&&cVG.effect&&cVG.effect.kind==='combo_bonus'&&cVG.effect.computerBoost)p+=Number(cVG.effect.computerBoost)||0;
      });
    }
  }
  /* L3b — 234 Currency Speculation: "The Power ... of any one of your Bank
     groups is tripled for its next action or defense". El x3 va al NODO y se
     borra al gastar la ficha del grupo (su accion) o al defenderse de verdad.
     `stat` distingue si el triple es de Poder o de Resistencia; aqui solo
     aplica cuando es de Poder, y nodeResistance() hace el otro caso. */
  if(node.tripled&&node.tripled.stat==='power')p*=3;
  /* L3b — 377 Sucked Dry and Cast Aside!: "by 4 for one action only". El dato
     queda en el nodo aunque la carta este BLOQUEADA (ver gen_cards.js L3B):
     el motor lo soporta para que la mecanic este lista cuando la cola de
     destruccion diferida exista, y para que el valor sea observable. */
  if(node.burstMul&&typeof node.burstMul.mul==='number')p*=node.burstMul.mul;
  /* L33 — 235 Cyborg Soldiers / 324 Necronomicon: "Power is doubled". */
  if(node.linkMul&&typeof node.linkMul==='number')p*=node.linkMul;
  /* L5c — 189 Albino Alligators: "+10 Power or Resistance (your choice) to any
     Weird group you control. If used with an action ... counts only for that
     action. If used for defense, the bonus lasts until the end of the current
     turn". El delta va al NODO (interpretacion 1 de gen_cards.js). En modo
     ACCION suma aqui; en modo DEFENSA lo suma computeStrength, porque defenderse
     con Poder no es atacar con Poder. nodeResistance() cubre los dos modos. */
  var tb=(node&&node.timedBoost)?node.timedBoost:null;
  if(tb&&typeof tb.v==='number'&&tb.stat==='power'&&tb.mode==='action')p+=tb.v;
  if(node.paralyzed)p=c.power||0; /* paralyze freezes abilities/tokens, power unchanged */
  return Math.max(0,p);
}

/* P1-011 — ¿Este nodo cuenta para las metas?
   Reglas oficiales (inwo_rules_extracted.txt):
   - Paralyze: "Control of a paralyzed Group does not count for any Goal."
   - Devastation: un grupo devastado "cannot get Action tokens and DO NOT COUNT
     TOWARD VICTORY" (librarian_result.txt:2151). El texto de règles lo repite:
     "the moved Group will then lose any Action tokens and cease to count toward
     victory" (líneas 681-682, al mover un grupo bajo un Place devastado).
   Antes estas dos comprobaciones vivían sueltas en cada recorrido de meta, y
   ningún recorrido miraba `devastated`: un grupo devastado seguía sumando para
   la victoria. Se centraliza aquí para que la regla exista en un solo sitio. */
/* P1-067 (L10) — `globalNeutral` es el MISMO tipo de regla, y por eso va AQUI y no
   en cada recorrido. 280 Hidden Influence y 310 Media Connections dicen "now has
   Global Power equal to its regular Power": es decir, el grupo DEJA de tener
   Global Power, y Global Power es exactamente "lo que aporta a las metas". Por eso
   se implementa como un termino mas de este unico gate, y no como un parche en los
   7 consumidores (countControlled, sumPeacefulPower, el goal de Criminal Overlords,
   alignsCovered, sumTotalPower, el recuento de iglesias de messiah y E.goalStatus):
   todos pasan por aqui, luego un termino los cubre a todos y no puede quedar uno
   olvidado. El flag lo escriben las cartas de L10 con kind 'link_effect'. */
function countsForGoals(nd){
  return nd.cardId!=null&&!nd.paralyzed&&!nd.devastated&&!nd.globalNeutral;
}

/* P1-011 — Poder con el que se defiende un objetivo.
   inwo_rules_extracted.txt:683-685: "While a Place is Devastated, its Power is
   halved (ROUND DOWN) against any Attack to Destroy." La reducción aplica SÓLO a
   los ataques de destrucción: un ataque de control sigue restando Resistencia.
   (Un nodo devastado siempre es un Place: sólo los Plots de tipo `disaster`, cuyo
   effect.target es 'place', escriben esa bandera.) */
function defenderPower(node,isDestroy){
  var p=curPower(node);
  if(isDestroy&&node.devastated)p=Math.floor(p/2);
  return Math.max(0,p);
}

/* P1-014 — Resistencia con la que se defiende un objetivo.
   El valor impreso vive en la CARTA, pero las cartas "Resistance Increase"
   (Commitment, Never Surrender) lo FIJAN sobre el grupo concreto mediante un link
   permanente. Antes computeStrength leia siempre `tCard.resistance`, asi que un
   link no podia cambiar la defensa real: la carta era la unica fuente de verdad.
   Ahora la fuente de verdad es el NODO y la carta solo es el valor por defecto.
   `node` puede venir a null (ataque contra una carta en la mano: no hay nodo), y
   en ese caso se cae a la carta. El 5 como ultimo recurso es el mismo valor por
   defecto que ya usaba el motor; no se introduce ninguna regla nueva. */
function nodeResistance(node,cardObj){
  /* L3b — 355 Resistance is Useless!: "the target groups Resistance is 0".
     Se comprueba ANTES que `resistanceOverride`, porque ese campo es un valor
     ABSOLUTO (Ango pincha la Resistencia en 1) y "su Resistencia es 0" tiene
     que ganar a un pin: si no, un grupo con Ango seria inmune a esta carta. */
  if(node&&node.resNullify)return 0;
  if(node&&node.resistanceOverride!=null)return node.resistanceOverride;
  var c=cardObj||(node?card(node.cardId):null);
  var r=(c&&typeof c.resistance==='number')?c.resistance:5;
  /* L62 — Gun Lobby: "Against any Liberal, Weird or Communist group, resistance
     is 10". Se evalua contra el bando atacante (atacante o ayudantes). */
  if(c&&S.attack){
    var ro62=bonusPart(c.effect,'resOverride');
    if(ro62&&(!ro62.vsAtk||atkSideMatches(ro62.vsAtk)))r=(Number(ro62.value)||0);
  }

  /* L3a — `resistanceMods`: deltas ADITIVOS y apilables, distintos de
     `resistanceOverride` (que es un valor absoluto, y por eso no admite
     un "+1"). Se anaden DESPUES del override para que el "+1 de cada
     Weird" de Principia Discordia sobreviva a un Anguish que fije la
     Resistencia. Mismo criterio que `powerMods` dentro de curPower. */
  var rm=(node&&Array.isArray(node.resistanceMods))?node.resistanceMods:null;
  if(rm)for(var mi=0;mi<rm.length;mi++){ if(typeof rm[mi].v==='number') r+=rm[mi].v; }
  /* L3b — la otra mitad de 234: el triple puede ser de Resistencia. */
  if(node&&node.tripled&&node.tripled.stat==='resistance')r*=3;
  /* L5c — 189 Albino Alligators, rama de RESISTENCIA. Aqui NO se distingue el
     modo: atacar nunca usa la Resistencia, asi que sumarla siempre es correcto
     (interpretacion 2: el modo lo decide el contexto, no el jugador). */
  if(node&&node.timedBoost&&node.timedBoost.stat==='resistance'&&typeof node.timedBoost.v==='number')r+=node.timedBoost.v;
  /* L35 — 393 Solidarity: "Double the Resistance of all groups." La marca vive
     en el nodo (la fija el Plot al resolverse, para TODOS los grupos en juego)
     y nodeResistance la multiplica mientras exista. */
  if(node&&node.solidarityX2)r*=2;
  return r;
}
/* P1-015 — ¿Con qué Poder cuenta este nodo para una META?
   Las reglas oficiales son SILENTES sobre si un cambio de Poder hecho por una Plot
   cuenta para la meta. La unica frase explicita de todo el mazo es la de las cartas
   "+10": "does not count toward any Goal". Aqui se aplica el criterio
   "excepcion explicita => NO cuenta; silencio => cuenta", porque el Poder actual de
   un grupo es su Poder.
   Y el criterio no rompe la excepcion "+10": esas cartas NO escriben nada en el
   nodo (su +10 vive solo en A.boosts / A.defBoosts, o la carta queda expuesta), asi
   que seguir leyendo a traves de curPower() las deja excluidas por construccion.
   Lo que si empieza a contar son los cambios PERMANENTES por link (Power Increase,
   Messiah, Angst), que si escriben en el nodo. */
function goalPower(nd){
  return curPower(nd);
}

/* P1-016 — Bonus de defensa PERSISTENTE contra los ataques de destruccion.
   Bodyguard (208) dice: "That Personality now has an extra +6 against any Attempt
   to Destroy, INCLUDING FURTHER ASSASSINATIONS." Su +6 cubre los dos casos, asi que
   va entero a `destroyBonus`.
   Talisman of Ahrimanes (382) dice: "an extra +2 against any further attack to
   destroy OR +10 against any further Assassination". Son DOS cifras distintas para
   dos clases de ataque, asi que NO se puede guardar un solo numero: +2 siempre,
   +10 solo cuando el ataque es un Assassination. De ahi los dos campos.
   El texto de la carta es la autoridad: Bodyguard no distingue, Talisman si.
   Se pliega siempre en det.defBoosts (ataque normal) o en defPower (Instant
   Attack) porque la formula de `total` tiene una invariante verificada por la
   prueba P1-005 y no admite un campo nuevo. */
function destroyDefenseBonus(node,isAssassination){
  if(!node)return 0;
  var b=0;
  /* L69 - Red Cross: "The Red Cross has such a good reputation that any attempt
     to destroy it suffers a -15 penalty." Es una propiedad de la CARTA mientras
     este en juego, no un link que alguien juegue encima (como el destroyBonus de
     Bodyguard/Talisman de P1-016), asi que se lee en el momento de defender.
     Se pliega con signo NEGATIVO: `b` se suma a det.defBoosts, que RESTA fuerza,
     asi que -15 le quita 15 al atacante. */
  if(node.cardId!=null){
    var own69=card(node.cardId);
    var dp69=own69&&(bonusPart(own69.effect,'destroyPenalty')||(own69.effect&&own69.effect.destroyPenalty));
    /* El dato guarda la PENALIZACION al atacante en negativo (Red Cross -15,
       China -20); defBoosts/defPower es una bonificacion a la DEFENSA, asi que
       se invierte el signo. */
    if(dp69)b-=(Number(dp69.value)||0);
  }
  if(typeof node.destroyBonus==='number')b+=node.destroyBonus;
  if(isAssassination&&typeof node.assassinationBonus==='number')b+=node.assassinationBonus;
  /* L35 — 411 Flying Saucer linkeado a una Personality: "+10 against any Attack
     to Destroy or Assassination". Escaneo dinamico: el bonus vive mientras el
     recurso siga enlazado al nodo; linkear, capturar o destruir no deja rastro
     escrito en el nodo. Cubre las tres rutas de llamada (computeStrength,
     instant assassination, ruta 8539). */
  if(node.uid){
    for(var qFS=0;qFS<S.players.length;qFS++){
      var rrFS=S.players[qFS].resources||[];
      for(var iFS=0;iFS<rrFS.length;iFS++){
        var rcFS=card(rrFS[iFS].cardId);
        if(rcFS&&rcFS.effect&&rcFS.effect.kind==='saucer_def'&&rrFS[iFS].linkedTo===node.uid)b+=10;
      }
    }
  }
  /* L37 — 392 Immortality Serum: "He also has +5 against ordinary attacks to destroy". */
  if(node.uid){
    for(var qSE=0;qSE<S.players.length;qSE++){
      var rrSE=S.players[qSE].resources||[];
      for(var iSE=0;iSE<rrSE.length;iSE++){
        var rcSE=card(rrSE[iSE].cardId);
        if(rcSE&&rcSE.effect&&rcSE.effect.kind==='serum_link'&&rrSE[iSE].linkedTo===node.uid)b+=5;
      }
    }
  }
  return b;
}
/* L35 — primera entrada de recurso de pid cuyo kind coincida (o null). */
function resEntryOf(pid,kind){
  var rs=(pid>=0&&S.players[pid])?S.players[pid].resources:null;
  if(!rs)return null;
  for(var i=0;i<rs.length;i++){
    var cc=card(rs[i].cardId);
    if(cc&&cc.effect&&cc.effect.kind===kind)return rs[i];
  }
  return null;
}
function illuCard(pid){return card(S.players[pid].illumId);}
function alignsOf(cardObj){return (cardObj&&cardObj.alignments)?cardObj.alignments:[];}
/* L2: los identificadores de alineacion son minusculas ("violent") porque asi los
   indexa la tabla OPPOSITES y asi los imprime el dato. Los mensajes al jugador
   los capitalizan. */
function cap(s){var t=String(s||'');return t.charAt(0).toUpperCase()+t.slice(1);}

/* L2 / P1-028 — BONIFICACION DE DEFENSA POR "CLOSENESS TO THE ILLUMINATI".
 * Las reglas oficiales la nombran por su nombre en dos sitios distintos:
 *   - :563-576, Attack to Destroy, punto 1: "Its closeness to the Illuminati still
 *     counts for defense, unless you're destroying one of your own Groups."
 *   - :572: "The target does not get a defense bonus for closeness to the Illuminati
 *     in this case." (el ataque a un grupo propio)
 * El bloque vivia ENTERRADO dentro de computeStrength, lo que impedia reutilizarlo
 * para el texto de las nueve cartas de L2 ("Add bonuses for its closeness to the
 * Illuminati if it belongs to a rival!"). Se extrae a una funcion: la regla debe
 * existir una sola vez, y ahora mismo existia en un solo sitio por accidente.
 *
 * Son +4 por cada alineacion que el objetivo comparte con su Illuminati, con dos
 * excepciones oficiales ya respetadas desde antes:
 *   - si el Illuminati es el Discordian y TODAS las compartidas son fanatic, no
 *     hay bonificacion (un Discordian no protege a los suyos por fanaticismo);
 *   - si el atacante es fanatic y la compartida es fanatic, tampoco: las reglas
 *     ("any two Fanatic Groups are opposite to each other") hacen que se anulen.
 *     Sin atacante (L2) no hay segundo caso que comprobar.
 * `notes` es opcional: cuando se pasa, la razon de cada +4 queda registrada en el
 * informe de fuerza, igual que antes de la extraccion. */
function closenessDefenseBonus(ownerPid,node,cardObj,attAligns,notes){
  if(ownerPid==null)return 0;
  var mc=illuCard(ownerPid);
  if(!mc)return 0;
  var mal=alignsOf(mc);
  if(!mal.length)return 0;
  var tgt=nodeAligns(node,cardObj||(node?card(node.cardId):null));
  var shared=[];
  for(var i=0;i<tgt.length;i++)if(mal.indexOf(tgt[i])>=0)shared.push(tgt[i]);
  if(!shared.length)return 0;
  if(mc.effect&&mc.effect.code==='discordian'){
    var allFanatic=true;
    for(var f=0;f<shared.length;f++)if(shared[f]!=='fanatic')allFanatic=false;
    if(allFanatic)return 0;
  }
  var b=0;
  for(var s=0;s<shared.length;s++){
    if(attAligns&&shared[s]==='fanatic'&&attAligns.indexOf('fanatic')>=0){
      if(notes)notes.push('Fanático vs Fanático: sin bonus maestro');
      continue;
    }
    b+=4;
    if(notes)notes.push('Cerca de su Illuminati ('+shared[s]+'): +4 de defensa');
  }
  return b;
}

/* P1-017 — Alineaciones y atributos de un NODO, no de su carta.
   Este es el mismo tipo de defecto que corrigieron nodeResistance() (P1-014) y
   goalPower() (P1-015): el motor leia la etiqueta de la CARTA, que es inmutable,
   en mas de 20 sitios, y por eso ninguna carta podia cambiar de verdad la
   ideologia o el atributo de un grupo en juego. El texto impreso de Dictatorship
   es claro: "It becomes Violent, if it was not already" — eso solo es ejecutable
   si el cambio vive en el nodo.
   `node` puede venir a null (ataque a una carta en la mano): entonces se cae a
   la carta, que es el valor por defecto. Igual que nodeResistance().
   SEMANTICA DE `*Added` = ADICION (union), NO reemplazo. Las cartas que
   existen en este mazo solo SUMAN: "becomes Violent, if it was not already",
   "becomes a Media group, if it was not already one". Guardar un array de
   añadidas en vez de una copia completa permite ademas que Backlash (idx 200,
   "Any one change in the target's alignment ... is undone") deshaga el cambio
   sin tener que conocer la carta que lo produjo.
    L2 / P1-028 — `alignsRemoved`: la primera mitad del texto de las nueve cartas
    "The target becomes permanently X. If it was <opposite>, that alignment is lost"
    necesita RESTAR una alineacion, y hasta ahora no habia ninguna mecanica de
    sustraccion en el motor. OJO DECLARADO: esta sola linea cambia el comportamiento
    de TODOS los consumidores de nodeAligns — la bonificacion +/-4 de los ataques,
    `shares`, `isOpposite` y el caso token_gift de §39. Es lo correcto (una
    alineacion que el texto dice que se ha perdido no debe seguir contando para
    nada) pero conviene tenerlo presente antes de tocar nodeAligns otra vez.
    La suma gana a la resta: si una alineacion esta a la vez en ambos arrays (por
    ejemplo una re-alineacion posterior) cuenta como presente. */
function nodeAligns(node,cardObj){
  var base=alignsOf(cardObj||(node?card(node.cardId):null)).slice();
  var add=(node&&Array.isArray(node.alignsAdded))?node.alignsAdded:null;
  if(add)for(var i=0;i<add.length;i++){
    var a=String(add[i]).toLowerCase();
    if(base.indexOf(a)<0)base.push(a);
  }
  var rem=(node&&Array.isArray(node.alignsRemoved))?node.alignsRemoved:null;
  if(rem&&rem.length){
    var kept=[];
    for(var k=0;k<base.length;k++){
      if(rem.indexOf(base[k])>=0&&(add||[]).indexOf(base[k])<0)continue;
      kept.push(base[k]);
    }
    base=kept;
  }
  /* L48 — puppet_align del MASTER (Ross Perot, Saturday Morning Cartoons): los
     titeres del grupo con el efecto leen sus alineaciones modificadas. */
  if(node&&S){
    var oPa=findOwnerPid(node.uid);
    if(oPa>=0){
      var parPa=findNodeThatHas(S.players[oPa].structure,node.uid);
      if(parPa&&parPa.cardId!=null){
        var pcPa=card(parPa.cardId);
        var pa=pcPa&&pcPa.effect&&pcPa.effect.kind==='puppet_align'?pcPa.effect:null;
        if(pa){
          if(Array.isArray(pa.add))pa.add.forEach(function(a48){var al48=String(a48).toLowerCase();if(base.indexOf(al48)<0)base.push(al48);});
          if(Array.isArray(pa.remove))pa.remove.forEach(function(r48){var rl48=String(r48).toLowerCase();var k48=base.indexOf(rl48);if(k48>=0)base.splice(k48,1);});
        }
      }
    }
  }
  /* L9 / 332 — Orbital Mind Control Lasers: el cambio "dura solo lo que resta
   * del turno del jugador actual". Las ediciones PERMANENTES viven en
   * alignsAdded/alignsRemoved; las TEMPORALES en alignsTmpAdded/alignsTmpRemoved
   * con un SELLO de turno (alignsTmpTurn). Se leen solo mientras el sello coincide
   * con S.turn, asi que caducan solas al empezar el turno siguiente y NO hace
   * falta barrer nada en E.endTurn: la caducidad es una consecuencia de la
   * comparacion, no un estado que haya que limpiar. Se aplican DESPUES de la
   * capa permanente para que un temporal pueda pisar a un permanente, y con la
   * misma regla "la suma gana a la resta" (L317) para que una re-alineacion
   * posterior en el mismo turno no quede anulada por una resta anterior. */
  if(S&&node&&node.alignsTmpTurn===S.turn){
    var tAdd=Array.isArray(node.alignsTmpAdded)?node.alignsTmpAdded:null;
    var tRem=Array.isArray(node.alignsTmpRemoved)?node.alignsTmpRemoved:null;
    if(tAdd)for(var t=0;t<tAdd.length;t++){
      var ta=String(tAdd[t]).toLowerCase();
      if(base.indexOf(ta)<0)base.push(ta);
    }
    if(tRem&&tRem.length){
      var tKept=[];
      for(var m=0;m<base.length;m++){
        if(tRem.indexOf(base[m])>=0&&(tAdd||[]).indexOf(base[m])<0)continue;
        tKept.push(base[m]);
      }
      base=tKept;
    }
  }
  /* L9 / 357 — Rewriting History: "Any one alignment of any DESTROYED group may
   * be retroactively added, removed, or reversed." Un grupo destruido NO tiene
   * nodo, asi que el overlay no puede vivir en el nodo como el de 332: vive a
   * nivel de CARTA en S.alignRetro ({cardId:{added:[],removed:[]}}). Se consulta
   * aqui como ultima capa para que affected a CUALQUIER nodo con ese cardId —
   * incluida una copia re-desplegada de la misma carta, que es justo lo que
   * "retroactively" implica. Se aplica DESPUES de la temporal porque es una
   * verdad permanente del mundo y no debecaducar con el turno; y con la misma
   * regla "la suma gana a la resta" que las otras capas. Los consumidores de
   * nodeAligns (bonificacion +/-4, shares, isOpposite, token_gift) reciben este
   * cambio sin ningun cableado extra. */
  if(S&&S.alignRetro&&node){
    var rt=S.alignRetro[node.cardId];
    if(rt){
      if(Array.isArray(rt.removed)&&rt.removed.length){
        var rKept=[];
        for(var r=0;r<base.length;r++){
          if(rt.removed.indexOf(base[r])>=0&&(rt.added||[]).indexOf(base[r])<0)continue;
          rKept.push(base[r]);
        }
        base=rKept;
      }
      if(Array.isArray(rt.added)){
        for(var r2=0;r2<rt.added.length;r2++){
          var ra=String(rt.added[r2]).toLowerCase();
          if(base.indexOf(ra)<0)base.push(ra);
        }
      }
    }
  }
  return base;
}
/* L9 / 357 — lector de overlays retroactivos para cartas SIN nodo. Un grupo
 * destruido no tiene nodo, asi que nodeAligns no puede responder por el, pero el
 * contador de metas (E.checkVictory / metas de "destruye N grupos de una
 * alineacion") SI necesita conocer la alineacion retroactiva de una carta
 * destruida. Esta funcion es la unica fuente de ese dato. */
function retroAlignsOf(cardId){
  var c=card(cardId);
  var base=alignsOf(c).slice();
  var rt=(S&&S.alignRetro&&S.alignRetro[cardId])||null;
  if(!rt)return base;
  if(Array.isArray(rt.removed)&&rt.removed.length){
    var kept=[];
    for(var k=0;k<base.length;k++){
      if(rt.removed.indexOf(base[k])>=0&&(rt.added||[]).indexOf(base[k])<0)continue;
      kept.push(base[k]);
    }
    base=kept;
  }
  if(Array.isArray(rt.added)){
    for(var i=0;i<rt.added.length;i++){
      var a=String(rt.added[i]).toLowerCase();
      if(base.indexOf(a)<0)base.push(a);
    }
  }
  return base;
}
function nodeAttrs(node,cardObj){
  var c=cardObj||(node?card(node.cardId):null);
  var base=attrList(c).slice();
  var add=(node&&Array.isArray(node.attrsAdded))?node.attrsAdded:null;
  if(add)for(var i=0;i<add.length;i++){
    var a=String(add[i]).toLowerCase();
    var dup=false;
    for(var j=0;j<base.length;j++)if(String(base[j]).toLowerCase()===a){dup=true;break;}
    if(!dup)base.push(a);
  }
  /* P1-127 (L16 / 253 Exposed!): `attrsRemoved` es el ESPEJO de `attrsAdded`.
   * El impreso dice "that group permanently loses its Secret status", o sea que la
   * perdida es del GRUPO, no de la carta: mientras la carta exista, el grupo ya no
   * la tiene. Se filtra aqui (y no solo en hasAttr) para que los 3 consumidores de
   * nodeAttrs lo vean igual: engine.js:1119, 3360 y 3400. Misma regla que el
   * filtro `rt.removed` de nodeAligns: "la suma gana a la resta", de modo que si un
   * atributo esta en attrsAdded y en attrsRemoved, manda attrsAdded. El nodo NO
   * trae el campo inicializado (mismo motivo que P1-068 con attrsAdded), asi que se
   * lee con la guarda Array.isArray. */
  var rem=(node&&Array.isArray(node.attrsRemoved))?node.attrsRemoved:null;
  if(rem&&rem.length){
    var kept=[];
    for(var k=0;k<base.length;k++){
      var bk=String(base[k]).toLowerCase(),drop=false;
      for(var r=0;r<rem.length;r++){
        if(String(rem[r]).toLowerCase()!==bk)continue;
        if(add&&add.some(function(x){return String(x).toLowerCase()===bk;}))continue;
        drop=true;break;
      }
      if(!drop)kept.push(base[k]);
    }
    base=kept;
  }
  return base;
}
/* Lee un atributo desde el nodo cuando existe. El 3.er parametro es OPCIONAL a
   proposito: las llamadas que solo tienen la carta (comprobaciones sobre cartas
   que aun no estan en juego) siguen siendo validas sin tocar. */
function nodeHasAlign(node,align){return nodeAligns(node).indexOf(align)>=0;}

/* ---------------- game creation ---------------- */
E.newGame=function(configs){
  configs=configs||[];
  S={
      phase:'setup',turn:0,round:1,currentPid:-1,turnCompleted:false,lastDice:null,rollSeq:0,
    players:[],groupDeck:[],plotDeck:[],groupDiscard:[],plotDiscard:[],
    neutralArea:[],attack:null,pendingAttack:null,pendingRoll:null,pendingEvent:null,pendingPeek:null,pendingDraw:null,pendingTurnStart:null,pendingAlignEdit:null,pendingResDestroy:null,pendingLyhf:null,pendingMask:null,pendingLips:null,pendingNegation:null,returnTurnTo:null,alignRetro:{},l18extra:{},alignRule:null,lastDestroyedResource:null,log:[],uidCounter:100,winner:null,
  goneForever:[],
    config:{goalCount:(configs.goalCount||12)},
    lastRoll:null
  };
  for(var i=0;i<C.cards.length;i++){
    var t=C.cards[i].type;
    if(t==='group'||t==='resource')S.groupDeck.push(i);
    else if(t==='plot')S.plotDeck.push(i);
  }
  shuffle(S.groupDeck);shuffle(S.plotDeck);
  for(var p=0;p<configs.length;p++){
    S.players.push({
      name:configs[p].name||('Player'+(p+1)),
      human:!!configs[p].human,
      illumId:null,illumTokens:0,
      usedResourceThisTurn:false,usedExtraDrawThisTurn:false,
      hand:[],structure:{uid:'p'+p+'-root',cardId:null,children:[]},
      /* L11: assassinatedBy es el registro PARALELO de destroyedByMe. destroyedByMe
         guarda SOLO el cardId (L2694) y NO dice COMO se destruyo la carta; 220 Clone
         y 287 Imposter exigen "una Personality que haya sido ASESINADA", no merely
         "destruida". Cambiar la forma de destroyedByMe rompere sus 3 consumidores
         (745 destroy_reduce, 981, 5580-5581) y el overlay retroactivo de 357 (5196),
         asi que se anade un array paralelo en vez de tocar el que ya existe.
         L11: no cambiar la forma de destroyedByMe; assassinados van aparte. */
      resources:[],exposedPlots:[],discards:[],destroyedByMe:[],destroyedIlluminati:[],assassinatedBy:[],
      /* P1-013: los Plots linkeados a un grupo se quedan en la mesa
         indefinidamente (OFFICIAL_RULES_FINDINGS §8: "Linked Plots ... remain
         on the table indefinitely"), a diferencia de un Plot exposure normal.
         Aqui se guarda {uid,cardId,linkedTo} para que el cambio siga visible y
         para poder deshacer el efecto si el grupo linkeado sale de la mesa. */
      linkedPlots:[],
      /* L31: 366 Senate Investigating Committee — "No player can be hit by more
         than one Senate Investigating Committee in a single game". Contador
         PERMANENTE (beginTurn no lo toca); 0 = nunca investigado. */
      senateHits:0,
      turnsCompleted:0,immuneFrom:{},pickedSecrets:[],revealedBy:[],
      flags:{autoTakeover:false,autoTakeoverBlocked:false,privilegedUsed:0}
    });
  }
  log('Nueva partida creada ('+S.players.length+' jugadores, meta básica '+S.config.goalCount+' grupos)');
  return clone(publicState());
};

/* ===================== L7 - INTRUSIÓN EN PLOTS OCULTOS =====================
 *
 * 303 Logic Bomb, 322 Mutual Betrayal, 386 The Auditor from Hell y 242
 * Double-Cross: cuatro cartas que giran alrededor de LO QUE HAY EN LA MANO DE
 * UN RIVAL. No son una quinta ventana de dados ni una sexta de sucesos: lo que
 * las distingue es que aquí "mirar" NO ES UN EFECTO, es una DECISIÓN.
 *
 * DECLARACIÓN 2 (la importante): al jugar la carta NO se aplica nada. Se abre
 * la ventana con la LISTA de Plot ocultas del rival y el efecto se aplica al
 * CERRAR, con lo que el jugador haya elegido. Es el mismo contrato de dos pasos
 * que las otras tres ventanas (§33 pendingAttack, §37 pendingRoll, §38
 * pendingEvent): jugar la carta de reacción NO cierra la ventana, el cierre es
 * un paso aparte. El motivo es que en el juego físico el jugador recibe las
 * cartas y las mira, y esa decisión no se puede automatizar; en esta versión web
 * el equivalente funcional es recibir la lista por índice y elegir.
 *
 * DECLARACIÓN 4 - "you must expose that card" (303): "expose" tiene dos
 * sentidos en el juego físico (dejar la carta boca arriba en la mesa / avisar al
 * rival de que la has cogido). Aquí sólo cabe el segundo: una carta no puede
 * estar a la vez en la mano del que roba y boca arriba sobre la mesa, y para el
 * primer sentido ya existe `pl.exposedPlots` (P1-025 saca del descarte las Plot
 * que se dejan sobre la mesa). El motor no inventa un estado imposible: la carta
 * robada va a la mano y la exposición se registra en `pl.revealedBy`, que es
 * información que ya no se puede deshacer y por tanto no es secreta.
 *
 * DECLARACIÓN 6 - 242 dice "Your opponent loses the card which let him spy on
 * you, and actions that powered it". Las dos mitades ya son ciertas sin hacer
 * nada: la ficha se cobra al jugar la carta espía (P1-022) y la carta espía va
 * sola a `S.plotDiscard` (P1-025). Lo único que faltaba -y lo único que esta
 * ventana implementa- es que NO pueda ver nada. */
var PEEK_KINDS=['peek_steal','peek_expose','peek_rob','peek_block','peek_discard','peek_choice'];

/* Una Plot OCULTA es una carta de tipo plot que está en la mano del rival y que
 * no está ya en su `exposedPlots` (es decir, no se ha dejado boca arriba). Esta
 * función es la ÚNICA definición del término en todo el motor: si otra familia
 * necesita "oculta", llama aquí y no reimplementa el filtro. */
function hiddenPlotsOf(pid){
  var pl=S.players[pid];
  if(!pl)return [];
  var out=[];
  for(var i=0;i<pl.hand.length;i++){
    if(pl.exposedPlots.indexOf(pl.hand[i])>=0)continue;
    var cc=C.cards[pl.hand[i]];
    if(cc&&cc.type==='plot')out.push(pl.hand[i]);
  }
  return out;
}

/* El rival se elige con `opts.rivalPid`; si no viene, se toma el primero que
 * tenga al menos una Plot oculta. Es la MISMA técnica que `alignFromTarget` de
 * 268 y que el arreglo de P1-034a para 278 Hex: se elige un objetivo que el
 * jugador puede ver, no un selector de rival nuevo que la UI todavía no tiene. */
function firstRivalWithHidden(pid){
  for(var q=0;q<S.players.length;q++){
    if(q===pid)continue;
    if(hiddenPlotsOf(q).length)return q;
  }
  return -1;
}

function openPeekWindow(rd){
  var P={kind:rd.kind,label:rd.label,byPid:rd.byPid,
    data:{byName:S.players[rd.byPid].name,rivalPid:rd.rivalPid,
          cards:hiddenPlotsOf(rd.rivalPid).slice(),
          /* L26: 187 deja descartar UNA de las vistas (`discardable`); 266 tiene DOS
           * etapas (`staged`), el rival elige y luego el dueno decide A CIEGAS.
           * `pickPos` es una POSICION dentro de `data.cards`: el nombre de la carta
           * elegida no sale nunca de aqui, que es lo que hace cierto el "without
           * looking" del impreso. */
          discardable:!!rd.discardable,staged:!!rd.staged,
          stage:rd.staged?1:0,pickPos:null},
    cancelledBy:null,responders:[]};
  /* Sólo responde 242 (peek_block) y sólo el dueño de las Plot espiadas: es el
     que el texto llama "your hidden Plot cards". Se recorre TODAS las manos,
     igual que las otras ventanas, para que la ventana pueda seguir abierta. */
  for(var q=0;q<S.players.length;q++){
    if(q!==rd.rivalPid)continue;
    var h=S.players[q].hand;
    for(var i=0;i<h.length;i++){
      var k=(C.cards[h[i]]||{}).effect;
      if(k&&k.kind==='peek_block'){
        P.responders.push({pid:q,name:S.players[q].name,cardIdx:h[i],cardName:C.cards[h[i]].name});
        break;
      }
    }
  }
  S.pendingPeek=P;
  log('VENTANA DE ESPIONAJE ABIERTA: '+P.label);
  return true;
}

/* Cierra la ventana y aplica la decisión. `act` es lo que elige el jugador:
 *   {steal:<indice>}       303 y 386, "choose one to take for yourself"
 *   {exposeAll:true}       386, "or expose them all!"
 *   {exposeEqual:<n>}      322, "expose any or all of them, as long as you also
 *                          expose an equal number of your own Plots"
 *   null / {}              no hacer nada: el texto dice "you MAY", y el motor no
 *                          puede obligar a decidir (DECLARACIÓN 5).
 * La verdad de lo que se ha gastado y de la carta que se ha perdido es
 * responsabilidad de quien la jugó (P1-022 / P1-025); aquí sólo se resuelve la
 * decisión.
 *   {discardOne:<indice>}  L26 · 187 Agent in Place, "pick one for him to discard"
 *   {janitorPick:<pos>}     L26 · 266 George the Janitor, ETAPA 1 (el rival elige;
 *                           `pos` es la POSICION en la lista, no el indice de carta)
 *   {janitorBlind:'picked'|'rest'} L26 · 266 ETAPA 2 (el dueno decide sin mirar)
 * `actorPid` es OPCIONAL: si viene, se exige que quien actue sea exactamente a quien
 * el impreso nombra en cada etapa; si no viene, no se comprueba (LIMITACION
 * DECLARADA, y es lo que deja intactos a 303/322/386/242, que llamaban con un solo
 * argumento). */
function closePendingPeek(act,actorPid){
  var P=S.pendingPeek;
  if(!P)return null;
  S.pendingPeek=null;
  var d=P.data,res=null,me=S.players[P.byPid],them=S.players[d.rivalPid];
  /* L26: 187 y 266 NO imprimen "expose all" ni "roba": solo lo que dicen. Sin esta
   * guarda, las ramas generales de abajo dejarian hacer con estas dos cartas cosas que
   * el texto no autoriza. 242 Double-Cross manda siempre, asi que se comprueba `!cancelledBy`
   * antes: si el rival lo ha anulado, la ventana va a su rama, no a esta. */
  if(!P.cancelledBy&&(d.discardable||d.staged)&&
     !(act&&(act.discardOne!=null||act.janitorPick!=null||act.janitorBlind!=null))){
    res={ok:true,reason:'no se ha hecho nada con lo que se vio'};
  }else if(P.cancelledBy){
    log('DOUBLE-CROSS: '+P.cancelledBy.cardName+' de '+P.cancelledBy.name+
        ' anula a '+me.name+': no ve ninguna de las Plot de '+them.name);
    res={ok:false,cancelled:true,reason:'anulado por '+P.cancelledBy.cardName,by:me.name};
  }else if(act&&act.exposeAll){
    var nAll=0;
    for(var i=0;i<d.cards.length;i++){
      var ixA=d.cards[i];
      var aA=them.hand.indexOf(ixA);
      if(aA>=0)them.hand.splice(aA,1);
      me.exposedPlots.push(ixA);
      them.revealedBy.push(ixA);
      nAll++;
    }
    log(me.name+' expone las '+nAll+' Plot ocultas de '+them.name);
    res={ok:true,exposed:nAll,of:them.name};
  }else if(act&&act.exposeEqual!=null){
    /* DECLARACIÓN 5: se acota el número pedido al máximo que el texto permite,
       que es `min(ocultas del rival, Plot propias sin exponer)`, y se admite el
       cero porque el texto dice "you MAY". */
    var mineLeft=0,jK=0;
    for(jK=0;jK<me.hand.length;jK++){
      if(C.cards[me.hand[jK]]&&C.cards[me.hand[jK]].type==='plot'&&
         me.exposedPlots.indexOf(me.hand[jK])<0)mineLeft++;
    }
    var want=Math.max(0,Math.min(Math.floor(act.exposeEqual),d.cards.length,mineLeft));
    var mine=0,took=0;
    for(var j=0;j<me.hand.length&&mine<want;j++){
      var mx=me.hand[j];
      var mc=C.cards[mx];
      if(mc&&mc.type==='plot'&&me.exposedPlots.indexOf(mx)<0){
        me.exposedPlots.push(mx);
        me.revealedBy.push(mx);
        mine++;
      }
    }
    for(var k=0;k<d.cards.length&&took<mine;k++){
      var tx=d.cards[k];
      var b=them.hand.indexOf(tx);
      if(b>=0)them.hand.splice(b,1);
      me.exposedPlots.push(tx);
      them.revealedBy.push(tx);
      took++;
    }
    log(me.name+' expone '+took+' Plot de '+them.name+' y '+mine+' propias, en número igual');
    res={ok:true,exposedTheirs:took,exposedMine:mine,of:them.name};
  }else if(act&&act.steal!=null){
    var si=act.steal;
    if(d.cards.indexOf(si)<0){
      res={ok:false,reason:'esa Plot no estaba entre las que viste'};
    }else{
      var sa=them.hand.indexOf(si);
      if(sa>=0)them.hand.splice(sa,1);
      me.hand.push(si);
      them.revealedBy.push(si);
      log(me.name+' roba '+card(si).name+' de las Plot ocultas de '+them.name+' (queda expuesta)');
      res={ok:true,stolen:card(si).name,from:them.name,to:me.name};
    }
  }else if(d.staged&&d.stage===1&&act&&act.janitorPick!=null){
    /* L26 · 266 George the Janitor, ETAPA 1: "That rival must now pick one of his
     * hidden Plot cards". El RIVAL elige y la ventana SIGUE ABIERTA, porque el
     * impreso anade una segunda decision que es mia ("Now you decide..."). Solo se
     * guarda la POSICION dentro de `data.cards`: el nombre de la carta elegida no
     * sale de aqui, que es lo que hace cierto el "without looking". */
    var jpos=Number(act.janitorPick);
    if(actorPid!=null&&actorPid!==d.rivalPid){
      S.pendingPeek=P;   /* P1-155: una respuesta RECHAZADA no cierra la ventana */
      res={ok:false,reason:'la Plot oculta la elige el rival espiado, no tu'};
    }else if(!(jpos>=0&&jpos<d.cards.length)){
      S.pendingPeek=P;
      res={ok:false,reason:'elegiste una posicion que no estaba entre las que habia'};
    }else{
      d.pickPos=jpos;
      d.stage=2;
      S.pendingPeek=P;
      res={ok:null,pending:true,stage:2,restCount:Math.max(0,d.cards.length-1),
        reason:'el rival ya ha elegido; ahora decides sin mirar'};
    }
  }else if(d.staged&&d.stage===2&&act&&act.janitorBlind!=null){
    /* L26 · 266 George the Janitor, ETAPA 2: "Now you decide (without looking)
     * whether he must expose that card, or expose all his other hidden Plots."
     * Se resuelve de una vez: se recorren TODAS las vistas y se exponen las que
     * toque segun la eleccion. "all his OTHER hidden Plots" no es un error de
     * redaccion: son opciones excluyentes, y en las dos la Plot expuesta sale de la
     * mano — que es el modelo que ya usa la rama `exposeAll` de esta misma funcion:
     * una Plot esta oculta mientras esta en la mano, y expuesta se aparta. */
    if(actorPid!=null&&actorPid!==P.byPid){
      S.pendingPeek=P;   /* P1-155 */
      res={ok:false,reason:'la ultima decision es de quien abrio la ventana'};
    }else if(act.janitorBlind!=='picked'&&act.janitorBlind!=='rest'){
      S.pendingPeek=P;
      res={ok:false,reason:'indica "picked" o "rest" para saber que se expone'};
    }else{
      var wantOne=act.janitorBlind==='picked',nJ=0;
      for(var qJ=0;qJ<d.cards.length;qJ++){
        /* P1-156: SOLO sale de la mano la Plot que se expone. Una Plot esta oculta
         * mientras esta en la mano (es el modelo de la rama `exposeAll`), asi que
         * arranquar las demas seria dejar de esconder justamente lo que el jugador
         * eligio NO ver: la rama "rest" tiene que dejar intacta la elegida. */
        if((qJ===d.pickPos)!==wantOne)continue;
        var tq=d.cards[qJ],atJ=them.hand.indexOf(tq);
        if(atJ>=0)them.hand.splice(atJ,1);
        me.exposedPlots.push(tq);
        them.revealedBy.push(tq);
        nJ++;
      }
      log(me.name+' obliga a '+them.name+' a exponer '+nJ+' Plot oculta(s) ('+
          (wantOne?'solo la que habia elegido':'todas menos la que habia elegido')+')');
      res={ok:true,exposed:nJ,of:them.name,choice:wantOne?'picked':'rest'};
    }
  }else if(d.discardable&&act&&act.discardOne!=null){
    /* L26 · 187 Agent in Place: "pick one for him to discard!". Aqui SI se usa
     * `discardPlot` (P1-025), al reves que la quema a ciegas de 395: el rival SI
     * tiene que enterarse de lo que pierde, y `discardPlot` es el unico punto de
     * entrada al descarte de Plot. */
    var di=act.discardOne;
    if(d.cards.indexOf(di)<0){
      S.pendingPeek=P;   /* P1-155 */
      res={ok:false,reason:'esa Plot no estaba entre las que viste'};
    }else{
      var atD=them.hand.indexOf(di);
      if(atD>=0)them.hand.splice(atD,1);
      them.revealedBy.push(di);
      discardPlot(di,d.rivalPid);
      log(me.name+' hace que '+them.name+' descarte '+card(di).name);
      res={ok:true,discarded:card(di).name,from:them.name,by:me.name};
    }
  }else if(d.staged&&d.stage===1&&act&&act.janitorBlind!=null){
    /* P1-157: en ETAPA 1 el rival AUN NO ha elegido, asi que la decision a ciegas no
     * tiene sentido. Se rechaza en vez de caer en el "no hacer nada" de abajo, porque
     * ese cerraria la ventana y dejaria al rival sin poder elegir nunca. */
    S.pendingPeek=P;
    res={ok:false,reason:'todavia no se puede decidir: primero el rival elige una'};
  }else if(d.staged&&d.stage===2&&act&&act.janitorPick!=null){
    /* Al reves: en ETAPA 2 la eleccion del rival YA esta hecha y es irrevocable, porque
     * "Now you decide" es la segunda parte del mismo impreso. */
    S.pendingPeek=P;
    res={ok:false,reason:'el rival ya ha elegido: ahora te toca decidir a ti sin mirar'};
  }else{
    res={ok:true,reason:'no se ha hecho nada con lo que se vio'};
  }
  var outP=publicState();
  outP.lastPlotResult=res;
  return outP;
}

/* Cierre de la ventana desde fuera del motor (la UI y la IA). Es idempotente:
 * llamarlo dos veces con la ventana ya cerrada no rompe nada. */
E.resolvePendingPeek=function(act,actorPid){
  if(!S.pendingPeek){
    var out0=publicState();
    out0.lastPlotResult={ok:false,reason:'No hay ninguna espionaje pendiente'};
    return out0;
  }
  /* L26: 266 George the Janitor reparte la ventana en DOS etapas y cada una la
   * resuelve un jugador distinto, asi que el actor se propaga. Sigue siendo
   * opcional: los kinds antiguos funcionan igual sin el. */
  return closePendingPeek(act||null,actorPid==null?null:actorPid);
};

function publicState(){
  return {
    phase:S.phase,turn:S.turn,round:S.round,currentPid:S.currentPid,
    winner:S.winner,config:S.config,lastRoll:S.lastRoll,lastDice:S.lastDice||null,
    lastResultText:S.lastResultText||null,
    /* P1-016: se expone el ataque pendiente para que la UI pueda ofrecer la
       ventana de reaccion. Es null en el 99% de las partidas, porque la ventana
       solo se abre si alguien tiene en la mano una carta de cancelacion. */
    pendingAttack:S.pendingAttack?{pid:S.pendingAttack.pid,cardName:S.pendingAttack.cardName,targetName:S.pendingAttack.tc.name,targetUid:S.pendingAttack.tUid,cancelled:S.pendingAttack.cancelled||null}:null,
    /* P1-024: idem para la ventana de RODADERO (post-tirada, pre-efecto). */
    pendingRoll:S.pendingRoll?{label:S.pendingRoll.label,target:S.pendingRoll.target,klass:S.pendingRoll.klass,
      attackerPid:S.pendingRoll.pid,roll:S.pendingRoll.roll,total:S.pendingRoll.total,
      success:!!S.pendingRoll.success,mods:S.pendingRoll.mods.slice(),
      reroll:S.pendingRoll.reroll?{card:S.pendingRoll.reroll.cardName,penalty:S.pendingRoll.reroll.penalty||0}:null,
      cancelled:S.pendingRoll.cancelled?{card:S.pendingRoll.cancelled.cardName,by:S.pendingRoll.cancelled.name}:null,
      responders:S.pendingRoll.responders?S.pendingRoll.responders.slice():[]}:null,
    /* P1-027: la ventana de SUCESO de carta (no de dados). Se proyecta campo a
     * campo como las otras dos: `data` lleva inside el indice de la Plot en
     * disputa y las fichas internas de la respuesta, y nada de eso debe salir
     * al cliente tal cual. */
    pendingEvent:S.pendingEvent?{kind:S.pendingEvent.kind,label:S.pendingEvent.label,
      byPid:S.pendingEvent.byPid,
      byName:S.pendingEvent.data?S.pendingEvent.data.byName:'',
      cardName:S.pendingEvent.data&&S.pendingEvent.data.cardIdx!=null?card(S.pendingEvent.data.cardIdx).name:'',
      claimed:!!(S.pendingEvent.data&&S.pendingEvent.data.claimed),
      taken:!!(S.pendingEvent.data&&S.pendingEvent.data.taken),
      responders:S.pendingEvent.responders?S.pendingEvent.responders.slice():[]}:null,
    /* L22: la ventana de NEGACION. Se proyecta sin los indices internos de Se proyecta sin los indices internos de
     * carta del respondiente (cada uno lleva ya su nombre), igual que la
     * ventana de suceso de arriba. */
    pendingNegation:S.pendingNegation?{cardName:S.pendingNegation.cardName,
      cardKind:S.pendingNegation.cardKind,byPid:S.pendingNegation.pid,
      byName:S.players[S.pendingNegation.pid]?S.players[S.pendingNegation.pid].name:'',
      negators:S.pendingNegation.negs.map(function(x){return {pid:x.pid,name:x.name,cardName:x.cardName,via:x.via};}),negKind:null}:null,
    /* L7: la ventana de ESPIONAJE. Se proyecta la lista como indices y nombres,
     * nunca como objetos carta, y `cancelledBy` es publico porque 242 lo
     * anula desde fuera. */
    pendingPeek:S.pendingPeek?{kind:S.pendingPeek.kind,label:S.pendingPeek.label,
      byPid:S.pendingPeek.byPid,byName:S.pendingPeek.data.byName,
      rivalPid:S.pendingPeek.data.rivalPid,
      rivalName:S.players[S.pendingPeek.data.rivalPid]?S.players[S.pendingPeek.data.rivalPid].name:'',
      cards:(function(){
        /* L26: 266 George the Janitor imprime "Now you decide (without looking)".
         * El dueno de la ventana NO puede ver las Plot, porque las elige el rival. La
         * lista se proyecta solo mientras quien la mira es el rival.
         * P1-152 (L26): el filtro mira SOLO la etapa, no el jugador. Filtrar por
         * `S.currentPid` (como hacia la primera version de L26) era un error de
         * LOGICA, no de seguridad: 266 George the Janitor se juega "at any time", asi
         * que puede abrirse con el turno del dueno, y en ese caso `currentPid` no era
         * ni el dueno ni el rival -> las cartas NO se proyectaban -> el rival no tenia
         * ningun boton para elegir y la ventana quedaba ATASCADA sin salida. En la
         * etapa 1 las cartas son del RIVAL y son las que el rival tiene que ver, asi
         * que se proyectan siempre.
         *
         * LIMITACION DECLARADA: solo la etapa 2 oculta las cartas, que es donde el
         * dueno decide "without looking" y donde no hay nada que ver. En la etapa 1 el
         * dueno del janitor PUEDE ver en su pantalla las cartas que elige el rival,
         * porque la pantalla es compartida y no hay modo de ocultarlas a una persona
         * sin impedirle al rival elegir. En un mazo local eso es un pacto de "no
         * mires", no una barrera tecnica. Los kinds antiguos NO pasan por aqui:
         * `staged` es falso y su proyeccion queda igual que antes. */
        var dp=S.pendingPeek.data;
        if(dp.staged&&dp.stage===2)return [];
        return dp.cards.map(function(ix){return {idx:ix,name:card(ix).name};});
      })(),
      /* El numero de Plot que el rival tiene ocultas. Es un RECUENTO, no un nombre,
       * asi que no filtra nada, y es lo unico que la UI necesita para pintar la etapa 2
       * ("ya ha elegido una de sus N Plot ocultas") sinProjection de cartas. */
      restCount:S.pendingPeek.data.cards.length,
      /* La etapa y los recuentos SI se proyectan: son lo que la UI necesita para
       * pintar "el rival elige" y "tu decides sin mirar", y no filtran nada. La
       * POSICION elegida (`pickPos`) NO se proyecta nunca: revelaria cual eligio. */
      stage:S.pendingPeek.data.staged?S.pendingPeek.data.stage:0,
      staged:!!S.pendingPeek.data.staged,
      discardable:!!S.pendingPeek.data.discardable,
      cancelledBy:S.pendingPeek.cancelledBy?{card:S.pendingPeek.cancelledBy.cardName,by:S.pendingPeek.cancelledBy.name}:null,
      responders:S.pendingPeek.responders?S.pendingPeek.responders.slice():[]}:null,
    /* L31 — la ventana de la pelea instigada (300 Let's You and Him Fight). El
     * dueno ve las dos cartas robadas al rival: son las que decide entre
     * descartar y devolver. Las cartas YA NO estan en la mano del rival. */
    pendingLyhf:S.pendingLyhf?{byPid:S.pendingLyhf.byPid,
      byName:S.players[S.pendingLyhf.byPid]?S.players[S.pendingLyhf.byPid].name:'?',
      rivalPid:S.pendingLyhf.rivalPid,
      rivalName:S.players[S.pendingLyhf.rivalPid]?S.players[S.pendingLyhf.rivalPid].name:'?',
      cards:S.pendingLyhf.cards.map(function(ixL){return {idx:ixL,name:card(ixL).name,type:card(ixL).type};})}:null,

    pendingLips:S.pendingLips?{byPid:S.pendingLips.byPid,byName:S.players[S.pendingLips.byPid].name,attackerName:S.pendingLips.attackerName,targetName:S.pendingLips.targetName}:null,
    /* L37 — ventana de Cover-Up + penalizacion del Ark (para las barras de la UI). */
    pendingCoverup:S.pendingCoverup?{byPid:S.pendingCoverup.byPid,byName:S.players[S.pendingCoverup.byPid].name,attackerName:S.pendingCoverup.attackerName,targetName:S.pendingCoverup.targetName}:null,
    arkPenalty:S.arkPenalty?{pid:S.arkPenalty.pid,name:S.players[S.arkPenalty.pid].name}:null,
    pendingMask:S.pendingMask?{byPid:S.pendingMask.byPid,byName:S.players[S.pendingMask.byPid].name,side:S.pendingMask.side,pw:S.pendingMask.pw,total:S.pendingMask.total}:null, /* L8b: la ventana de robo es INTIMA del jugador que roba (233/367 eligen entre sus
  * propias cartas), al reves que pendingPeek que es de un rival. Se proyecta
  * entero solo para el dueno: los indices de carta son de SU mazo y ningun otro
  * jugador debe verlos. El hook ya sabe que las cartas son las que el mira. */
 pendingDraw:S.pendingDraw?(S.pendingDraw.byPid===S.currentPid?{
   kind:S.pendingDraw.kind,hook:S.pendingDraw.hookCard,hookUid:S.pendingDraw.hookUid,
    mode:S.pendingDraw.kind==='cropcircles'?'search':(S.pendingDraw.pick>1?'choose3':'choose1'),
    exchanged:!!S.pendingDraw.exchanged,max:S.pendingDraw.max||null,
   cards:S.pendingDraw.pool.map(function(ix){return {idx:ix,name:card(ix).name};})
 }:null):null,
    /* L8c — 405: la ventana de comienzo de turno se proyecta SIN la mano de nadie:
     * el UI decide su boton desde SU propia mano (que ya esta proyectada). */
    pendingTurnStart:S.pendingTurnStart?{forPid:S.pendingTurnStart.forPid,
      forName:S.players[S.pendingTurnStart.forPid]?S.players[S.pendingTurnStart.forPid].name:'?'}:null,
    /* L9 / 332 — solo se proyecta QUIEN tiene la ventana abierta. El objetivo, la
     * operacion y la alineacion elegidas los elige el jugador dueño; no hacen falta
     * para que la UI ofrezca los controles, y no se filtra ninguna mano. */
    pendingAlignEdit:S.pendingAlignEdit?{byPid:S.pendingAlignEdit.byPid,
      byName:S.players[S.pendingAlignEdit.byPid]?S.players[S.pendingAlignEdit.byPid].name:'?'}:null,
    /* L9 — la MISMA lista de 10 alineaciones oficiales que valida applyAlignEdit.
     * Se proyecta para que la UI ofrezca el desplegable SIN duplicar la constante:
     * si las dos copias divergieran, el motor rechazaria la eleccion y el jugador
     * veria una opcion que nunca funciona. */
    canonAlignments:CANON_ALIGNMENTS.slice(),
    players:S.players.map(function(pl,i){
      return {
        idx:i,name:pl.name,human:pl.human,illumId:pl.illumId,
        illumTokens:pl.illumTokens,hand:pl.hand.slice(),
        autoUsed:!!(pl.flags&&pl.flags.autoTakeover),
        drewPlot:!!(pl.flags&&pl.flags.plotDrawn),
    nephewsExtra:!!(pl.flags&&(pl.flags.nephewsExtra|0)>0),
        drewGroup:!!(pl.flags&&pl.flags.groupDrawn),
        /* P1-026: la UI necesita saber si el ataque privilegiado ya se gasto. */
        privilegedUsed:(pl.flags&&pl.flags.privilegedUsed)||0,
        handCounts:{plots:pl.hand.filter(function(ix){return card(ix)&&card(ix).type==='plot';}).length,
                    groups:pl.hand.filter(function(ix){return card(ix)&&card(ix).type!=='plot';}).length},
        structure:clone(pl.structure),
        resources:clone(pl.resources),
        exposedPlots:pl.exposedPlots.slice(),
    linkedPlots:(pl.linkedPlots||[]).map(function(lp){return {uid:lp.uid,cardId:lp.cardId,linkedTo:lp.linkedTo};}),
        discards:pl.discards.slice(),
        turnsCompleted:pl.turnsCompleted,
        immuneFrom:clone(pl.immuneFrom),
        controlledCount:countControlled(pl)
      };
    }),
    deckCounts:{group:S.groupDeck.length,plot:S.plotDeck.length,
                groupDiscard:S.groupDiscard.length,plotDiscard:S.plotDiscard.length},
    neutralArea:clone(S.neutralArea),
    attack:S.attack?clone(S.attack):null,
    log:S.log.slice(-400),
    pendingResDestroy:S.pendingResDestroy?{byPid:S.pendingResDestroy.byPid,
      byName:S.players[S.pendingResDestroy.byPid]?S.players[S.pendingResDestroy.byPid].name:'?'}:null,
     returnTurnTo:S.returnTurnTo==null?null:S.returnTurnTo,
     seizeUsed:S.players.map(function(p14){return!!(p14.flags&&p14.flags.seizeTimeUsed);}),
    extraArrows:clone(S.l18extra),
  /* L21: que carta New World Order esta en vigor por color (hasta 3). */
  nwoInForce:clone(S.nwoInForce||{}),
    victoryStatus:victoryStatus()
  };
}
function countControlled(pl){
  var n=0;walk(pl.structure,function(nd){if(countsForGoals(nd))n++;});
  /* L35 — 286 The Corporate Masters: "Any Corporate group with a Power of 4 or
     more counts double toward your total number of groups". Recorrido segunda
     pasada: los nodos calificados se cuentan OTRA vez (no toca eliminations ni
     publicState distinto del progreso de victoria). */
  if(pl.flags&&pl.flags.corpMasters){
    walk(pl.structure,function(nd){
      if(!countsForGoals(nd))return;
      var cc=card(nd.cardId);
      /* corporate puede venir como alineacion impresa o como atributo (hasAttr
         solo mira atributos/nodos) */
      var isCorp=hasAttr(cc,'corporate',nd)||((cc.alignments||[]).indexOf('corporate')>=0);
      if(cc&&isCorp&&curPower(nd)>=4)n++;
    });
  }
  return n;
}
function victoryStatus(){
  var out=[];
  for(var p=0;p<S.players.length;p++){
    var pl=S.players[p];var ic=illuCard(p);if(!ic)continue;
    var st={pid:p,name:pl.name,goal:goalText(ic),progress:{}};
    var g=ic.goal||{type:'basic'};
    st.progress.groups=countControlled(pl)+'/'+effectiveGoalCount(p);
    if(g.type==='destroy_reduce')st.progress.destroyed=pl.destroyedByMe.length+'/'+(g.winAt||8);
    if(g.type==='peaceful_power_in_play')st.progress.peacefulPower=sumPeacefulPower(pl)+'/'+(g.total||30);
    if(g.type==='power_total')st.progress.powerTotal=sumTotalPower(pl)+'/'+(g.total||0);
    /* P1-010: la clave se llama `goalCards` y no `pick3`. `pick3` era el
       residuo de la lectura equivocada ("3 grupos especiales") y la UI lo
       imprimia tal cual, de modo que el jugador leia "pick3 0/3" y creia
       que tenia que controlar 3 grupos. */
    if(g.type==='goal_cards')st.progress.goalCards=ufoProgress(p);
    if(g.magicResourceCountsAsGroup)st.progress.magicResources=magicResourceGroups(pl);
    out.push(st);
  }
  return out;
}
/* P1-009: la meta de Shangri-La cuenta los grupos pacíficos "in play,
   regardless of who controls them" (texto oficial), así que se suman TODAS las
   estructuras y el área neutral, no sólo la del jugador evaluado. */
function sumPeacefulPower(){
  var tot=0;
  function take(nd){
    if(nd.cardId==null)return;var c=card(nd.cardId);
    /* P1-017: se lee la IDEOLOGIA del nodo, no la de la carta. */
    if(countsForGoals(nd)&&nodeAligns(nd).indexOf('peaceful')>=0&&(typeof c.power==='number'))tot+=goalPower(nd);
  }
  for(var i=0;i<S.players.length;i++)walk(S.players[i].structure,take);
  (S.neutralArea||[]).forEach(take);
  return tot;
}
/* ==== P1-010 — CORRECCION DE LA META UFOs (P0: la meta estaba mal transcrita) ====
   La version anterior elegia 3 GRUPOS AL AZAR en startGame() y la meta exigia
   controlarlos. Eso no coincide con ninguna fuente:
     - Carta UFOs: "GOAL: The UFOs can have up to 3 different Goal cards in play,
       and win with any of them."
     - inwo_rules_extracted.txt:979-991 -> "Goal Cards: These are a type of Plot
       card". Las Goal cards son PLOTS, no grupos secretos.
     - inwo_rules_extracted.txt:938-944 -> "No player may have more than one Goal
       card in his hand"; si robas una excedente debes descartar; si un Plot queda
       expuesto y tienes demasiadas Goal cards, se descarta.
     - librarian_result.txt:2186 -> la Goal se REVELA (no se juega) al declarar
       victoria; si el intento falla vuelve a la mano EXPESTA.
   Ademas la meta de los UFOs "no se puede combinar con goal cards" (VFAQ:1354),
   lo que reconcilia las dos frases: la meta de los UFOs ES revelar una Goal card.
   Y el dataset si contiene las Goal cards oficiales (7 cartas effect.kind='goal'). */
function isGoalCardIdx(ix){
  var c=C.cards[ix];
  return !!(c&&c.type==='plot'&&c.effect&&c.effect.kind==='goal');
}
function goalCardsIn(pl){return (pl.hand||[]).filter(isGoalCardIdx);}
/* Limite de Goal cards en mano. El dato oficial es "one", con una excepcion
   explicita: Alternate Goals ("You may possess two Goal cards"). */
function goalHandLimitOf(pl){
  var held=goalCardsIn(pl);
  var two=held.some(function(ix){return C.cards[ix].name==='Alternate Goals';});
  if(!two)return 1;
  /* L15 — "This Goal cannot be combined with other Goals in any way." (294 Kill
   * for Peace, 297 Let Them Eat Cake!, 343 Power to the People, 393 The Hand of
   * Madness, 407 Up Against the Wall).
   * `Alternate Goals` ("You may possess two Goal cards") es la UNICA carta que
   * autoriza un segundo hueco, asi que la clausula se implementa aqui y no en el
   * evaluador del objetivo: basta con que una de esas 5 este en mano para que el
   * limite siga siendo 1. Se aplica sobre la REGLA (limite) y no sobre el
   * contenido de la mano: el jugador puede tener las dos cartas, y es el propio
   * motor el que descarta el exceso al final del turno (enforceGoalHandLimit,
   * P1-014), que ya sabe que con limite 1 "cualquier sola carta Goal es legal" y
   * por eso no decide cual conviene. Asi no se introduce ningun caso especial
   * nuevo de descarte. */
  for(var i=0;i<held.length;i++){
    var ef=C.cards[held[i]].effect;
    if(ef&&ef.goalCombo)return 1;
  }
  return 2;
}
/* P1-014 — correccion de un bug de P1-010: al descartar el exceso de Goal
   cards NO se puede descartar `Alternate Goals` mientras queden otras. Esa carta
   es la que AUTORIZA el segundo hueco ("You may possess two Goal cards"); si se
   va primero, el motor se queda con 2 Goal cards sin la carta que justifica
   tener 2, o sea un estado imposible (sin ella el limite es 1).
   El bug estaba en DOS sitios con codigo duplicado (reparto inicial y endTurn);
   se centraliza aqui para que no vuelvan a divergir. Se detectó porque el test
   de P1-010 encontro 2 cartas Goal supervivientes y ninguna era Alternate Goals.
   Cuando el limite es 1 se conserva la primera en orden de mano: cualquier
   sola carta Goal es legal, asi que NO se decide por el motor cual conviene. */
function enforceGoalHandLimit(pl,prefix){
  var lim=goalHandLimitOf(pl);
  var held=goalCardsIn(pl);
  if(held.length<=lim)return 0;
  var ALT='Alternate Goals';
  var drop;
  if(lim===2){
    var keep=held.filter(function(ix){return C.cards[ix].name===ALT;});
    var others=held.filter(function(ix){return C.cards[ix].name!==ALT;});
    keep=keep.concat(others.slice(0,1));
    drop=held.filter(function(ix){return keep.indexOf(ix)<0;});
  }else{
    drop=held.slice(lim);
  }
  drop.forEach(function(gx){
    /* P1-027: el que descarta es el dueno de `pl`. Se busca por indice para no
       cambiar la firma de enforceGoalHandLimit (la llaman dos sitios). */
    removeFromHand(pl,gx);discardPlot(gx,S.players.indexOf(pl));
    log(prefix+card(gx).name+' descartada (máx '+lim+' Goal cards)');
  });
  return drop.length;
}
function ufoProgress(pid){
  var pl=S.players[pid];if(!pl)return '0/3';
  var ic=illuCard(pid);
  var max=(ic&&ic.goal&&ic.goal.max)?ic.goal.max:3;
  return goalCardsIn(pl).length+'/'+max;
}
/* P1-010: conteo de grupos con un doble declarado (usado por las Goal cards que
   sustituyen la meta basica). Maximo 3 dobles por carta, igual que las metas. */
function basicWithDouble(pl,dbl,label){
  var n=0,doubled=0,seen={};
  walk(pl.structure,function(nd){
    if(nd.cardId==null||nd.paralyzed)return;var g=card(nd.cardId);n++;
    if(doubleQualifies(nd,g,dbl)&&doubled<3&&!seen[g.id]){seen[g.id]=1;doubled++;n++;}
  });
  var goal=S.config.goalCount;
  return {met:n>=goal,count:n,goal:goal,how:label+': '+n+'/'+goal+' grupos'};
}
/* L15 (2026-10) — LAS 5 "GOAL CARDS DE COMBINACION" (294, 297, 343, 393, 407).
 * IMPRESO (294 Kill for Peace, literal):
 *   "Destroy Violent groups, and control Peaceful groups, in any of the
 *    following combinations: Destroy 2 Violent, control 6 Peaceful /
 *    Destroy 3 Violent, control 5 Peaceful / Destroy 4 Violent, control 4
 *    Peaceful / Destroy 5 Violent, control 3 Peaceful / Destroy 6 Violent,
 *    control 1 Peaceful. This Goal cannot be combined with other Goals in any way."
 * Las 5 impresionan la MISMA tabla de 5 filas (2+6, 3+5, 4+4, 5+3, 6+1 —
 * siempre 8) y solo cambian el par de alineaciones, que viaja en
 * effect.goalCombo. "in any of the following combinations" = basta UNA fila.
 *
 * POR QUE DATA-DRIVEN Y NO 5 RAMAS POR NOMBRE: Criminal Overlords, Hail Eris! y
 * Fratricide SI son 3 efectos distintos y por eso tienen 3 ramas. Estas 5 tienen
 * un unico efecto parametrizado, asi que el par de alineaciones se lee del
 * dataset. Si una 6a Goal card de combinacion apareciese, no necesitaria codigo.
 *
 * LA CLAUSULA "cannot be combined" NO SE EVALUA AQUI: es una restriccion de mazo y
 * vive en goalHandLimitOf (arriba). El objetivo es independiente de ella. */
var GOAL_COMBO_ROWS=[[2,6],[3,5],[4,4],[5,3],[6,1]];
/* Grupos de una alineacion que el jugador ha DESTRUIDO, contados desde
 * destroyedByMe. P1-011/L11 fijo que destroyedByMe guarda SOLO el cardId (sin
 * decir como murio la carta y sin nodo), asi que la unica fuente posible de la
 * alineacion de una carta destruida es retroAlignsOf(), que ademas ya aplica el
 * overlay retroactivo de 357 Rewriting History (L9). No hace falta ningun caso
 * especial para 220 Clone / 227 Counter-Revolution / 287 Impostor / 309: su
 * "The original X no longer counts as destroyed for the goals of whoever destroyed
 * it" ya esta implementado BORRANDO el original de destroyedByMe, asi que este
 * contador los respeta por construccion. Se deduplica por cardId porque nada lo
 * garantiza y un doble conteo haria cumplir una fila antes de tiempo. */
function destroyedAlignCount(pl,align){
  var list=pl.destroyedByMe||[],seen={},n=0;
  for(var i=0;i<list.length;i++){
    var id=list[i],k='c'+id;
    if(seen[k])continue;
    seen[k]=1;
    if(retroAlignsOf(id).indexOf(align)>=0)n++;
  }
  return n;
}
/* Grupos de una alineacion que el jugador CONTROLA ahora mismo. countsForGoals es
 * la unica puerta de "cuenta para una meta" (engine.js:171, 7 consumidores) y
 * nodeAligns aplica los overlays de alineacion VIVOS (L9) — exactamente el mismo
 * par de filtros que usa la rama de Criminal Overlords, para que un grupo al que
 * L9 le quito Violent no cuente como Violent destruido ni como controlado. */
function controlledAlignCount(pl,align){
  var n=0;
  walk(pl.structure,function(nd){
    if(!countsForGoals(nd))return;
    if(nodeAligns(nd,card(nd.cardId)).indexOf(align)>=0)n++;
  });
  return n;
}
function goalComboObjective(combo,pl,cname){
  var d=destroyedAlignCount(pl,combo.destroy);
  var k=controlledAlignCount(pl,combo.control);
  var best=null,i,r;
  /* Las filas estan en orden descendente de "destruidas"; la primera que se
   * cumple es la que se anuncia. El criterio es >= en AMBOS lados ("Destroy 2
   * Violent, control 6 Peaceful" se cumple con 3 y 6 tambien), y "any of" hace
   * legitimo parar en la primera. */
  for(i=0;i<GOAL_COMBO_ROWS.length;i++){
    r=GOAL_COMBO_ROWS[i];
    if(d>=r[0]&&k>=r[1]){best=r;break;}
  }
  var cells=GOAL_COMBO_ROWS.map(function(row){
    return 'D'+row[0]+'/C'+row[1]+((d>=row[0]&&k>=row[1])?'*':'');
  }).join(' ');
  return {met:!!best,count:d,goal:best?best[0]:8,
          destroyedAlign:d,controlledAlign:k,comboRows:cells,
          how:cname+': '+cells+' ['+d+' '+combo.destroy+' destruidos, '+k+' '+
              combo.control+' controlados]'+
              (best?' - COMBINACION CUMPLIDA (Destroy '+best[0]+' '+combo.destroy+
                    ', control '+best[1]+' '+combo.control+')'
                   :' - ninguna combinacion cumplida')};
}
/* P1-010: objetivos de las 7 Goal cards del mazo. El texto impreso es la
   autoridad (se cita en cada rama); no se inventa ninguna mecanica. "Alternate
   Goals", "Military-Industrial Complex", "Peace in Our Time" y "World War
   Three" NO son condiciones de victoria sino modificadores permanentes del
   juego en curso: declararlas no puede evaluarse todavia, asi que se declaran
   explicitamente como no implementadas en vez de fingir una victoria. */
function goalCardObjective(ix,pid){
  var c=C.cards[ix];var pl=S.players[pid];var name=c?c.name:'';
  /* L15: la rama data-driven de las 5 metas de combinacion va PRIMERO porque su
   * disparador es un campo del dataset (`effect.goalCombo`), no el nombre. Asi
   * anadir una 6a carta de este tipo no requiere tocar este switch, y ninguna de
   * las 5 puede caer por su nombre en una rama fija. */
  if(c&&c.effect&&c.effect.goalCombo)return goalComboObjective(c.effect.goalCombo,pl,c.name);
  if(name==='Criminal Overlords'){
    /* "Any group that is both Violent and Criminal counts double toward your
       total number of groups" */
    var n=0,dbl=0,seen={};
    walk(pl.structure,function(nd){
    if(!countsForGoals(nd))return;var g=card(nd.cardId);n++;
      var a=nodeAligns(nd,g);
      if(a.indexOf('violent')>=0&&a.indexOf('criminal')>=0&&dbl<3&&!seen[g.id]){seen[g.id]=1;dbl++;n++;}
    });
    var goal=S.config.goalCount;
    return {met:n>=goal,count:n,goal:goal,
            how:'Criminal Overlords: '+n+'/'+goal+' grupos (Violent y Criminal cuentan doble)'};
  }
  if(name==='Hail Eris!'){
    /* "Any Weird group with a power of 3 or more counts double toward your total
       number of groups" */
    return basicWithDouble(pl,{align:'weird',powerAtLeast:3},'Hail Eris!');
  }
  if(name==='Fratricide'){
    /* "Destroy two other Illuminati groups!" — para destruir un Illuminati hay que
       quitarle su ultimo titere (texto impreso). */
    var downed=(pl.destroyedIlluminati||[]).length;
    return {met:downed>=2,count:downed,goal:2,
            how:'Fratricide: '+downed+'/2 Illuminati rivales destruidos'};
  }
  return {implemented:false,
          reason:'"'+name+'" no es una condicion de victoria: es un modificador permanente del juego en curso, todavia no implementado'};
}
/* Las 10 ideologías canónicas del World Domination Handbook. Se declaran de
   forma explícita (no derivadas del dataset) porque una meta que dependa de
   "cubrir todas las alineaciones" debe ser estable aunque una transcripción
   venga incompleta: un objetivo imposible por datos ausentes es peor que un
   objetivo declaradamente no evaluable. */
var CANON_ALIGNMENTS=['conservative','corporate','criminal','fanatic','government','liberal','peaceful','straight','violent','weird'];

/*    P1-008: goalText() solo probaba tipos de meta que NO existen en el dataset
   (destroy / peaceful_power / pick3), por lo que la UI mostraba "Meta básica"
   para los 9 Illuminati. Ahora cada tipo declarado en cards.js tiene texto. */
function goalText(ic){
  var g=ic.goal;
  var baseGoal=(S&&S.config)?S.config.goalCount:12;
  if(!g)return 'Controlar '+baseGoal+' grupos';
  switch(g.type){
    case 'power_total':
      return 'Poder total de tus grupos ≥ '+g.total+(g.needEachAlign?' y al menos un grupo de cada una de las 10 ideologías':'');
    case 'destroy_reduce':
      return 'Meta de '+g.winAt+' grupos; cada grupo que destruyas reduce en '+(g.reducePerDestroy||1)+' la cantidad de grupos que debes controlar (o destruye '+g.winAt+' directamente)';
    case 'peaceful_power_in_play':
      return 'Poder pacífico en juego ≥ '+g.total;
    case 'goal_cards':
      /* P1-010: antes decia "Controlar tus N grupos especiales", que era la meta
         inventada. La carta dice "up to 3 different Goal cards in play". */
      return 'Tener cartas Goal en juego (hasta '+g.max+'); ganas al revelar cualquiera de ellas';
    case 'basic':
    default:
      var t='Controlar '+baseGoal+' grupos';
      if(g.double){
        if(g.double.attr)t+='; un grupo con el atributo '+g.double.attr+' cuenta doble';
        else if(g.double.align)t+='; un grupo '+g.double.align+' cuenta doble';
        if(g.double.powerAtLeast!=null)t+=' (Poder ≥ '+g.double.powerAtLeast+')';
      }
      if(g.magicResourceCountsAsGroup)t+='; tus recursos Mágicos cuentan como grupos';
      return t;
  }
}
function alignsCovered(pl){
  var set={};
  walk(pl.structure,function(nd){
    if(!countsForGoals(nd))return;var c=card(nd.cardId);
    nodeAligns(nd,c).forEach(function(a){set[a]=true;});
  });
  return set;
}
function sumTotalPower(pl){
  var tot=0;
  walk(pl.structure,function(nd){
    if(!countsForGoals(nd))return;
    tot+=goalPower(nd); /* P1-015: ver goalPower() — el Poder actual del nodo */
  });
  return tot;
}
function magicResourceGroups(pl){
  var n=0;
  (pl.resources||[]).forEach(function(r){
    var c=card(r.cardId);if(!c)return;
    var a=attrList(c);
    for(var i=0;i<a.length;i++){
      if(String(a[i]).toLowerCase()==='magic'){n++;return;}
    }
  });
  return n;
}
/* P1-009: misma corrección AND→OR que en bonusTargetMatches. El texto de los
   Gnomes de Zurich dice "Any Corporate group OR Bank with a Power of 4 or more
   counts double" y el dato es {align:'corporate',attr:'bank',powerAtLeast:4}:
   con AND ningún grupo del dataset cumpliría los dos a la vez (nadie tiene
   atributo bank) y el doble quedaría muerto. El texto de la carta manda: si el
   dato declara LAS DOS condiciones se evalúan con OR; powerAtLeast siempre
   además (así lo dicen todas las cartas). */
/* P1-017: la firma pasa a (node, cardObj, dbl) para que las condiciones se
   evaluen contra el grupo CONCRETO. Antes se leia la carta inmutable, asi que un
   grupo al que Dictatorship (239) le anadio 'violent' no podia contar doble pese a
   ser violent de verdad. `c` puede ser null si se llama sin nodo, y entonces se
   cae a la carta, que es el valor por defecto. */
function doubleQualifies(node,c,dbl){
  if(!dbl)return false;
  var hasAlign=!!dbl.align,hasAttrF=!!dbl.attr;
  if(hasAlign||hasAttrF){
    var al=nodeAligns(node,c),byAlign=hasAlign&&al.indexOf(dbl.align)>=0;
    var byAttr=false;
    if(hasAttrF){
      var at=nodeAttrs(node,c);
      for(var i=0;i<at.length;i++){
        if(String(at[i]).toLowerCase()===String(dbl.attr).toLowerCase()){byAttr=true;break;}
      }
    }
    var ok=byAlign||byAttr;
    if(!ok)return false;
  }
  if(dbl.powerAtLeast!=null){if(typeof c.power!=='number'||c.power<dbl.powerAtLeast)return false;}
  return true;
}
function effectiveGoalCount(p){
  var pl=S.players[p];var ic=illuCard(p);
  var g=(ic&&ic.goal&&ic.goal.type==='destroy_reduce')?ic.goal:null;
  if(!g)return S.config.goalCount;
  return Math.max(1,S.config.goalCount-pl.destroyedByMe.length*(g.reducePerDestroy||1));
}

E.getState=function(){return publicState();};
E.card=function(ref){var c=card(ref);return c?clone(c):null;};
E._raw=function(){return S;}; /* debugging */

/* ---------------- setup ---------------- */
function baseIlluId(id){return String(id).replace(/\d+$/,'');}
E.availableIlluminati=function(){
  var used={};
  if(S&&S.players)S.players.forEach(function(pl){if(pl.illumId)used[baseIlluId(pl.illumId)]=true;});
  var seen={},out=[];
  C.cards.forEach(function(c){
    if(c.type!=='illuminati')return;
    var b=baseIlluId(c.id);
    if(seen[b]||used[b])return;
    seen[b]=true;
    out.push({id:c.id,name:c.name,img:c.img,text:c.text,goal:c.goal,effect:c.effect});
  });
  return out;
};
E.setIlluminati=function(pid,cardRef){
  if(S.phase!=='setup')throw new Error('No se puede cambiar el Illuminati con la partida iniciada');
  if(!S.players[pid])throw new Error('Jugador inválido');
  var ic=card(cardRef);
  if(!ic||ic.type!=='illuminati')throw new Error('No es un Illuminati: '+cardRef);
  /* OBD + rulebook: "multiple copies of the same Illuminati can be in play as
     rival factions" (antes se prohibia por un error de interpretacion). */
  var pl=S.players[pid];
  pl.illumId=ic.id;
  pl.structure.cardId=ic.id;
  log(pl.name+' elige '+ic.name);
  return true;
};
E.allIlluminatiSet=function(){return S.players.every(function(pl){return !!pl.illumId;});};

E.startGame=function(){
  if(S.phase!=='setup')throw new Error('La partida ya está iniciada');
  if(!E.allIlluminatiSet())throw new Error('Faltan Illuminati por elegir');
  /* deal hands: 3 plots + 10 groups (OBD) */
  S.players.forEach(function(pl){
    for(var i=0;i<3;i++)pl.hand.push(S.plotDeck.pop());
    for(var j=0;j<10;j++)pl.hand.push(S.groupDeck.pop());
  });
  /* P1-010: se elimino el sorteo de 3 "grupos especiales" para los UFOs. Las
     Goal cards son un tipo de PLOT (inwo_rules_extracted.txt:979) y se reparten
     del mazo de Plots como cualquier otra carta; su limite (1 por jugador, 2 con
     Alternate Goals) se aplica al final del turno. */
  /* P1-010: el reparto inicial tambien puede entregar 2 Goal cards, lo que
     dejaria un estado ilegal ("No player may have more than one Goal card in his
     hand"). Se descarta el exceso antes de empezar. */
  S.players.forEach(function(pl){
    enforceGoalHandLimit(pl,'Reparto inicial: ');
  });
  /* high roll starts */
  var rolls=[],best=-1,bestP=0,attempts=0;
  do{
    rolls=[];
    for(var p=0;p<S.players.length;p++){rolls[p]=roll2d6();if(rolls[p]>best){best=rolls[p];bestP=p;}}
    attempts++;
  }while(rolls.filter(function(r){return r===best;}).length>1&&attempts<100);
  if(rolls.filter(function(r){return r===best;}).length>1){
    log('Empate repetido al iniciar; se resuelve por orden de jugador');
  }
  S.lastRoll={rolls:rolls,first:bestP};
  log('Tirada inicial: '+rolls.join(', ')+' — empieza '+S.players[bestP].name);
  S.phase='begin';S.currentPid=bestP;S.turn=0;S.turnCompleted=false;
  E.beginTurn(bestP,true);
  return clone(publicState());
};

/* ---------------- turn flow ---------------- */
/* Puppets = grupos controlados SIN contar el Illuminati raiz. countControlled()
   incluye la raiz (para la meta basica, que pide contar al Illuminati), asi que
   usarlo aqui hacia que la eliminacion NUNCA se disparara: siempre >=1. */
function countPuppets(pl){
  var n=0;
  walk(pl.structure,function(nd){ if(nd===pl.structure)return; if(nd.cardId!=null)n++; });
  return n;
}
function checkElimination(){
  for(var p=0;p<S.players.length;p++){
    var pl=S.players[p];
    if(pl.eliminated)continue;
    if(pl.turnsCompleted>=3&&countPuppets(pl)<=0&&pl.hadPuppet){
      pl.eliminated=true;
      /* Rulebook 938-939: "His hand, his decks, and any Resources he controlled
         all vanish from play." OBD: "if a player drops out or is destroyed, the
         groups in his hand go into the [uncontrolled/neutral] area." */
      var toNeutral=[];
      for(var i=0;i<pl.hand.length;i++){
        var hc=C.cards[pl.hand[i]];
        if(!hc)continue;
        if(hc.type==='group'){ toNeutral.push(pl.hand[i]); }
        else if(hc.type==='resource'){ S.groupDiscard.push(pl.hand[i]); }
        else { S.plotDiscard.push(pl.hand[i]); }
      }
      toNeutral.forEach(function(ix){ S.neutralArea.push({uid:'n'+(S.uidCounter++),cardId:ix}); });
      pl.hand=[];
      (pl.resources||[]).forEach(function(r){ S.groupDiscard.push(r.cardId); });
      pl.resources=[];
      pl.exposedPlots=[];
      pl.structure={uid:pl.structure.uid,cardId:pl.structure.cardId,children:[]};
      log(pl.name+' queda ELIMINADO (sin títeres tras su tercer turno)');
      if(toNeutral.length)log('Sus '+toNeutral.length+' grupo(s) de la mano pasan al ÁREA NEUTRAL');
    }
  }
}

/* L3b — CADUCIDADES POR TURNO. 268 dice "Until the beginning of your next
   turn" y 355 "For the rest of the current turn". Ninguna de las dos necesita un
   campo nuevo en `S`: el motor ya lleva `S.turn`, que se incrementa aqui, y en
   un turno circular "mi proximo turno" es `S.turn + S.players.length`. Se caduca
   en el UNICO sitio donde el numero de turno avanza, para que ninguna otra ruta
   pueda dejar un caducado vivo. Los dos campos viven en el NODO porque su
   duracion es la del grupo. */
function expireTurnFlags(){
  for(var q=0;q<S.players.length;q++){
    walk(S.players[q].structure,function(n){
      if(n.defTriple&&n.defTriple.untilTurn!=null&&S.turn>=n.defTriple.untilTurn){
        n.defTriple=null;
        log('El triple defensivo de '+card(n.cardId).name+' caduca (turno '+S.turn+')');
      }
      /* L13 - 410 Volunteer Aid: "If the Place is still devastated by the Disaster, it
       * automatically gets Relief at the beginning of its owners next turn." Se engancha
       * AQUI y no en endTurn porque expireTurnFlags() es lo que E.beginTurn llama PRIMERO
       * (L1164) con S.turn ya incrementado; por eso el flag se creo con untilTurn=S.turn+1
       * al jugarse la carta. Precedente exacto: n.defTriple.untilTurn (L1104), que ya es
       * "un bonus defensivo de una carta que caduca por turno". Se filtra por dueno con
       * findOwnerPid porque el walk recorre los grupos de TODOS los jugadores.
       * Relief = deja de estar devastado y recupera su ficha de accion: es lo que dicen
       * las reglas oficiales citadas en P1-011 (un grupo devastado no recibe fichas ni
       * cuenta para las metas). El subarbol entero se limpia porque devastar marca el
       * subarbol entero (L3372). */
      if(n.reliefPending&&n.reliefPending.untilTurn!=null&&S.turn>=n.reliefPending.untilTurn
         &&findOwnerPid(n.uid)===n.reliefPending.byPid
&&!(n.reliefLock&&S.turn<=n.reliefLock.untilTurn)){
        var rlC=n.reliefPending.byCard!=null?card(n.reliefPending.byCard).name:'la carta de Relief';
        if(n.devastated){
          walk(n,function(x){x.devastated=false;if(x.tokens!=null&&x.tokens<1)x.tokens=1;});
          log(card(n.cardId).name+' recibe Relief automatico de '+rlC+': ya no esta devastado y recupera su accion');
S.lastRelief={areaUid:n.uid,turn:S.turn};
        }else{
          log(card(n.cardId).name+' no necesitaba Relief: '+rlC+' caduca igualmente');
        }
        n.reliefPending=null;
      }
      if(n.resNullify&&n.resNullify.untilTurn!=null&&S.turn>=n.resNullify.untilTurn){
        n.resNullify=null;
        n.noMasterAlignDefense=false;
        log(card(n.cardId).name+' recupera su Resistencia: la carta que se la anulaba caduca');
      }
      /* L5c — 189 Albino Alligators en modo DEFENSA: "the bonus lasts until the
         end of the current turn". Solo el modo defensa caduca aqui; el modo
         accion caduca al gastar la ficha (en spendGroupToken). */
      if(n.timedBoost&&n.timedBoost.mode==='defense'&&n.timedBoost.untilTurn!=null&&S.turn>=n.timedBoost.untilTurn){
        var tbG=card(n.cardId).name, tbC=n.timedBoost.name;
        n.timedBoost=null;
        log(tbG+' pierde el bonus defensivo de '+tbC+' (caduca en el turno '+S.turn+')');
      }
      /* L8a — los tokens EXTRA de accion de 388/411 ("one extra Action token ... from
       * this card") caducan cuando empieza el turno del dueno: son fichas de este
       * turno, no un poder permanente del grupo. Se guardan en `n.bonusAction` (una
       * entrada por token) precisamente para poder caducar SOLO esos y no contar
       * como caducado el resto de las fichas del grupo, que las pone beginTurn y que
       * en este motor arrastran entre turnos (desviacion preexistente, anotada en el
       * backlog del §52). El `Math.max(0,…)` es a proposito: si el grupo ya gasto la
       * ficha de su cuenta, `nd.tokens` puede ser menor que las etiquetas que quedan,
       * y caducar nunca debe dejar un contador negativo. */
      if(n.bonusAction&&n.bonusAction.length){
        var bk=0;
        while(bk<n.bonusAction.length&&S.turn>n.bonusAction[bk].turn)bk++;
        if(bk>0){
          n.bonusAction=n.bonusAction.slice(bk);
          if(n.tokens!=null)n.tokens=Math.max(0,n.tokens-bk);
          log(card(n.cardId).name+' pierde '+bk+' token(s) extra(s) de accion (caducan en el turno '+S.turn+')');
        }
      }
    });
    /* L8c — 405 Unlucky 13: la bandera de bloqueo de robo de Plots es a nivel de
     * JUGADOR (no de nodo) y caduca cuando empieza un turno POSTERIOR al bloqueado:
     * "He can draw no Plot cards ... until after his current turn ends". El chequeo
     * doble (S.turn <= flag) en los puntos de robo hace el resto (plotDrawBlocked). */
    var qpL8c=S.players[q];
    if(qpL8c.flags&&qpL8c.flags.noPlotUntilTurnEnd&&S.turn>qpL8c.flags.noPlotUntilTurnEnd){
      qpL8c.flags.noPlotUntilTurnEnd=0;
      log(qpL8c.name+' puede volver a robar Plot cards (Unlucky 13 caduca)');
    }
    /* L31 — Senate Investigating Committee: el bloqueo cubre solo el turno en que
     * se aplica ("at the beginning of any other player's turn"). Mismo patrón de
     * caducidad que noPlotUntilTurnEnd. */
    if(qpL8c.flags&&qpL8c.flags.senateLock&&S.turn>qpL8c.flags.senateLock){
      qpL8c.flags.senateLock=0;
      log(qpL8c.name+' sale del bloqueo del Senate Investigating Committee');
    }
  }
}
E.beginTurn=function(pid,isFirst){
  if(S.phase==='gameover')return publicState();
  if(!S.players[pid])throw new Error('Jugador inválido');
  if(S.phase==='main'&&S.currentPid===pid)return publicState();
  if(S.phase!=='begin')throw new Error('No se puede iniciar un turno fuera de la transición');
  var pl=S.players[pid];
  S.phase='begin';
  S.currentPid=pid;
  S.turn++;
  S.turnCompleted=false;
  /* L3b — caducar los efectos de 268 y 355 ANTES de nada de este turno, para
     que "until the beginning of your next turn"caduque en la frontera
     correcta y no un turno tarde. */
  expireTurnFlags();
  pl.flags.autoTakeover=false;
  /* L61 — OPEC: 2d6-2 fija su Poder al empezar el turno del dueno (+1 por
     Texas o Multinational Oil Companies controlados). */
  walk(pl.structure,function(n61){
    if(n61.cardId==null)return;
    var c61=card(n61.cardId);
    if(c61&&c61.effect&&c61.effect.kind==='opec_roll'){
      var v61=Math.max(0,roll2d6()-2);
      var b61=0;
      ['texas','multinationaloilcompanies'].forEach(function(id61){
        var has61=false;
        walk(pl.structure,function(x61){if(has61||x61.cardId==null)return;if(card(x61.cardId).id===id61)has61=true;});
        if(has61)b61+=1;
      });
      n61.powerOverride=v61+b61;
      log(c61.name+': su Poder se fija en '+n61.powerOverride+' para este turno');
    }
  });

  /* Unlimited: Nephews of God — "Each turn, roll 2 dice before you draw any cards.
     If you roll a 6 or less, you may draw one extra card from either of your
     decks." El flag nephewsExtra se gasta en el primer robo extra (Plot o Grupo). */
  pl.flags.nephewsExtra=0;
  walk(pl.structure,function(nNG){
    if(nNG.cardId==null)return;
    var cNG=card(nNG.cardId);
    if(!cNG||!cNG.effect||cNG.effect.kind!=='nephews')return;
    var dNG=roll2d6();
    if(dNG<=6){pl.flags.nephewsExtra=1;log('Nephews of God: sacas '+dNG+' (6 o menos) — puedes robar 1 carta extra de cualquiera de tus mazos este turno');}
    else log('Nephews of God: sacas '+dNG+' — sin robo extra este turno');
  });
  /* L6 — 359 Sabotage: "He cannot make an automatic takeover that turn" es de
     ESE turno, asi que caduca con el resto de flags por turno. */
  pl.flags.autoTakeoverBlocked=false;
  pl.flags.plotDrawn=false;
  pl.flags.groupDrawn=false;
  /* P1-026: el ataque privilegiado de los Bavarianos es "1 vez por turno". */
  pl.flags.privilegedUsed=0;
  pl.usedResourceThisTurn=false;
  /* L13 - 245: "This device can act once per turn". El flag usedThisTurn va en la
   * ENTRADA del Resource y no en pl.usedResourceThisTurn porque el alcance del +2 es
   * GLOBAL (el impreso no dice "your Disasters"): si viviera en el jugador, solo
   * caducaria al empezar el turno de su dueno. Se resetea al empezar CUALQUIER turno,
   * que es lo que "once per turn" significa para un efecto que no tiene dueno. */
  for(var qL13=0;qL13<S.players.length;qL13++){
    var rsL13=S.players[qL13].resources||[];
    for(var rL13=0;rL13<rsL13.length;rL13++)rsL13[rL13].usedThisTurn=false;
  }
  /* L14 — 364: el bloqueo de robo era SOLO del turno especial, asi que caduca aqui (es
   * lo que el propio `case` quiere: el turno especial termina con el turno). */
  pl.flags.noDrawTurn=false;
  pl.usedExtraDrawThisTurn=false;
  /* L32 — Center for Weird Studies: "Once per turn, on your turn". */
  pl.flags.cwsRefuelUsed=false;
  /* clear stale immunities granted against this player last turn */
  for(var q=0;q<S.players.length;q++){
    if(q!==pid&&S.players[q].immuneFrom[pid])delete S.players[q].immuneFrom[pid];
  }
  var ic=illuCard(pid);
  var tokGain=(ic&&ic.effect&&ic.effect.code==='ufos')?2:1;
  /* 364 Unlimited: "During your special turn, all your groups EXCEPT YOUR ILLUMINATI
     get Action tokens". El turno robado no reparte ficha de Illuminati. */
  if(pl.flags&&pl.flags.noIllumGainNext){ pl.flags.noIllumGainNext=false; }
  else pl.illumTokens+=tokGain;
  /* action token on every own group lacking one */
  walk(pl.structure,function(nd){
    if(nd.cardId==null)return;
    /* L3b — cuarto consumidor de noTokensFlag(): este reparto automatico es el
       que hace DURAR la carta de 418. Sin esta linea, un grupo verde apagado
       recuperaba su ficha aqui al comienzo de cada turno. */
    if(noTokensFlag(nd))return;
    var c=card(nd.cardId);
    if(curPower(nd)===0&&!(c.power===0))return; /* reduced to 0 => no tokens; printed-0 ok */
    if(nd.tokens==null)nd.tokens=0;
    if(nd.tokens<1)nd.tokens=1;
  });
  /* resources whose text mentions Action get a token */
  pl.resources.forEach(function(r){
    var c=card(r.cardId);
    if(c&&/\baction\b/i.test(c.text||'')&&((r.tokens||0)<1))r.tokens=1;
  });
  /* L32 — baseline de tokens al empezar a actuar: "which has already used its
     action" (Center for Weird Studies) se valida contra esta marca. */
  
  /* L32 — Brazil/Hawaii: "give one extra Action token to the group that
     controls it, if that group is Corporate." El controlador es el PADRE del
     nodo en la estructura; el Illuminati no es un group, asi que un Place
     colgado directamente de la raiz no concede el extra. */
  walk(pl.structure,function(ndB32){
    if(ndB32.cardId==null)return;
    var cB32=card(ndB32.cardId);
    if(!cB32||!cB32.effect||cB32.effect.kind!=='controller_token_if')return;
    var parB32=null;
    (function fpB32(nB32,pB32){
      if(parB32)return;
      if(nB32===ndB32){parB32=pB32;return;}
      for(var iB32=0;iB32<(nB32.children||[]).length;iB32++)fpB32(nB32.children[iB32],nB32);
    })(pl.structure,null);
    if(!parB32||parB32.cardId==null)return;
    var pcB32=card(parB32.cardId);
    if(!pcB32)return;
    if(nodeAligns(parB32,pcB32).indexOf(cB32.effect.controllerAlign||'corporate')<0)return;
    if(noTokensFlag(parB32))return;
    /* sin filtro de curPower aqui: el impreso no condiciona por Poder y hay
       corporates con power null (Cable TV) que igualmente controlan Places. */
    if(parB32.tokens==null)parB32.tokens=0;
    parB32.tokens++;
    log(pcB32.name+' recibe una ficha de accion extra por controlar '+cB32.name);
  });
  /* L32 — England (grupo): "England gets two action tokens every turn." */
  walk(pl.structure,function(ndE32){
    if(ndE32.cardId==null)return;
    var cE32=card(ndE32.cardId);
    if(!cE32||!cE32.effect||cE32.effect.kind!=='self_tokens_double')return;
    if(noTokensFlag(ndE32))return;
    if(curPower(ndE32)===0&&!(cE32.power===0))return;
    if(ndE32.tokens==null)ndE32.tokens=0;
    ndE32.tokens++;
    log(cE32.name+' actua con dos fichas de accion este turno');
  });
  /* L32 — Weather Satellite (resource): "The Satellite gets two Action
     tokens." El reparto generico de arriba ya le dio una (su texto menciona
     Action); esta es la segunda. */
  walk(pl.structure,function(ndT32){
    if(ndT32.cardId==null)return;
    ndT32.tokensAtTurnStart=(ndT32.tokens||0);
  });
  pl.resources.forEach(function(rT32){rT32.tokensAtTurnStart=(rT32.tokens||0);});
  pl.resources.forEach(function(rS32){
    var cS32=card(rS32.cardId);
    if(!cS32||!cS32.effect||cS32.effect.kind!=='disaster_mod')return;
    if(rS32.tokens==null)rS32.tokens=0;
    rS32.tokens++;
    log(cS32.name+' actua con dos fichas de accion este turno');
  });
  /* L35 — 379 Clipper Chip: "If you ever have no Government groups, you must
     discard this Resource". Chequeo al inicio del turno del dueno. */
  pl.resources=pl.resources.filter(function(rCP){
    var cCP=card(rCP.cardId);
    if(!cCP||!cCP.effect||cCP.effect.kind!=='clipper_chip')return true;
    var hasGov=false;
    walk(pl.structure,function(nd){if(countsForGoals(nd)){var nc=card(nd.cardId);if(nc&&hasAttr(nc,'government',nd))hasGov=true;}});
    if(!hasGov){S.groupDiscard.push(rCP.cardId);log(cCP.name+': no te quedan Government groups — se descarta');return false;}
    return true;
  });
  /* L35 — 244 Book of Kells: "if linked to a Magic group, it allows that group
     to act twice per turn". Ficha extra al anfitrion cada turno (placeBonusAction
     expira por turno, igual que las otras fuentes). */
  pl.resources.forEach(function(rBK){
    var cBK=card(rBK.cardId);
    if(!cBK||!cBK.effect||cBK.effect.kind!=='kells_boost')return;
    if(rBK.linkedTo&&findOwnerPid(rBK.linkedTo)===pid)placeBonusAction(pid,rBK.linkedTo,cBK.name);
  });
  /* L39 — 376 Eliza: la misma ficha-extra-por-turno que Book of Kells. */
  pl.resources.forEach(function(rE39){
    var cE39=card(rE39.cardId);
    if(!cE39||!cE39.effect||cE39.effect.kind!=='eliza_link')return;
    if(rE39.linkedTo&&findOwnerPid(rE39.linkedTo)===pid)placeBonusAction(pid,rE39.linkedTo,cE39.name);
  });
  /* L40 — Tax Reform: "The IRS can now tax one Plot card from each player, at
     the beginning of its own turn, drawing from their decks." El gate del dueno
     es parte de la frase impresa: grava cuando EMPIEZA EL TURNO DEL DUENO, no
     en el de cualquiera (P1-171). Mazo compartido: un Plot por cada OTRO
     jugador pasa del mazo al descarte en el turno del dueno. */
  if(S.taxReformActive&&S.taxReformOwner===pid){
    S.players.forEach(function(qT40,qi40){
      if(qi40===pid)return;
      if(S.plotDeck.length){S.plotDiscard.push(S.plotDeck.pop());log('Tax Reform: el IRS grava 1 Plot del mazo (jugador '+(qi40+1)+')');}
    });
  }
  /* P1-009: The Network — "You start your turn by drawing two Plot cards,
     rather than one." Se hace aquí (no como acción del jugador) porque es
     parte del inicio del turno, y se respeta el límite de Plots en mano de la
     facción (plotHandLimitOf: Gnomes de Zurich admite 6). */
  var autoDraw=illuEff(pid).drawPlotAtStart;
  /* L8c — 405: el autoDraw de The Network TAMBIEN respeta el bloqueo. La ventana se
   * abre ANTES de beginTurn, asi que la bandera ya esta puesta cuando llega aqui:
   * un bloqueo a mitad de turno no cubriria este camino (P1-048). */
  /* L14 - 364: el autoDraw de The Network tambien lo respeta. Va en la misma condicion
   * que el bloqueo de 405 porque los dos son "no puede robar en este turno", y el robo
   * automatico del comienzo de turno es un robo mas. */
  if(autoDraw&&!plotDrawBlocked(pid)&&!pl.flags.noDrawTurn){
    var lim=plotHandLimitOf(pid);
    var got=0;
    for(var d=0;d<autoDraw;d++){
      var plotsHeld=pl.hand.filter(function(ix){return C.cards[ix]&&C.cards[ix].type==='plot';}).length
        +pl.exposedPlots.length;
      if(plotsHeld>=lim)break;
      var dix=drawFrom(S.plotDeck,S.plotDiscard,'plots');
      if(dix==null)break;
      pl.hand.push(dix);got++;
    }
    if(got>0)log(pl.name+' roba '+got+' Plot cards al inicio del turno (The Network)');
  }
  /* L31 — Pentagon: "Each Corporate group directly controlled by the Pentagon
   * lets you draw one extra Plot card each turn." El contador se recalcula al
   * comenzar el turno (los grupos corporativos pueden haber cambiado) y lo
   * consume E.drawPlot. */
  var pentExtra=0;
  walk(pl.structure,function(ndPen){
    if(ndPen.cardId==null)return;
    if(!(card(ndPen.cardId).effect&&card(ndPen.cardId).effect.kind==='corporate_extra_draw'))return;
    for(var cp=0;cp<ndPen.children.length;cp++){
      var ch=ndPen.children[cp];
      if(ch.cardId!=null&&nodeAligns(ch,card(ch.cardId)).indexOf('corporate')>=0)pentExtra++;
    }
  });
  /* L70 - Orbit One (Unlimited): "Each Science group directly controlled by Orbit
     One lets you draw one extra Plot card per turn." Mismo contador que Pentagon. */
  walk(pl.structure,function(ndO70){
    if(ndO70.cardId==null)return;
    var cO70=card(ndO70.cardId);
    if(!(cO70&&cO70.effect&&cO70.effect.kind==='combo_bonus'&&cO70.effect.orbitExtra))return;
    for(var co=0;co<ndO70.children.length;co++){
      var cho=ndO70.children[co];
      if(cho.cardId!=null&&hasAttr(card(cho.cardId),'science',cho))pentExtra++;
    }
  });
  pl.flags.pentagonExtra=pentExtra;
  /* L31 — Perpetual Motion Machine: "The group linked to this card device gets
   * one extra Action token at the beginning of each turn." Solo el grupo dueño
   * recibe la ficha extra; respeta noTokensFlag (418). */
  pl.resources.forEach(function(rPM){
    var cPM=card(rPM.cardId);
    if(!(cPM&&cPM.effect&&cPM.effect.kind==='linked_token_source'))return;
    var nPM=findNode(rPM.linkedTo);
    if(!nPM||nPM.cardId==null)return;
    if(findOwnerPid(nPM.uid)!==pid)return;
    if(noTokensFlag(nPM))return;
    nPM.tokens=(nPM.tokens||0)+1;
    log('Perpetual Motion Machine: '+card(nPM.cardId).name+' recibe una Action token extra');
  });
  log('— Turno de '+pl.name+' (+'+tokGain+' acción Illuminati) —');
  S.phase='main';
  return publicState();
};

function drawFrom(deck,discard,kind){
  if(!deck.length&&!discard.length)return null;
  if(!deck.length){while(discard.length)deck.push(discard.pop());shuffle(deck);log('Mazo de '+kind+' agotado: se rebaraja el descarte');}
  return deck.pop();
}
E.drawPlot=function(pid){
  requireOwnMain(pid,true);
  var pl=S.players[pid];
  /* L8c — 405 Unlucky 13: "He can draw no Plot cards, for any reason, until after
   * his current turn ends". Va delante del chequeo de plotDrawn: bloquear no es lo
   * mismo que haber robado, y el mensaje debe decirlo. */
  if(plotDrawBlocked(pid))throw new Error('Unlucky 13: no puedes robar Plot cards este turno');
  /* L14 — 364: "you may not draw Plot or Group cards for any reason". El flag lo pone
   * el propio `case 'turn_control'` DESPUES de `E.beginTurn` (que resetea los flags por
   * turno), asi que aqui ya esta puesto. Va antes del chequeo de plotDrawn: "no puedes
   * robar" y "ya robaste" son cosas distintas y el mensaje debe decirlo. */
  if(pl.flags.noDrawTurn)throw new Error('Seize the Time!: no puedes robar Plot cards durante el turno especial');
  if(pl.flags.plotDrawn){
    /* L31 — Pentagon: cada grupo Corporate controlado directamente paga un robo
     * extra de Plot ("lets you draw one extra Plot card each turn"). Se descuenta
     * UNO por robo extra; el normal ya se gastó. */
    if(pl.flags.pentagonExtra>0){pl.flags.pentagonExtra--;}
    else if(pl.flags.nephewsExtra>0){pl.flags.nephewsExtra--;}
    else throw new Error('Ya robaste tu carta de Plot este turno');
  }
  if(S.pendingDraw)throw new Error('Primero resuelve la eleccion de robo pendiente');
  /* L8b: 233/367. El robo se APLAZA (las cartas ya estan en S.pendingDraw.pool) y el
   * turno NO consume la bandera: la consumira resolvePendingDraw al cerrar. */
  if(deferDrawForHook(pid,'plot'))return {deferred:true,hook:S.pendingDraw.hookCard};
  var ix=drawFrom(S.plotDeck,S.plotDiscard,'plots');
  if(ix==null)throw new Error('No quedan Plot cards');
  pl.flags.plotDrawn=true;
  pl.hand.push(ix);
  /* P1-027 — EMBEZZLEMENT (249): "Play immediately when another player draws a
   * Plot card, before he uses it or announces what it is." El suceso es el ROBO,
   * asi que la ventana se abre aqui y no cuando la carta se juega: mientras
   * `S.pendingEvent` este abierto, `E.playPlot` rechaza specifically esa carta.
   * La ventana solo se abre si alguien tiene Embezzlement (eventReactionAllowed),
   * asi que nunca se bloquea una partida por un suceso sin respuesta posible. */
  openEventWindow({kind:'plotDrawn',byPid:pid,label:pl.name+' roba una Plot card ('+card(ix).name+')',
                   data:{cardIdx:ix,byName:pl.name}});
  return {idx:ix,card:C.cards[ix]};
};
E.drawGroup=function(pid){
  requireOwnMain(pid,true);
  var pl=S.players[pid];
  /* L14 — 364: mismo bloqueo para el robo de Grupo ("Plot or Group cards"). 405
   * (Unlucky 13) solo imprimia "no Plot cards", asi que este camino no lo tenia. */
  if(pl.flags.noDrawTurn)throw new Error('Seize the Time!: no puedes robar Group cards durante el turno especial');
  if(pl.flags.noGroupDraw===S.turn)throw new Error("An Offer You Can't Refuse: regalaste tu robo de Grupo este turno");
  if(pl.flags.groupDrawn){
    if(pl.flags.nephewsExtra>0){pl.flags.nephewsExtra--;}
    else throw new Error('Ya robaste tu carta de Grupo este turno');
  }
  if(S.pendingDraw)throw new Error('Primero resuelve la eleccion de robo pendiente');
  /* L8b: 367 imprime "a Plot or Group card". */
  if(deferDrawForHook(pid,'group'))return {deferred:true,hook:S.pendingDraw.hookCard};
  var ix=drawFrom(S.groupDeck,S.groupDiscard,'grupos');
  if(ix==null)throw new Error('No quedan Group cards');
  pl.flags.groupDrawn=true;
  pl.hand.push(ix);
  return {idx:ix,card:C.cards[ix]};
};
E.exchangeForPlot=function(pid,payment){
  /* "Any Time Moves": cambiar fichas por robar Plot se puede en cualquier momento
     (rulebook 178-183), no solo en tu fase principal. Antes requireOwnMain lo
     limitaba al turno propio. */
  if(S.phase!=='main')throw new Error('Fuera de la fase principal');
  var pl=S.players[pid];
  /* L8c — 405: "for any reason" incluye el canje. Va antes del pago: si el robo
   * va a estar bloqueado, nada se gasta y no hay nada que devolver. */
  if(plotDrawBlocked(pid))throw new Error('Unlucky 13: no puedes robar Plot cards este turno');
  var spentIllum=false;
  var spentGroups=[];
  try{
    if(payment&&payment.illum){
      if(pl.illumTokens<1)throw new Error('Sin acciones Illuminati para intercambiar');
      pl.illumTokens--;
      spentIllum=true;
    }else if(payment&&Array.isArray(payment.groupUids)&&payment.groupUids.length===2){
      payment.groupUids.forEach(function(u){
        spendGroupToken(pid,u);
        spentGroups.push(u);
      });
    }else throw new Error('Pago inválido (1 acción Illuminati o 2 tokens de grupo)');
    if(S.pendingDraw)throw new Error('Primero resuelve la eleccion de robo pendiente');
    /* L8b: el pago YA esta aplicado y el `return` de aqui sale del `try`, asi que el
     * `catch` no lo devuelve. El canje se completa al cerrar la eleccion de robo. */
    if(deferDrawForHook(pid,'plot')){S.pendingDraw.exchanged=true;return {deferred:true,hook:S.pendingDraw.hookCard};}
    var ix=drawFrom(S.plotDeck,S.plotDiscard,'plots');
    if(ix==null)throw new Error('No quedan Plot cards');
    pl.hand.push(ix);
    log(pl.name+' intercambia tokens por una carta de Plot');
    return {idx:ix};
  }catch(err){
    if(spentIllum)pl.illumTokens++;
    spentGroups.forEach(function(uid){
      var node=findNode(uid);
      if(node)node.tokens++;
    });
    throw err;
  }
};
/* ---------------- L8a: manipulacion de mazo y robo (361, 388, 411) ----------------
 * TOP OF DECK. En este motor "la cima" es `pop()` (ver drawFrom, ~1054): los mazos
 * se llenan con unshift y se reparten con pop. Por eso topOfDeck devuelve las n
 * cartas de cima SIN decidir su destino, y lo decide el llamante: 411 las QUEMA
 * ("removing them permanently from play" = fuera del juego, ni al descarte) y 388
 * las manda a `S.groupDiscard`, que si se rebaraja. Se devuelven cartas y no
 * indices a proposito: un indice de mazo no sobrevive a un reshuffle, que es lo que
 * hace drawFrom cuando el mazo se vacia. */
function topOfDeck(deck,n){
  var out=[];
  for(var i=0;i<n&&deck.length>0;i++)out.push(deck.pop());
  return out;
}
/* TOKEN DE ACCION EXTRA (388/411). El motor ya sabia GASTAR fichas de grupo
 * (spendGroupToken) y ya las PONIA al empezar el turno (beginTurn, ~1015), pero no
 * tenia ninguna forma de darMAS: las fichas extra eran un hueco total de motor.
 * Se guarda como ETIQUETA por turno (`n.bonusAction`, una entrada por token) y no
 * como un contador suelto, para que expireTurnFlags pueda caducar exactamente lo que
 * puso este efecto y no las fichas que el grupo puso por su cuenta. El gasto de esas
 * fichas en particular lo hace spendGroupToken, que ya respeta `nd.tokens`. */
function placeBonusAction(pid,uid,cardName){
  var pl=S.players[pid];
  if(!pl)throw new Error(cardName+': jugador desconocido');
  var nd=findNode(uid)||findInTree(pl.structure,uid);
  if(!nd||findOwnerPid(nd.uid)!==pid)
    throw new Error(cardName+': los tokens extra de accion deben ir a uno de TUS grupos');
  if(nd.tokens==null)nd.tokens=0;
  nd.tokens++;
  if(!nd.bonusAction)nd.bonusAction=[];
  nd.bonusAction.push({from:cardName,turn:S.turn});
  return nd;
}
/* Coloca los tokens extra de una sola vez aplicando el techo impreso: "For each
 * [Group|Plot] you discard, you MAY place one extra Action token on one of your own
 * Groups. No Group may get more than one extra Action token FROM THIS CARD." O sea:
 * como mucho `earn` tokens en total (porque son opcionales, 0 es legal) y nunca dos
 * del mismo grupo para la misma carta. `maxPerGroup` se pasa porque las dos cartas
 * que lo usan imprimen 1, pero el dato lo lleva la carta y no el motor. */
function applyBonusUids(pid,uids,earn,cardName,maxPerGroup){
  if(!Array.isArray(uids))uids=[];
  if(uids.length>earn)
    throw new Error(cardName+': cada carta descartada da como maximo un token extra de accion, y solo has descartado '+earn);
  var seen={},placed=[];
  for(var i=0;i<uids.length;i++){
    var u=uids[i];
    seen[u]=(seen[u]||0)+1;
    if(seen[u]>maxPerGroup)
      throw new Error(cardName+': esta carta no da mas de '+maxPerGroup+' token extra de accion al mismo grupo ('+u+')');
    placed.push(placeBonusAction(pid,u,cardName).uid);
  }
  return placed;
}
/* ---------------- L8b: ganchos de robo (233 Crystal Skull, 367 Shroud of Turin) ----------------
 * Resources PASIVOS que cambian el PROXIMO robo. El problema de fondo es que este
 * motor roba de forma sincrona: `drawFrom` saca una carta y la mete en la mano, sin
 * punto de decision. Las dos cartas impresas son una decision ("pick the one you
 * want", "if you don't want it, take the bottom card instead"), asi que no se pueden
 * resolver despues del robo: habria que deshacerlo. Por eso el robo se APLAZA.
 *
 * CONVENCION DE MAZO (ya existe, ver topOfDeck en L8a y drawFrom): el mazo es un
 * array donde la ULTIMA posicion es la cima (`pop()` = cima, `push()` = nueva cima,
 * indice 0 = FONDO). Todo el reparto de este bloque depende de eso.
 *
 * El hook NO se consume: las dos cartas dicen "Whenever you draw ...", o sea que
 * dura mientras el Resource siga enlazado. Se guarda POR RECURSO (`r.drawHook`),
 * no como una bandera de jugador, para que capturar o destruir el Resource lo apague
 * sin tocar nada mas, y para que dos Resources distintos no se pisen.
 */
function drawHookOf(pid,kind){
  var pl=S.players[pid];
  if(!pl)return null;
  for(var i=0;i<pl.resources.length;i++){
    var r=pl.resources[i];
    if(!r||!r.drawHook)continue;
    var c=card(r.cardId);
    var h=(c&&c.effect&&c.effect.hook)||null;
    if(!h)continue;
    if(h.deck===kind||h.deck==='plotOrGroup')return {res:r,card:c,hook:h};
  }
  return null;
}
/* ¿Se puede aplazar este robo? Devuelve true si abrio la ventana. Se llama ANTES de
 * `drawFrom`, y el llamante DEBE salir sin robar y sin consumir la bandera del turno:
 * las cartas ya estan en `pool`, asi que la bandera se pone al resolver. */
function deferDrawForHook(pid,kind){
  var h=drawHookOf(pid,kind);
  if(!h)return false;
  var deck=kind==='plot'?S.plotDeck:S.groupDeck;
  var want=Math.max(1,h.hook.pick||1);
  var pool=topOfDeck(deck,Math.min(want,deck.length));
  if(!pool.length)return false;
  S.pendingDraw={byPid:pid,kind:kind,hookUid:h.res.uid,hookCard:h.card.name,
                 pick:h.hook.pick||1,rest:h.hook.rest||null,alt:h.hook.alt||null,
                 pool:pool,exchanged:false};
  log(h.card.name+': '+S.players[pid].name+' mira '+pool.length+' carta(s) de la cima de su mazo de '+kind);
  return true;
}
/* Cierre idempotente: se vacia `S.pendingDraw` ANTES de mutar nada, igual que
 * resolvePendingPeek / resolvePendingAttack, para que un segundo click no pueda
 * cobrar dos veces. */
E.resolvePendingDraw=function(act){
  if(!S.pendingDraw)throw new Error('No hay ninguna eleccion de robo pendiente');
  var P=S.pendingDraw;
  var pl=S.players[P.byPid];
  if(!pl)throw new Error('Jugador desconocido');
  var pool=P.pool.slice();
  var deck=P.kind==='plot'?S.plotDeck:S.groupDeck;
  var chosen=null;
  act=act||{};
  /* L29 — 232 Crop Circles: el pool es una COPIA del mazo elegido (las cartas
     siguen fisicamente en el mazo hasta decidir). picks son indices de carta
     presentes en S[P.deckName]. Misma convencion L8b: validar ANTES de cerrar. */
  if(P.kind==='cropcircles'){
    var picks=act.picks;
    if(!Array.isArray(picks)||picks.length<1||picks.length>P.max)
      throw new Error('Elige entre 1 y '+P.max+' cartas del mazo');
    var seen={};
    for(var wi=0;wi<picks.length;wi++){
      if(typeof picks[wi]!=='number')throw new Error('Eleccion invalida');
      var dkV=P.deckName==='group'?S.groupDeck:S.plotDeck;
      if(dkV.indexOf(picks[wi])<0)
        throw new Error('Eleccion invalida: esa carta no esta en el mazo');
      if(seen[picks[wi]])throw new Error('Carta repetida en la eleccion');
      seen[picks[wi]]=true;
    }
    S.pendingDraw=null;
    for(var wi2=0;wi2<picks.length;wi2++){
      dkV.splice(dkV.indexOf(picks[wi2]),1);
      pl.hand.push(picks[wi2]);
    }
    shuffle(dkV);
    if(P.deckName==='plot'){
      pl.flags.plotDrawn=true;
      openEventWindow({kind:'plotDrawn',byPid:P.byPid,label:pl.name+' roba una Plot card ('+card(picks[0]).name+')',
                       data:{cardIdx:picks[0],byName:pl.name}});
    }else{
      pl.flags.groupDrawn=true;
    }
    log('Crop Circles: '+pl.name+' toma '+picks.length+' carta(s) y el mazo se remezcla');
    return publicState();
  }
  /* L8b — VALIDAR ANTES de cerrar. Cerrar primero era un fallo real: una eleccion
     invalida destruia la ventana Y las cartas del `pool`, que ya no estan ni en el
     mazo ni en la mano ni en el descarte, asi que se perdian para siempre y el
     jugador perdia un turno entero de forma irrecuperable. Ahora una eleccion
     invalida lanza y DEJA LA VENTANA ABIERTA, que es lo unico que permite
     reintentar. La idempotencia no se pierde por esto: el cierre sigue siendo la
     primera mutacion, solo despues de validar. */
  var k=-1, where=null, take=null;
  if(P.pick>1){
    /* 233: elige UNA de las que miro y devuelve las otras dos donde diga. */
    k=act.pick;
    if(typeof k!=='number'||!(k>=0&&k<pool.length))
      throw new Error(P.hookCard+': elige una de las '+pool.length+' cartas que has mirado');
    where=act.rest||'top';
    if(where!=='top'&&where!=='bottom')
      throw new Error(P.hookCard+': las otras dos cartas van arriba o abajo del mazo');
  }else{
    /* 367: mira la cima y, si no la quiere, se lleva el FONDO sin mirarlo. */
    take=act.take||'top';
    if(take!=='top'&&take!=='bottom')
      throw new Error(P.hookCard+': quedate con la carta de cima o con la del fondo');
  }
  S.pendingDraw=null;
  if(P.pick>1){
    chosen=pool[k];
    var rest=pool.filter(function(_,i){return i!==k;});
    if(where==='top'){
      /* Arriba del mazo = final del array. Se empujan en orden de lectura para que
       * la que estaba mas abajo entre las dos quede la primera que se robara. */
      deck.push(rest[0]);
      deck.push(rest[1]);
    }else{
      /* Abajo del mazo = indice 0. `unshift` mete al principio, asi que se hace al
       * reves para que rest[0] quede encima de rest[1] (orden de lectura). */
      deck.unshift(rest[0]);
      deck.unshift(rest[1]);
    }
    log(P.hookCard+': '+pl.name+' se queda '+card(chosen).name+' y devuelve las otras dos '+
        (where==='top'?'encima':'debajo')+' de su mazo');
  }else{
    /* 367: `take` ya quedo validado arriba. */
    if(take==='top'){
      chosen=pool[0];
      log(P.hookCard+': '+pl.name+' se queda '+card(chosen).name);
    }else if(deck.length){
      chosen=deck.shift();
      deck.push(pool[0]);
      log(P.hookCard+': '+pl.name+' rechaza la cima y se lleva '+card(chosen).name+' del fondo');
    }else{
      /* El mazo solo tenia esa carta: no hay fondo al que agarrarse. */
      chosen=pool[0];
      log(P.hookCard+': '+pl.name+' se queda '+card(chosen).name+' (su mazo ya no tenia fondo)');
    }
  }
  pl.hand.push(chosen);
  if(P.kind==='plot'&&!P.exchanged){
    pl.flags.plotDrawn=true;
    openEventWindow({kind:'plotDrawn',byPid:P.byPid,label:pl.name+' roba una Plot card ('+card(chosen).name+')',
                     data:{cardIdx:chosen,byName:pl.name}});
  }else if(P.kind==='group'&&!P.exchanged){
    /* El canje de estrella es SIEMPRE por una Plot, asi que `P.kind` ya es 'plot'
     * en ese caso; la rama de abajo solo se da con `E.drawGroup`, que si consume
     * la bandera. Se deja explicita la negacion para que anadir un canje de
     * grupo en el futuro no tenga que recordar esta excepcion. */
    pl.flags.groupDrawn=true;
  }
  return publicState();
};
/* ---------------- L8c: ventana de comienzo de turno (405 Unlucky 13) ---------------- */
/* El bloqueo de robo de Plots: la bandera vale el NUMERO DE TURNO bloqueado; el
 * chequeo doble (S.turn <= flag) es semantica precisa + higiene de expiracion:
 * expireTurnFlags la limpia al empezar un turno posterior. Cuatro consumidores:
 * E.drawPlot, E.exchangeForPlot, el modo draw de deck_manip y el autoDraw de
 * The Network (P1-048). */
function plotDrawBlocked(pid){
  var plq=S.players[pid];
  return !!(plq.flags&&plq.flags.noPlotUntilTurnEnd&&S.turn<=plq.flags.noPlotUntilTurnEnd);
}
/* PASS del comienzo de turno: nadie reacciona y el turno del proximo jugador corre.
 * El PLAY de 405 NO va por aqui: va por E.playPlot (case 'turn_start_block'), que
 * paga la accion Magic, pone la bandera y despues llama beginTurn. */
E.resolvePendingTurnStart=function(act){
  act=act||{};
  var W=S.pendingTurnStart;
  if(!W)return publicState(); /* idempotente: sin ventana no hay nada que hacer */
  S.pendingTurnStart=null;
  log('Los rivales dejan pasar el comienzo del turno de '+S.players[W.forPid].name);
  S.phase='begin';
  E.beginTurn(W.forPid);
  return publicState();
};

/* ================= L9 - EDITAR ALINEACIONES (332, 357) =================
 *
 * Las dos cartas de L9 comparten el verbo pero no el soporte:
 *   332 Orbital Mind Control Lasers -> edicion TEMPORARIA de un nodo EN JUEGO,
 *     disparada por la ACCION del Gadget ("at any time except during a
 *     privileged attack", "lasts only for the rest of the current turn").
 *   357 Rewriting History            -> edicion RETROACTIVA y PERMANENTE de un
 *     grupo YA DESTRUIDIDO, que no tiene nodo, y que puede cambiar el conteo de
 *     una meta de "destruye N grupos de una alineacion".
 * Por eso 332 escribe en el NODO (alignsTmp*, con sello de turno) y 357 escribe
 * en S.alignRetro, un overlay por CARDId que nodeAligns consulta como ultima capa.
 */

/* Aplica una edicion de alineacion. `op` es 'add' | 'remove' | 'invert'.
 * - Si hay `node`, la alineacion se anade o se resta de alignsAdded /
 *   alignsRemoved (permanente) o de alignsTmpAdded / alignsTmpRemoved (temporal,
 *   sellada con el turno actual).
 * - Si hay `retroCardId`, se escribe en S.alignRetro (357).
 * Devuelve true si la alineacion cambio de verdad. Registrar una resta que no
 * aplica dejaria rastro para Backlash (200) sin motivo: es la misma regla que
 * respeta force_align. */
function applyAlignEdit(op,align,node,retroCardId){
  if(CANON_ALIGNMENTS.indexOf(align)<0)
    throw new Error('"'+align+'" no es una alineacion oficial');
  var changed=false;
  if(node){
    var cur=nodeAligns(node).map(function(x){return String(x).toLowerCase();});
    var isAdd=op==='add',want;
    if(op==='invert'){isAdd=cur.indexOf(align)<0;want=isAdd;}
    else want=isAdd;
    if(want){
      /* SOLO se registra si de verdad se gana: si ya estaba, no se anade un
       * duplicado que el consumidor tendria que filtrar. */
      if(cur.indexOf(align)<0){
        var fld=node.temporary?'alignsTmpAdded':'alignsAdded';
        if(!Array.isArray(node[fld]))node[fld]=[];
        node[fld].push(align);
        if(node.temporary)node.alignsTmpTurn=S.turn;
        changed=true;
      }
    }else{
      if(cur.indexOf(align)>=0){
        var fld2=node.temporary?'alignsTmpRemoved':'alignsRemoved';
        if(!Array.isArray(node[fld2]))node[fld2]=[];
        node[fld2].push(align);
        if(node.temporary)node.alignsTmpTurn=S.turn;
        changed=true;
      }
    }
  }
  if(retroCardId!==undefined&&retroCardId!==null){
    var r=S.alignRetro[retroCardId];
    if(!r){r={added:[],removed:[]};S.alignRetro[retroCardId]=r;}
    var base=retroAlignsOf(retroCardId);
    var wantR=(op==='add')?true:((op==='remove')?false:(base.indexOf(align)<0));
    if(wantR){
      if(base.indexOf(align)<0){
        /* quitar de removed si estaba, para que "la suma gana a la resta" */
        r.removed=r.removed.filter(function(x){return x!==align;});
        if(r.added.indexOf(align)<0)r.added.push(align);
        changed=true;
      }
    }else{
      if(base.indexOf(align)>=0){
        r.added=r.added.filter(function(x){return x!==align;});
        if(r.removed.indexOf(align)<0)r.removed.push(align);
        changed=true;
      }
    }
  }
  return changed;
}
/* L9 — costura de LECTURA para pruebas y para la UI: devuelve las alineaciones
 * EFECTIVAS de un nodo, es decir exactamente lo que nodeAligns() reporta DESPUES
 * de aplicar sus TRES capas (permanente + temporal-de-turno + retroactiva-por-
 * carta), porque las tres viven dentro de nodeAligns(). No muta nada y el motor no
 * la usa: es una ventana de observacion, para que el criterio de aceptacion de L9
 * ("332 quita una alineacion y nodeAligns deja de reportarla") se compruebe de
 * forma DIRECTA en vez de deducirse de un efecto secundario. La caducidad por turno
 * se observa sola: en el turno siguiente `alignsTmpTurn` ya no coincide con S.turn
 * y la capa temporal desaparece sin que nadie la limpie. */
E.alignsOfNode=function(uid){
  var nd=findNode(uid);
  if(!nd)return null;
  return nodeAligns(nd,card(nd.cardId)).slice();
};


/* 332 — la ACCION del Gadget. Se usa en cualquier momento del turno propio
 * ("at any time"), y el texto prohibe expresamente usarla durante un ataque
 * privilegiado, asi que se rechaza si hay un ataque vivo. Abre una ventana
 * (S.pendingAlignEdit) para que la UI pueda pedir grupo + operacion + alineacion
 * sin ensuciar la firma de la llamada. */
/* ---------- L12.d-2 - ACCION DE UN RESOURCE EN JUEGO (378 Suicide Squad) ----------
 * Por que NO se reusa E.useGadgetAction de 332: la ventana pendingAlignEdit esta
 * cableada en la UI (app.js onUseGadgetAction / onResolveAlignEdit, ui.js L664-705) con
 * los controles de alineacion, y meterle una destruccion de Resource por el mismo
 * hueco obligaria a la UI a distinguir dos familias de mechanics en el mismo menu. La
 * ventana va en su propio campo, en paralelo (regla 6 de plan.md: un lote = una
 * familia de mechanics, no se mezclan).
 *
 * 378 impreso: "Can be used to destroy any Resource belonging to a rival. May be used
 * at any time except during a privileged attack. Roll one die: 1: Target is destroyed.
 * Suicide Squad survives and may be again. 2-5: Target and Suicide Squad are both
 * destroyed. 6: Suicide Squad fails and is destroyed. Target survives. Discard any card
 * that is destroyed."
 * Traduccion mecanica: se elige un Resource de un rival (OBJETIVO ELEGIDO por el
 * jugador, nunca automatico) y se tira UN solo d6. 1 => solo cae el objetivo y 378
 * sobrevive para volver a usarse. 2-5 => caen los dos. 6 => cae 378 y el objetivo
 * sobrevive. Cada carta destruida va a S.groupDiscard ("Discard any card that is
 * destroyed").
 *
 * LIMITE DECLARADO: 332 dice "at any time" y aun asi exige turno propio, porque
 * useGadgetAction llama a requireOwnMain (comentario en app.js L179-183). 378 dice
 * "at any time except during a privileged attack", o sea que su texto es MAS
 * permisivo, pero se aplica el mismo criterio que 332 para no abrir una segunda via
 * de accion fuera de turno sin ventana que la UI sepa cerrar. El veto del ataque
 * privilegiado SI se comprueba, porque el impreso lo prohibe expresamente. Queda
 * anotado en el backlog de la seccion 64 del auditor.
 *
 * El objetivo nunca se autoelige: si act.resUid no llega, la ventana se cierra sin
 * hacer nada. Es a proposito; el mismo defecto estaba en case resource_destroy
 * (278 Hex), donde sin resUid el splice(-1,1) borra el ULTIMO Resource en silencio.
 */
/* L13 - 245 Earthquake Projector. "This device can act once per turn. It can increase
 * the Power of any Attack to Destroy a Place, or of any Disaster card, by 2."
 * NO HAY VENTANA: la accion no elige objetivo - el objetivo es "cualquier ataque" y
 * el jugador decide CUANDO usarla. Por eso no hace falta un S.pending* ni un veto en
 * endTurn, al contrario que 378 Suicide Squad, que si tiene que elegir un Resource
 * rival concreto. Lo que se guarda es un flag usedThisTurn en la ENTRADA (no en el
 * jugador), y announcePlotInstantAttack suma el +2 al Poder del ataque de cualquiera
 * que se anuncie mientras siga activo. */
/* L23 / P1-146 - uso de la ACCION de un Resource que da un bono a un ataque ya
 * declarado. Precedente EXACTO: E.useDisasterBoost (L13 Earthquake Projector), con
 * dos anadidos medidos: (a) el objetivo del ataque es un NODO y se califica con
 * hasAttr, igual que hace el case attack_boost de L5a; (b) hay que empujar a
 * A.boosts ANTES de que corra computeStrength(true) (engine.js:3363), o sea con el
 * ataque ABIERTO y sin resolver, que es exactamente lo que valida el guard.
 * Todo se valida ANTES de mutar (P1-033): si la carta no encaja, no se gasta la
 * accion ni se toca el ataque. */
/* L36 — familia acciones de Resource (P1-167). Cancelar una accion YA TOMADA =
 * devolver una ficha gastada este turno (target.tokens++ mientras
 * tokens<tokensAtTurnStart); el recurso gasta SU ficha y queda usedThisTurn.
 * Los bonos (+3/+4) entran por A.boosts durante un ataque abierto sin resolver,
 * igual que Hammer of Thor / res_attack_bonus. */
function l36CancelSpent(tgt,who){
  if((tgt.tokens||0)>=(tgt.tokensAtTurnStart||0))throw new Error(who+': el objetivo no gasto ninguna ficha de accion este turno');
  tgt.tokens=(tgt.tokens||0)+1;
  log(who+': se cancela la accion de '+card(tgt.cardId).name+' (ficha devuelta)');
}
function l36Use(pid,opts,kind,fnCancel,fnBoost){
  opts=opts||{};
  var R=findResourceEntry(opts.resourceUid);
  if(!R||R.pid!==pid)throw new Error('Resource no encontrado o no es tuyo');
  var re=R.entry,rc=card(re.cardId);
  if(!rc||!rc.effect||rc.effect.kind!==kind)throw new Error('Ese Resource no es la carta esperada');
  var mode=opts.mode||'cancel';
  if(mode==='cancel'){
    var tgt=findNode(opts.targetUid);
    if(!tgt)throw new Error(rc.name+': objetivo inexistente');
    fnCancel(tgt,card(tgt.cardId));
    re.tokens--;re.usedThisTurn=true;
    return {ok:true,mode:'cancel'};
  }
  if(!S.attack||S.attack.resolved)throw new Error(rc.name+': no hay ataque en curso (el bono se aplica antes de tirar)');
  var A=S.attack,at=findNode(A.targetUid),atc=at?card(at.cardId):null;
  fnBoost(A,at,atc);
  re.tokens--;re.usedThisTurn=true;
  return {ok:true,mode:mode};
}
E.useBigfoot=function(pid,opts){
  return l36Use(pid,opts,'bigfoot_cancel',
    function(tgt,tc){ if(!hasAttr(tc,'media',tgt))throw new Error('Bigfoot: el objetivo debe ser un grupo Media'); l36CancelSpent(tgt,'Bigfoot'); },
    function(A,at,atc){
      if(A.type!=='control')throw new Error('Bigfoot: el +3 solo sirve en Intentos de Control');
      if(!hasAttr(atc,'green',at))throw new Error('Bigfoot: el +3 solo sirve contra grupos Green');
      A.boosts.push({name:'Bigfoot',v:3});
      log('Bigfoot: +3 al Intento de Control contra '+atc.name);
    });
};
E.useHallucinations=function(pid,opts){
  return l36Use(pid,opts,'hallu_cancel',
    function(tgt,tc){ if(!tc||tc.subtype!=='personality')throw new Error('Hallucinations: el objetivo debe ser un Personality'); l36CancelSpent(tgt,'Hallucinations'); },
    function(A,at,atc){
      if(A.type!=='destroy')throw new Error('Hallucinations: el +3 solo sirve en Intentos de Destruir');
      if(!atc||atc.subtype!=='personality')throw new Error('Hallucinations: el +3 solo sirve contra Personalities');
      A.boosts.push({name:'Hallucinations',v:3});
      log('Hallucinations: +3 al Intento de Destruir contra '+atc.name);
    });
};
E.useLochNess=function(pid,opts){
  return l36Use(pid,opts,'ness_cancel',
    function(tgt,tc){ if(!hasAttr(tc,'coastal',tgt))throw new Error('Loch Ness: el objetivo debe ser un lugar Coastal'); l36CancelSpent(tgt,'Loch Ness'); },
    function(A,at,atc){
      if(A.type==='disaster'){
        if(!hasAttr(atc,'coastal',at))throw new Error('Loch Ness: el +4 solo sirve a Disasters contra lugares Coastal');
        A.boosts.push({name:'Loch Ness',v:4});
        log('Loch Ness: +4 al Disaster contra '+atc.name);
        return;
      }
      if(A.type!=='destroy')throw new Error('Loch Ness: el +4 solo sirve en Intentos de Destruir o Disasters');
      if(!hasAttr(atc,'coastal',at))throw new Error('Loch Ness: el +4 solo sirve contra lugares Coastal');
      A.boosts.push({name:'Loch Ness',v:4});
      log('Loch Ness: +4 al Intento de Destruir contra '+atc.name);
    });
};
E.useFrogGod=function(pid,opts){
  opts=opts||{};
  var R=findResourceEntry(opts.resourceUid);
  if(!R||R.pid!==pid)throw new Error('Resource no encontrado o no es tuyo');
  var re=R.entry,rc=card(re.cardId);
  if(!rc||!rc.effect||rc.effect.kind!=='froggod_interfere')throw new Error('Ese Resource no es The Frog God');
  if((re.tokens||0)<1)throw new Error(rc.name+': sin ficha de accion');
  if(!S.attack||S.attack.resolved)throw new Error(rc.name+': no hay ataque en curso');
  var A=S.attack;
  if(!A.privilege)throw new Error(rc.name+': el ataque NO es privilegiado (cualquiera puede intervenir igual)');
  re.tokens--;re.usedThisTurn=true;
  S.frogGodOpen={pid:pid,turn:S.turn};
  log('The Frog God abre la interferencia para '+S.players[pid].name+' en el ataque privilegiado');
  return {ok:true};
};
E.useAttackBonus=function(pid,opts){
  opts=opts||{};
  requireOwnMain(pid);
  var R=findResourceEntry(opts.resourceUid);
  if(!R)throw new Error('Ese Resource no esta en juego');
  if(R.pid!==pid)throw new Error('Ese Resource no es tuyo');
  var rc=card(R.entry.cardId), rEff=(rc.effect||{}), act=R.entry.action;
  if(!act||act.kind!=='res_attack_bonus')
    throw new Error(rc.name+': su accion todavia no esta implementada');
  if(rEff.oncePerTurn&&R.entry.usedThisTurn)
    throw new Error(rc.name+': "Can act once per turn" y ya ha actuado este turno');
  var A=S.attack;
  if(!A||A.resolved)
    throw new Error(rc.name+': "its action can be used" necesita un ataque ya declarado: usa su ACCION con el ataque abierto, ANTES de la tirada');
  var aType23=String(A.type||'').toLowerCase();
  if(rEff.atkType&&aType23!==rEff.atkType)
    throw new Error(rc.name+': solo se usa en un ataque a '+rEff.atkType+' (este ataque es a "'+String(A.type)+'")');
  if(rEff.anyAttacker===false&&A.attackerUid&&findOwnerPid(A.attackerUid)!==pid)
    throw new Error(rc.name+': solo puede ayudar a un ataque tuyo');
  var tgtN23=A.targetUid?findNode(A.targetUid):null;
  var tgtC23=tgtN23?card(tgtN23.cardId):null;
  if(Array.isArray(rEff.targetAttrsAny)&&rEff.targetAttrsAny.length){
    var ok23=false;
    for(var q23=0;q23<rEff.targetAttrsAny.length;q23++)
      if(tgtC23&&hasAttr(tgtC23,rEff.targetAttrsAny[q23],tgtN23))ok23=true;
    if(!ok23)
      throw new Error(rc.name+': "any attempt to control any '+rEff.targetAttrsAny.join(', ')+' group" — el objetivo del ataque no tiene ninguno de esos atributos');
  }
  var v23=rEff.boostValue;
  if(rEff.boostByAtkType){
    v23=(typeof rEff.boostByAtkType[aType23]==='number')?rEff.boostByAtkType[aType23]:null;
    if(v23==null)throw new Error(rc.name+': su bonus no encaja en un ataque a "'+String(A.type)+'"');
  }
  if(typeof v23!=='number'||!v23)
    throw new Error(rc.name+': el ataque no encaja en ningun valor de bonus');
  if(rEff.oncePerTurn)R.entry.usedThisTurn=true;
  A.boosts.push({name:rc.name,v:v23});
  log(rc.name+' se usa: '+v23+' al Poder de este ataque a '+aType23);
  return publicState();
};
E.useDisasterBoost=function(pid,opts){
  opts=opts||{};
  requireOwnMain(pid);
  var R=findResourceEntry(opts.resourceUid);
  if(!R)throw new Error('Ese Resource no esta en juego');
  if(R.pid!==pid)throw new Error('Ese Resource no es tuyo');
  var rc=card(R.entry.cardId), rEff=(rc.effect||{}), act=R.entry.action;
  if(!act||act.kind!=='disaster_defence'||act.mode!=='boost_attack')
    throw new Error(rc.name+': su accion todavia no esta implementada');
  if(R.entry.usedThisTurn)
    throw new Error(rc.name+': "This device can act once per turn" y ya ha actuado este turno');
  R.entry.usedThisTurn=true;
  log(rc.name+' se usa: +'+(rEff.boostValue||0)+' al Poder de cualquier ataque a destruir o Disaster de este turno');
  return publicState();
};
E.useResDestroy=function(pid,opts){
  opts=opts||{};
  requireOwnMain(pid);
  if(S.pendingResDestroy)throw new Error('Ya hay una accion de Resource esperando resolucion');
  var R=findResourceEntry(opts.resourceUid);
  if(!R)throw new Error('Ese Resource no esta en juego');
  if(R.pid!==pid)throw new Error('Ese Resource no es tuyo');
  var rc=card(R.entry.cardId), rEff=(rc.effect||{}), act=R.entry.action;
  if(!act||act.kind!=='resource_effect'||act.mode!=='suicide_squad')
    throw new Error(rc.name+': su accion todavia no esta implementada');
  if(rEff.notDuringPrivileged&&S.attack&&S.attack.privilege)
    throw new Error(rc.name+': no se puede usar durante un ataque privilegiado');
  S.pendingResDestroy={byPid:pid,resourceUid:R.entry.uid,mode:act.mode};
  return publicState();
};
E.resolveResDestroy=function(act){
  act=act||{};
  var W=S.pendingResDestroy;
  if(!W)return publicState();
  S.pendingResDestroy=null;
  if(act.pass)return publicState();
  if(act.resUid==null)return publicState();
  var T=findResourceEntry(W.resourceUid);
  if(!T)throw new Error('El Resource que iba a actuar ya no esta en juego');
  var SS=card(T.entry.cardId);
  var V=findResourceEntry(act.resUid);
  if(!V)throw new Error(SS.name+': ese Resource ya no esta en juego');
  if(V.pid===T.pid)throw new Error(SS.name+': solo puede destruir Resources de un rival');
  var targetName=card(V.entry.cardId).name;
  var roll=d6(), killedT=false, killedS=false, msg='';
  if(roll===1)killedT=true; else if(roll<=5){killedT=true;killedS=true;} else killedS=true;
  if(killedT){var arrT=S.players[V.pid].resources;arrT.splice(arrT.indexOf(V.entry),1);S.groupDiscard.push(V.entry.cardId);S.lastDestroyedResource={cardId:V.entry.cardId,uid:V.entry.uid,pid:V.pid};}
  if(killedS){var arrS=S.players[T.pid].resources;arrS.splice(arrS.indexOf(T.entry),1);S.groupDiscard.push(T.entry.cardId);}
  if(roll===1)msg=SS.name+' sale bien: '+targetName+' se destruye y '+SS.name+' sobrevive y puede usarse otra vez';
  else if(roll<=5)msg=SS.name+' sacrifica la carta: '+targetName+' y '+SS.name+' quedan destruidas y se descartan';
  else msg=SS.name+' falla y se destruye; '+targetName+' sobrevive';
  log(msg+' (dado '+roll+')');
  return publicState();
};

E.useGadgetAction=function(pid,opts){
  opts=opts||{};
  requireOwnMain(pid);
  if(S.attack||S.pendingAttack)
    throw new Error('No puedes usar la accion de tu Gadget durante un ataque privilegiado');
  if(S.pendingAlignEdit)throw new Error('Ya hay una accion de Gadget esperando resolucion');
  /* P1-077 - los Resources NO viven en el arbol de grupos: estan en el array plano
   * `pl.resources` con uid 'r'+n. findNode() solo recorre `S.players[p].structure`, asi
   * que findNode('r12') devolvia SIEMPRE null y E.useGadgetAction SIEMPRE lanzaba
   * "Los Lasers no estan en tu mesa": 332 Orbital Mind Control Lasers era INJUGABLE.
   * No se arregla metiendo pl.resources dentro de findNode: los nodos de grupo tienen
   * `children`, `tokens` de grupo y se usan en spendGroupToken/nodeAligns/noTokensFlag, y
   * una entrada de Resource no tiene esa forma. Por eso existe findResourceEntry(). */
  var ownR=findResourceEntry(opts.resourceUid);
  if(!ownR)throw new Error('Los Lasers no estan en tu mesa');
  S.pendingAlignEdit={byPid:pid,resourceUid:opts.resourceUid,mode:'gadget_action'};
  return publicState();
};

/* Cierra la ventana de 332 y aplica la edicion. Idempotente sin ventana, como
 * resolvePendingTurnStart. Valida TODO antes de mutar: si la alineacion no
 * cambia, no se cobra nada. */
E.resolveAlignEdit=function(act){
  act=act||{};
  var W=S.pendingAlignEdit;
  if(!W)return publicState();
  S.pendingAlignEdit=null;
  var pid=W.byPid;
  if(act.pass)return publicState();
  var ndR=findResourceEntry(W.resourceUid); /* P1-077: ver nota en E.useGadgetAction */
  if(!ndR)throw new Error('Los Lasers ya no estan en tu mesa');
  var t=findNode(act.targetUid);
  if(!t)throw new Error('Ese grupo no esta en tu mesa');
  var owner=findOwnerPid(act.targetUid);
  if(owner==null)throw new Error('Ese grupo ya no esta en juego');
  if(card(t.cardId).type!=='group')throw new Error('Solo puedes re-alinear un Group');
  var op=String(act.op||'invert');
  if(['add','remove','invert'].indexOf(op)<0)throw new Error('Operacion de alineacion desconocida');
  var al=String(act.align||'').toLowerCase();
  if(CANON_ALIGNMENTS.indexOf(al)<0)throw new Error('"'+al+'" no es una alineacion oficial');
  var before=nodeAligns(t).slice();
  /* P1-064 — la marca de temporalidad va en `t` (el nodo que se EDITA), no en
   * `nd` (el nodo del Gadget que paga). applyAlignEdit elige capa con
   * `node.temporary` sobre el nodo que recibe, asi que marcandolo en `nd` la
   * edit caia en la capa PERMANENTE (alignsRemoved) y no caducaba nunca: el
   * texto de 332 dice "the change lasts only for the rest of the current
   * player's turn". La regresion L9 lo cazo (332 quita 'violent' y al turno
   * siguiente seguia sin 'violent'). */
  t.temporary=true; /* 332: la edit dura solo este turno */
  var changed=applyAlignEdit(op,al,t,null);
  delete t.temporary;
  var after=nodeAligns(t);
  if(!changed){
    log(card(t.cardId).name+' ya era '+(op==='add'?'+':(op==='remove'?'-':''))+al+': la accion no cambia nada');
  }else{
    log('Los Lasers hacen que '+card(t.cardId).name+' pase a '+after.join(', ')+' (dura este turno)');
  }
  return publicState();
};

/* 357 — Rewriting History se juega como Plot: el coste es DISYUNTIVO (una accion
 * de tu Illuminati, O grupos Media con Poder total >= 8) y el efecto es
 * retroactivo sobre un grupo ya destruido. Se expone aparte porque su objetivo
 * no es un nodo: es un cardId de destroyedByMe. */
E.resolveRewritingHistory=function(act){
  act=act||{};
  var d=S.pendingEvent;
  if(!d)return publicState();
  var P=d.owner||{};
  var pid=P.byPid;
  /* P1-066 - `!pid` es TRUE para el jugador 0 (0 es falsy), asi que 357 se
   * resolvia en silencio para el PRIMER jugador y no hacia nada: el overlay
   * retro nunca se aplicaba y no se logueaba nada. Misma clase que el
   * `owner<0` de findOwnerPid (P1-063). La ausencia se comprueba con ==null. */
  if(pid==null||pid===undefined||!S.players[pid])return publicState();
  var ixD=d.data||{};
  var cd=act.retroCardId!=null?act.retroCardId:ixD.retroCardId;
  if(cd===undefined||cd===null)throw new Error('No hay ningun grupo destruido que reescribir');
  var op=String(act.op||'invert');
  if(['add','remove','invert'].indexOf(op)<0)throw new Error('Operacion de alineacion desconocida');
  var al=String(act.align||'').toLowerCase();
  if(CANON_ALIGNMENTS.indexOf(al)<0)throw new Error('"'+al+'" no es una alineacion oficial');
  var before=retroAlignsOf(cd).slice();
  var changed=applyAlignEdit(op,al,null,cd);
  var after=retroAlignsOf(cd);
  /* La ventana se cierra SIEMPRE, incluso si la eleccion no cambia nada: si
   * quedara abierta, endTurn la rechazaria y la partida se quedaria bloqueada. */
  S.pendingEvent=null;
  if(changed)log('Reescriben la historia: '+card(cd).name+' ahora es '+after.join(', '));
  else log(card(cd).name+' ya era '+al+': reescribir la historia no cambia nada');
  return publicState();
};

function requireOwnMain(pid,allowSenated){
  /* L31 — Senate Investigating Committee: "He may draw cards and place Action
   * tokens, but can do nothing else." El dueño del senateLock conserva solo el
   * robo (drawPlot/drawGroup pasan allowSenated=true); canjear (exchangeForPlot)
   * y el resto de acciones siguen bloqueadas. */
  var sPl=S.players[pid];
  if(!allowSenated&&sPl&&sPl.flags.senateLock&&S.turn>=sPl.flags.senateLock)
    throw new Error('Senate Investigating Committee: solo puedes robar cartas y colocar Action tokens este turno');
  if(S.phase!=='main')throw new Error('Fuera de la fase principal');
  if(pid!==S.currentPid)throw new Error('No es tu turno');
}

/* ---------------- placement ---------------- */
function placeUnder(pid,handIdx,parentUid){
  var pl=S.players[pid];
  var hi=pl.hand.indexOf(handIdx);
  if(hi<0)throw new Error('Carta no está en tu mano');
  var parentNode=findNode(parentUid)||findInTree(pl.structure,parentUid);
  if(!parentNode||findOwnerPid(parentNode.uid)!==pid)
    throw new Error('El punto de colocación debe ser un grupo propio');
  if(!isOpenArrow(parentNode))throw new Error('Sin flecha de control libre en '+parentNode.uid);
  var nd={uid:'n'+(S.uidCounter++),cardId:handIdx,children:[],tokens:1};
  parentNode.children.push(nd);
  pl.hadPuppet=true; /* ver checkElimination */
  pl.hand.splice(hi,1);
  return nd;
}

/* ================= L11 - JUGAR UN DUPLICADO DESDE LA MANO (220, 227, 287, 309) =================
 * HALLAZGO DE ALCANCE que obliga a este diseno: barrido de `children.push` en todo
 * engine.js = 5 sitios, y el UNICO que crea un nodo desde la mano es `placeUnder`
 * (L1680), que a su vez se llama desde UN solo sitio: `E.autoTakeover`. Es decir,
 * **NO existe ninguna API para jugar un Grupo desde la mano a mitad de partida**.
 * Por eso estas 4 cartas no son "un enganche" sino un PUNTO DE ENTRADA NUEVO.
 *
 * Y la mecanica real es la INVERSA de lo que decia el plan: la habilitadora (220/
 * 227/287/309) NO es el duplicado. El duplicado es OTRA carta que el jugador juega
 * desde la mano, y la habilitadora se juega EN ESE MOMENTO ("Used this card when
 * you play..."). Por eso aqui NO hay ventana de reaccion: se juegan LAS DOS cartas
 * en una sola llamada. Eso elimina por construccion los 4 riesgos que las ventanas
 * nuevas traen (guarda de endTurn, proyeccion en publicState, settler en ai.js) y
 * por eso una partida AI-vs-AI con estas cartas no puede colgarse.
 *
 * Efecto comun a las 4: "The original X no longer counts as destroyed for the goals
 * of whoever destroyed it" => des-contar el original del contador de quien lo destruyo.
 * 309 anade su propia excepcion ("cannot help a Personality who was Assassinated")
 * y por eso declara `dupOf:'group'` y NO `needsAssassination`.
 */
/* Localiza el ORIGINAL que esta habilitadora libera y devuelve el plan de
 * des-conteo. Falla con el motivo oficial si el original no existe, y lo hace
 * ANTES de que la funcion llamante haya tocado nada (atomicidad). */
function dupOriginalPlanL11(cardId,needAss){
  /* L33 — 192 And Stay Dead!: "gone forever no card or special ability can revive it". */
  if(S.goneForever&&S.goneForever.indexOf(cardId)>=0)return null;
  for(var q=0;q<S.players.length;q++){
    var oq=S.players[q];
    var inAss=(oq.assassinatedBy||[]).indexOf(cardId)>=0;
    var inDes=oq.destroyedByMe.indexOf(cardId)>=0;
    if(needAss?!inAss:!inDes)continue;
    return {ownerPid:q,ownerName:oq.name,assassinated:inAss,wasInDestroyed:inDes};
  }
  return null;
}
E.playGroupFromHand=function(pid,dupIdx,enablerIdx,parentUid){
  requireOwnMain(pid);
  var pl=S.players[pid];
  /* --- 1. las DOS cartas en la mano --- */
  if(pl.hand.indexOf(enablerIdx)<0)throw new Error('La carta habilitadora no esta en tu mano');
  if(pl.hand.indexOf(dupIdx)<0)throw new Error('El duplicado no esta en tu mano');
  if(dupIdx===enablerIdx)throw new Error('La habilitadora y el duplicado no pueden ser la misma carta');
  var ec=card(enablerIdx),dc=card(dupIdx);
  if(!ec||!dc)throw new Error('Carta inexistente');
  if(!ec.effect||ec.effect.kind!=='dup_enabler')
    throw new Error(ec.name+' no es una carta habilitadora de duplicados');
  var eff=ec.effect;
  /* --- 2. ALCANCE: la habilitadora tiene que encajar con el duplicado --- */
  var needAss=!!eff.needsAssassination;
  var wantType=(eff.dupOf==='personality')?'illuminati':'group';
  if(dc.type!==wantType)
    throw new Error(ec.name+' solo habilita duplicar '+(eff.dupOf==='personality'?'una Personality':'un Group')+' y '+dc.name+' es '+dc.type);
  var plan=dupOriginalPlanL11(dupIdx,needAss);
  if(plan==null)
    throw new Error(ec.name+': no hay ningun '+(needAss?'asesinado':'destruido')+' al que '+dc.name+' pueda duplicar');
  /* --- 3. COSTE: validado ENTERO antes de mutar nada (dos pasadas, atomicidad) --- */
  var spendL11=[],costL11={via:null,groups:[]};
  if(eff.payIllum&&eff.payMinPower){
    /* 227 Counter-Revolution: "an action by your Illuminati, OR by Government group
       with a combined Power of at least 10". P1-018: `government` es una ALINEACION,
       no un atributo (los 14 atributos del glosario no lo incluyen), asi que el
       filtro es nodeAligns y NO hasAttr. Leerlo como atributo seria clausula muerta. */
    if(pl.illumTokens>=1)costL11={via:'illuminati',groups:[]};
    else{
      var needL11=eff.payMinPower,pickedL11=[];
      walk(pl.structure,function(n){
        if(needL11<=0)return;
        if(!(n.tokens>=1)||noTokensFlag(n))return;
        var nc=card(n.cardId);
        if(!nc||nc.type!=='group')return;
        if(nodeAligns(n,nc).indexOf(eff.payAlign)<0)return;
        var pw=curPower(n);
        if(pw>0){pickedL11.push({uid:n.uid,name:nc.name,power:pw});needL11-=pw;}
      });
      if(needL11>0)throw new Error(ec.name+': tus grupos '+eff.payAlign+' sin ficha solo aportan Poder '+(eff.payMinPower-needL11)+' de los '+eff.payMinPower);
      costL11={via:eff.payAttr2||eff.payAlign,power:eff.payMinPower,groups:pickedL11.map(function(g){return g.name;})};
      pickedL11.forEach(function(g){spendL11.push(g.uid);});
    }
  }else if(eff.payAttr){
    /* 309 Media Blitz: "must spend an action by a Media group". */
    var anL11=firstUsableAid(pid,function(cL11,nL11){return hasAttr(cL11,eff.payAttr,nL11);});
    if(!anL11)throw new Error(ec.name+': necesitas la accion de un grupo tuyo con el atributo '+eff.payAttr);
    costL11={via:eff.payAttr,groups:[anL11.name]};
    spendL11.push(anL11.uid);
  }else if(eff.payAnyGroup){
    /* 287 Imposter. P1-070: el texto dice "an action from one group with an
     * alignment IN COMMON with the Personality", pero las Personalities SON los
     * Illuminati y el reglamento oficial dice que NUNCA tienen alineaciones ni
     * atributos (glosario; mismo sitio que P1-032). La clausula "en comun" se
     * queda pues SIN REFERENTE en el modelo de datos: implementarla literalmente
     * la dejaria IMPAGABLE (la clase exacta de P1-050, pero detectada por la
     * regresion y no leyendo el codigo). Se paga con la accion de cualquier grupo
     * propio y la limitacion queda DECLARADA en el audit en vez de dejar una
     * clausula muerta. Si algun dia el catalogo modela las alineaciones de las
     * Personalities, este gate puede volverse estricto sin cambiar la carta. */
    var anG=null;
    walk(pl.structure,function(n){
      if(anG||!(n.tokens>=1)||noTokensFlag(n))return;
      var nc=card(n.cardId);
      if(nc&&nc.type==='group')anG={uid:n.uid,name:nc.name,align:null};
    });
    if(!anG)throw new Error(ec.name+': necesitas la accion de un grupo tuyo');
    costL11={via:'any-group',groups:[anG.name]};
    spendL11.push(anG.uid);
  }
  /* --- 4. MUTAR (todo validado): primero el coste --- */
  spendL11.forEach(function(uL11){spendGroupToken(pid,uL11);});
  if(costL11.via==='illuminati')pl.illumTokens--;
  /* --- 5. el duplicado entra en juego (placeUnder ya lo quita de la mano) --- */
  var nd=placeUnder(pid,dupIdx,parentUid);
  nd.isDuplicate=true;
  nd.dupOfCardId=dupIdx;
  /* --- 6. la habilitadora es un Plot jugado: al descarte --- */
  removeFromHand(pl,enablerIdx);
  S.plotDiscard.push(enablerIdx);
  /* --- 7. DES-CONTAR el original de quien lo destruyo (el efecto comun a las 4) --- */
  var oq=S.players[plan.ownerPid];
  var kd=oq.destroyedByMe.indexOf(dupIdx);
  if(kd>=0)oq.destroyedByMe.splice(kd,1);
  if(plan.assassinated){
    var ka=(oq.assassinatedBy||[]).indexOf(dupIdx);
    if(ka>=0)oq.assassinatedBy.splice(ka,1);
  }
  log(pl.name+' juega '+dc.name+' como DUPLICADO con '+ec.name+
      ' ('+(needAss?'asesinado':'destruido')+' por '+plan.ownerName+'): ya no cuenta como destruido');
  /* L30 — Payoff: "Play this card immediately when a rival plays a duplicate
     card for any Group you control." El suceso es el juego del duplicado;
     la ventana solo abre si alguien tiene Payoff en mano (openEventWindow). */
  openEventWindow({kind:'dup_played',byPid:pid,label:pl.name+' juega el duplicado '+dc.name,
    data:{nodeUid:nd.uid,dupIdx:dupIdx,dupName:dc.name,enablerIdx:enablerIdx,
          ownerPid:plan.ownerPid,claimed:false}});
  var out=publicState();
  out.lastPlotResult={ok:true,plot:ec.name,duplicate:dc.name,cost:costL11,
    releasedFrom:plan.ownerName,releasedFromPid:plan.ownerPid,assassinated:plan.assassinated};
  return out;
};

E.autoTakeover=function(pid,handIdx,parentUid){
  requireOwnMain(pid);
  var pl=S.players[pid];
  if(pl.flags.autoTakeoverBlocked)throw new Error('No puedes hacer un takeover automático: un rival lo ha anulado este turno');
  if(pl.flags.autoTakeover)throw new Error('Ya usaste el takeover automático de este turno');
  var c=card(handIdx);
  if(!c)throw new Error('Carta inexistente');
  if(c.type==='resource'){
    pl.flags.autoTakeover=true;
    removeFromHand(pl,handIdx);
    pl.resources.push({uid:'r'+(S.uidCounter++),cardId:handIdx,linkedTo:parentUid||pl.illumId,tokens:0});
    log(pl.name+' coloca el recurso '+c.name+' (takeover automático)');
    return publicState();
  }
  if(c.type!=='group')throw new Error('Solo Groups/Resources en takeover automático');
  var nd=placeUnder(pid,handIdx,parentUid); /* puede lanzar si no hay flecha: NO consume el takeover */
  pl.flags.autoTakeover=true;
  log(pl.name+' toma posesión automática de '+c.name);
  /* L6 — 210 Botched Contact / 359 Sabotage. El grupo YA esta en la mesa, asi que
     "He must return that Group to his hand" tiene sentido. NO se engancha en un
     takeover fallido: en este motor un takeover fallido lanza y la carta se queda
     en la mano del rival, de modo que devolverla seria un no-op (el mismo motivo
     por el que 412 Vultures quedo bloqueada en §38.5). `aligns` viaja en `data`
     porque 359 exige que el grupo que paga COMPARTA alineacion con este grupo, y
     el nodo puede desaparecer antes de que la ventana se cierre. */
  openEventWindow({kind:'autoTakeover',byPid:pid,label:'takeover automatico de '+c.name,
    data:{nodeUid:nd.uid,cardIdx:handIdx,aligns:nodeAligns(nd,c).slice(),
          returnedBy:null,blocked:null}});
  return publicState();
};

function rejectUnverifiedCard(c){
  var kind=c&&c.effect&&c.effect.kind;
  if(!kind||kind==='unverified'||kind==='ability_unverified'||kind==='plot_generic'||kind==='resource_generic'||kind==='generic'){
    throw new Error('La carta "'+(c&&c.name||'desconocida')+'" no tiene una mecánica verificada; no puede jugarse todavía.');
  }
}

/* L35 — 402 Flying Saucer, modo sin link: "the Flying Saucer lets you make an
   automatic takeover of one extra Resource card each turn, provided you discard
   your top undrawn Plot card in exchange". Pagas el coste ANTES de colocar
   (el motor nunca deja estado a medias). Una vez por turno. */
E.saucerTakeover=function(pid,handIdx,parentUid){
  requireOwnMain(pid);
  var pl=S.players[pid];
  if(pl.flags.saucerTaken===S.turn)throw new Error('Flying Saucer: ya hiciste el takeover extra de este turno');
  if(pl.flags.autoTakeoverBlocked)throw new Error('El takeover automático está bloqueado este turno');
  var rs=resEntryOf(pid,'saucer_def');
  if(!rs)throw new Error('Flying Saucer: necesitas el Flying Saucer en juego');
  if(rs.linkedTo&&rs.linkedTo!==pl.illumId)throw new Error('Flying Saucer: solo funciona sin link (enlazado defiende a su Personality)');
  var c=card(handIdx);
  if(!c||c.type!=='resource')throw new Error('Flying Saucer: solo puedes tomar una Resource de tu mano');
  if(!S.plotDeck.length)throw new Error('Flying Saucer: el mazo de Plots esta vacio (no hay coste que pagar)');
  S.plotDiscard.push(S.plotDeck.pop());
  removeFromHand(pl,handIdx);
  pl.resources.push({uid:'r'+(S.uidCounter++),cardId:handIdx,linkedTo:parentUid||pl.illumId,tokens:0});
  pl.flags.saucerTaken=S.turn;
  log('Flying Saucer: takeover automatico de '+c.name+' (pagaste el Plot de arriba del mazo)');
  return true;
};

E.playResource=function(pid,handIdx,linkedToUid){
  requireOwnMain(pid);
  var pl=S.players[pid];
  if(pl.usedResourceThisTurn)throw new Error('Solo 1 Resource por turno mediante acción');
  if(pl.illumTokens<1)throw new Error('Sin acciones Illuminati');
  var c=card(handIdx);
  if(!c||c.type!=='resource')throw new Error('No es un Resource');
  rejectUnverifiedCard(c);
  /* P1-031 - E.playResource NUNCA despachaba por effect.kind: enlazaba el
   * Resource y no ejecutaba nada. Hoy solo hay un Resource con mecanica
   * verificada (344 Principia Discordia, kind bulk_power) y por eso 344 no se
   * podia jugar en absoluto; el defecto estaba latente. Se ejecuta el mismo
   * cuerpo que E.playPlot, y el default LANZA para que ningun Resource con
   * mecanica pueda volver a jugarse en silencio. rejectUnverifiedCard ya ha
   * descartado los kind === "unverified", asi que lo que llega aqui tiene
   * mecanica verificada y por tanto merece un error explicito. */
  var resFx = (c.effect || {}).kind;
  /* L8b — 233/367 pasan a ser `case` REALES (antes esta cadena era if/else): el gate
   * de FASE 4 detecta las ramas con /case\s+'([a-z0-9_]+)'\s*:/ sobre TODO el motor,
   * asi que un `else if` para un Resource con mecanica verificada haria que el gate
   * viera una carta clasificada cuya rama "no existe" y tirara la suite.
   * Kind `draw_hook`: colocar el Resource NO hace nada visible; lo que hace es
   * REGISTRAR el gancho en la entrada que se va a enlazar. El efecto se vera en el
   * proximo robo (ver deferDrawForHook). El registro va despues del `push` para
   * poder dejar la referencia en la MISMA entrada. */
  switch(resFx){
    case 'bulk_power': applyBulkPower(pid, c, c.effect); break;
    /* L33 — Cyborg Soldiers / Necronomicon: se enlazan a un grupo Violent
       (Necronomicon tambien acepta Magic) y DOBRAN su Poder (nd.linkMul,
       leido por curPower). destroyGroup borra el Cyborg; el Necronomicon
       se deslinkea. */
    case 'cyborg_link':{
      var ndC=findNode(linkedToUid);
      if(!ndC||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a un grupo tuyo');
      var ccC3=card(ndC.cardId);
      if(!nodeAligns(ndC,ccC3).some(function(aC){return aC==='violent';}))throw new Error(c.name+': el anfitrion debe ser Violent');
      ndC.linkMul=2;
      log(c.name+': el Poder de '+ccC3.name+' se dobla');
      break;
    }
    case 'necro_link':{
      var ndN=findNode(linkedToUid);
      if(!ndN||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a un grupo tuyo');
      var ccN=card(ndN.cardId);
      var alN=nodeAligns(ndN,ccN);
      if(!alN.some(function(aN){return aN==='violent'||aN==='magic';}))throw new Error(c.name+': el anfitrion debe ser Violent o Magic');
      ndN.linkMul=2;
      log(c.name+': el Poder de '+ccN.name+' se dobla... y el libro vigila');
      break;
    }
    case 'hidden_city':{
      /* L33 — Hidden City: "+2 to their Power and Global Power" del Illuminati.
         El bono va al nodo del Illuminati (powerMods aditivo); removeResUid lo
         limpia si la carta sale del juego. */
      var iuH=null;
      walk(pl.structure,function(nh){if(!iuH&&nh.cardId===pl.illumId)iuH=nh;});
      if(!iuH)throw new Error(c.name+': no encuentro tu nodo Illuminati');
      iuH.powerMods=iuH.powerMods||[];
      iuH.powerMods.push({name:'Hidden City',v:2});
      log(c.name+': el Illuminati gana +2 de Poder y Poder Global');
      break;
    }
    case 'draw_hook': break;
    case 'resource_effect':{
      /* L12 - 378 Suicide Squad y 413 Warehouse 23 son Resource cards: colocar la carta NO
       * ejecuta su efecto. 378 dice 'Can be used to...', o sea que se USA despues, y 413
       * solo acumula. Aqui solo se VALIDA el modo y nada mas; el registro de la capacidad
       * va DESPUES del push, en la misma entrada, igual que hace draw_hook con su gancho.
       * 236/348/400 son Plot cards y NO pasan por aqui. */
      if(c.effect.mode!=='warehouse'&&c.effect.mode!=='suicide_squad')
        throw new Error(c.name+': un Resource no puede llevar el modo '+String(c.effect.mode)+' (esa mecanica es de una Plot card)');
      break;
    }
    case 'disaster_defence':{
      /* L13 - 245 Earthquake Projector es la UNICA de las 5 que es Resource card.
       * Colocarla NO ejecuta nada: su "+2 al Poder" se activa cuando el jugador USA
       * el device (una vez por turno, segun el impreso), asi que aqui solo se VALIDA
       * el modo y el registro de la capacidad va DESPUES del push, igual que 378/413. */
      if(c.effect.mode!=='boost_attack')
        throw new Error(c.name+': un Resource no puede llevar el modo '+String(c.effect.mode)+' (esa mecanica es de una Plot card)');
      break;
    }
    case 'res_attack_bonus':{
      /* L23 - las 3 cartas de esta familia (Mercenaries, Spear of Longinus, The
       * Library at Alexandria). Colocar el Resource NO ejecuta nada: su capacidad
       * se activa cuando el jugador USA su ACCION mientras un ataque ya esta
       * declarado, asi que aqui solo se VALIDA el modo (misma leccion que L13
       * Earthquake Projector y que el draw_hook de L12/L13). */
      var md23=String(c.effect.mode||'');
      if(md23!=='atk_type_bonus'&&md23!=='any_destroy'&&md23!=='target_attrs')
        throw new Error(c.name+': un Resource no puede llevar el modo '+md23+' (esa mecanica es de una Plot card)');
      break;
    }
    case 'linked_token_source':{
      /* L31 — 335 Perpetual Motion Machine. Colocar el device solo VALIDA el
       * enlace: "The group linked to this card device gets one extra Action
       * token at the beginning of each turn" — el token lo da beginTurn (L31),
       * aqui solo se exige que el destino sea un grupo propio de la estructura
       * (no la root Illuminati: findNode no la encuentra). */
      if(!linkedToUid)throw new Error(c.name+': elige el grupo al que enlazas el device');
      var ndPMM=findNode(linkedToUid);
      if(!ndPMM||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': solo puedes enlazarlo a un grupo de tu propia estructura');
      break;
    }
    case 'weird_refuel':{
      /* L32 — 215 Center for Weird Studies: colocar el Resource no ejecuta
       * nada; la habilidad activable vive en E.weirdRefuel. */
      break;
    }
    case 'xanadu_loyal':{
      /* Xanadu es Resource (carta "Unique", sin objetivo): su lealtad es un
         pasivo de su dueno mientras siga en juego, asi que colocar no hace mas
         que registrarla. El veto al bonus de duplicados vive en faction_boost. */
      log(c.name+': tus grupos no sufren el bonus de las cartas duplicadas');
      break;
    }
    case 'disaster_mod':{
      /* L32 — 414 Weather Satellite: colocar el Resource no ejecuta nada; el
       * +1 token extra lo da beginTurn (L32) y el modificador de ataques es
       * E.weatherMod. */
      break;
    }
    case 'angel_reroll':{
      /* L34 — 193 Angel's Feather: se linkea a un grupo Peaceful propio. */
      var ndAF=findNode(linkedToUid);
      if(!ndAF||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a un grupo tuyo');
      var ccAF=card(ndAF.cardId);
      if(!nodeAligns(ndAF,ccAF).some(function(aAF){return aAF==='peaceful';}))throw new Error(c.name+': el anfitrion debe ser Peaceful');
      log(c.name+': enlazado — los fallos de control del grupo y los exitos contra tus Peaceful se repiten');
      break;
    }
    case 'mask_join':{
      /* L34 — 237 Death Mask: se linkea a un grupo Magic propio; su accion entra
       * en ataques tras los dados (ventana pendingMask). */
      var ndDM=findNode(linkedToUid);
      if(!ndDM||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a un grupo tuyo');
      var ccDM=card(ndDM.cardId);
      if(!hasAttr(ccDM,'magic',ndDM))throw new Error(c.name+': el anfitrion debe ser Magic');
      log(c.name+': enlazado — el grupo Magic puede entrar en cualquier ataque tras los dados');
      break;
    }
    case 'thor_boost':{
      /* L34 — 274 Hammer of Thor: colocacion no-op; la accion vive en E.thorBoost. */
      break;
    }
    case 'rogue_boost':{
      /* L34 — 358 Rogue Boomer: colocacion no-op; pasiva en declareAttack y el
       * +10 de una sola vez en E.rogueBoom. */
      break;
    }
    case 'bronze_keep':{
      /* L34 — 389 The Bronze Head: colocacion no-op. P1-165: su clausula ("no se
       * descarta al fallar el takeover de una carta de la propia mano") YA es el
       * comportamiento por defecto de este motor (applyAttackResult handTarget no
       * descarta: la carta permanece en la mano). */
      break;
    }
    case 'clipper_chip':{
      if(pl.resources.some(function(rCC){var cCC=rCC.cardId!=null?card(rCC.cardId):null;return cCC&&cCC.effect&&cCC.effect.kind==='clipper_chip';}))
        throw new Error(c.name+': "No player may have more than one Clipper Chip in play at a time"');
      /* L35 — 379 Clipper Chip: colocacion no-op. Los hooks viven en curPower
         (+2 a tus Government) y beginTurn (descarte si no queda ninguno). La
         inmunidad a Phone Phreaks es vacua: Phone Phreaks no existe en este
         motor (cero referencias) — declarado en el audit ##80. */
      log(c.name+': tus Government groups ganan +2 de Poder');
      break;
    }
    case 'midas_mill':{
      /* L35 — 385 Midas Mill, modo A (sin link): "+2 de Power y Global Power de
         tu Illuminati". Un solo powerMods en el nodo Illuminati alcanza porque
         goalPower()==curPower() en este motor. Modo B (link a Coastal): el
         "Global Power = regular Power" ya es la semantica estructural del motor
         (P1-011), asi que el link solo se VALIDA. */
      if(linkedToUid){
        var ndMM=findNode(linkedToUid);
        if(!ndMM)throw new Error(c.name+': el grupo anfitrion no existe');
        var ccMM=card(ndMM.cardId);
        if(!ccMM||!hasAttr(ccMM,'coastal',ndMM))throw new Error(c.name+': el anfitrion debe ser Coastal');
        log(c.name+': enlazado a '+ccMM.name+' (su Poder Global ya es igual a su Poder regular en este motor)');
      }else{
        var iuMM=null;
        walk(pl.structure,function(nMM){if(!iuMM&&nMM.cardId===pl.illumId)iuMM=nMM;});
        if(!iuMM)throw new Error(c.name+': no encuentro tu nodo Illuminati');
        iuMM.powerMods=iuMM.powerMods||[];
        iuMM.powerMods.push({name:'Midas Mill',v:2});
        log(c.name+': tu Illuminati gana +2 de Poder y Poder Global');
      }
      break;
    }
    case 'kells_boost':{
      /* L35 — 244 Book of Kells, modo A (sin link): "+1 regular y Global del
         Illuminati dueno". Modo B: enlazado a un grupo Magic TUYO — ficha extra
         cada beginTurn y prohibicion de Intentos de Destruir (declareAttack). */
      if(linkedToUid){
        var ndBK=findNode(linkedToUid);
        if(!ndBK||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a un grupo tuyo');
        var ccBK=card(ndBK.cardId);
        if(!ccBK||!hasAttr(ccBK,'magic',ndBK))throw new Error(c.name+': el anfitrion debe ser Magic');
        log(c.name+': enlazado a '+ccBK.name+' (actuara dos veces por turno)');
      }else{
        var iuBK=null;
        walk(pl.structure,function(nBK){if(!iuBK&&nBK.cardId===pl.illumId)iuBK=nBK;});
        if(!iuBK)throw new Error(c.name+': no encuentro tu nodo Illuminati');
        iuBK.powerMods=iuBK.powerMods||[];
        iuBK.powerMods.push({name:'Book of Kells',v:1});
        log(c.name+': tu Illuminati gana +1 de Poder y Poder Global');
      }
      break;
    }
    case 'saucer_def':{
      /* L35 — 402 Flying Saucer. Linkeado: +10 defensivo dinamico (hook en
         destroyDefenseBonus) y viaja con la Personality capturada/dañada. Sin
         link: habilita E.saucerTakeover (takeover extra de un Resource pagando
         el Plot de arriba del mazo). */
      if(linkedToUid){
        var ndFS=findNode(linkedToUid);
        if(!ndFS||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazalo a una Personality tuya');
        var ccFS=card(ndFS.cardId);
        if(!ccFS||ccFS.subtype!=='personality')throw new Error(c.name+': el anfitrion debe ser una Personality');
        log(c.name+': enlazado a '+ccFS.name+' (+10 vs destruir/asesinar)');
      }else{
        log(c.name+': sin link — habilita un takeover extra de Resource por turno (paga el Plot de arriba del mazo)');
      }
      break;
    }
    case 'bigfoot_cancel': case 'hallu_cancel': case 'ness_cancel': case 'froggod_interfere': {
      /* L36 — 381 Bigfoot / 399 Hallucinations / 394 Loch Ness / 402 Frog God:
       * colocacion no-op. La ficha de accion llega sola en beginTurn (el texto
       * menciona "action"); el uso va por E.useBigfoot / E.useHallucinations /
       * E.useLochNess / E.useFrogGod. */
      break;
    }
    default: throw new Error('El Resource "' + c.name + '" tiene una mecanica (' + resFx + ') que E.playResource todavia no ejecuta');
    /* L37 — recursos reactivos (P1-168): colocacion con validacion de enlace. */
    case 'ark_note': {
      if (!linkedToUid || linkedToUid === pl.illumId || findOwnerPid(linkedToUid) !== pid) throw new Error(c.name + ': escribe el nombre de UNO de tus grupos y ponla bajo el (enlazala a un grupo tuyo)');
      log(c.name + ': la nota cubre a ' + card(findNode(linkedToUid).cardId).name);
      break;
    }
    case 'grail_note': {
      if (!linkedToUid || linkedToUid === pl.illumId || findOwnerPid(linkedToUid) !== pid) throw new Error(c.name + ': enlazala a un Place tuyo');
      var gnd37 = findNode(linkedToUid), gcc37 = gnd37 ? card(gnd37.cardId) : null;
      if (!gcc37 || gcc37.subtype !== 'place') throw new Error(c.name + ': el sitio debe ser un Place tuyo');
      log(c.name + ': el sitio secreto es ' + gcc37.name);
      break;
    }
    case 'serum_link': {
      if (linkedToUid && linkedToUid !== pl.illumId) {
        if (findOwnerPid(linkedToUid) !== pid) throw new Error(c.name + ': enlazala a una Personality tuya');
        var snd37 = findNode(linkedToUid), scc37 = snd37 ? card(snd37.cardId) : null;
        if (!scc37 || scc37.subtype !== 'personality') throw new Error(c.name + ': el anfitrion debe ser una Personality');
        snd37.serumImmortal = true;
        log(c.name + ': ' + scc37.name + ' ya no puede morir (+5 vs destruir)');
      } else log(c.name + ': guardada sin enlazar (podras usarla sobre una Personality recien jugada)');
      break;
    }
    case 'soulburner_hook': {
      log(c.name + ': se activa cuando un rival capture o destruya uno de tus grupos');
      break;
    }
    case 'brain_draw': {
      log(c.name + ': al destruir un grupo robaras 1 Plot extra; no podras controlar grupos Peaceful');
      break;
    }
    case 'eliza_link': {
      /* L39 — 376 Eliza: enlace a grupo Computer o The Network; ficha extra por
         turno (hook en beginTurn) y crash si la accion extra saca 11/12
         (hook en settle, tras la tirada). */
      if(!linkedToUid||findOwnerPid(linkedToUid)!==pid)throw new Error(c.name+': enlazala a un grupo tuyo');
      var ndE39=findNode(linkedToUid),tcE39=ndE39?card(ndE39.cardId):null;
      if(!tcE39||!(hasAttr(tcE39,'computer',ndE39)||/network/i.test(tcE39.name||'')))throw new Error(c.name+': el anfitrion debe ser un grupo Computer o The Network');
      if(pl.resources.some(function(rE39b){var cE39b=rE39b.cardId!=null?card(rE39b.cardId):null;return cE39b&&cE39b.effect&&cE39b.effect.kind==='eliza_link'&&rE39b.linkedTo===linkedToUid;}))
        throw new Error(c.name+': "No group may have more than one Eliza" — '+tcE39.name+' ya tiene una Eliza');
      log(c.name+': '+tcE39.name+' actuara una vez extra por turno');
      break;
    }
  }
  pl.illumTokens--;pl.usedResourceThisTurn=true;
  removeFromHand(pl,handIdx);
  var link=linkedToUid||pl.illumId;
  var entry={uid:'r'+(S.uidCounter++),cardId:handIdx,linkedTo:link,tokens:0};
  if(resFx==='draw_hook')entry.drawHook={deck:c.effect.hook.deck,pick:c.effect.hook.pick||1,
                                          rest:c.effect.hook.rest||null,alt:c.effect.hook.alt||null};
  /* L12 - registro de la capacidad del Resource en la MISMA entrada recien empujada.
   * 413: stash es la lista de Resources escondidos bajo ella. 378: action es el gancho de
   * su ACCION (Can be used to destroy any Resource belonging to a rival), que consumira
   * E.useResDestroy con el mismo uid. Se declara DESPUES del push para poder dejar la
   * referencia en la MISMA entrada: es la leccion del propio draw_hook. */
  if (resFx==='resource_effect' && c.effect.mode==='warehouse'){
    entry.stash=[];
    log(c.name+' queda enlazada: puedes esconderle Resources nuevos bajo ella y exponerlos cuando quieras');
  }
  if (resFx==='resource_effect' && c.effect.mode==='suicide_squad'){
    entry.action={kind:'resource_effect',mode:'suicide_squad'};
    log(c.name+' queda enlazada: tiene una ACCION para destruir un Resource de un rival (tira 1d6)');
  }
  pl.resources.push(entry);
  /* L36 — recursos con accion propia: el boton ▶ de la UI consulta entry.action
   * (mismo contrato que suicide_squad/disaster_defence/res_attack_bonus). */
  if (resFx==='bigfoot_cancel'||resFx==='hallu_cancel'||resFx==='ness_cancel'||resFx==='froggod_interfere'){
    entry.action={kind:resFx};
    log(c.name+' esta listo para actuar (gasta su ficha de accion)');
  }
  /* L13 - 245 Earthquake Projector. Misma leccion del draw_hook y de L12: la
   * capacidad se registra DESPUES del push para poder dejar la referencia en la MISMA
   * entrada. Colocarla no ejecuta nada; su ACCION (+2 al Poder de cualquier ataque a
   * destruir o Disaster, una vez por turno) la consume E.useDisasterBoost. */
  if (resFx==='disaster_defence' && c.effect.mode==='boost_attack'){
    entry.action={kind:'disaster_defence',mode:'boost_attack'};
    log(c.name+' queda enlazada: usa su ACCION (una vez por turno) para +'+(c.effect.boostValue||0)+' al Poder de cualquier ataque a destruir o Disaster');
  }
  /* L23 - registro de la capacidad, DESPUES del push (misma leccion que L13 y que
   * el draw_hook de L12/L13: hay que poder dejar la referencia en la MISMA
   * entrada). Colocarlo no ejecuta nada; su ACCION la consume E.useAttackBonus. */
  if (resFx==='res_attack_bonus'){
    entry.action={kind:'res_attack_bonus',mode:c.effect.mode};
    log(c.name+' queda enlazada: usa su ACCION para dar un bonus al Poder de un ataque ya declarado');
  }
  log(pl.name+' juega el recurso '+c.name);
  if(resFx==='draw_hook')log(c.name+' queda enlazado: cambiara los proximos robos de '+pl.name);
  return publicState();
};
E.extraGroupDraw=function(pid){
  requireOwnMain(pid);
  var pl=S.players[pid];
  if(pl.usedExtraDrawThisTurn)throw new Error('Robo extra de grupo ya usado este turno');
  if(pl.illumTokens<1)throw new Error('Sin acciones Illuminati');
  var drawn=E.drawGroup(pid);
  pl.illumTokens--;
  pl.usedExtraDrawThisTurn=true;
  return drawn;
};
function removeFromHand(pl,idx){
  var i=pl.hand.indexOf(idx);
  if(i>=0)pl.hand.splice(i,1);
}
/* L3b — UN SOLO predicado "este grupo no puede tener fichas de accion".
   418 World Hunger: "All Green groups lose their Action tokens and cannot get
   new ones". El predicado NO es una lista nueva: es la MISMA condicion que ya
   usaban `firstUsableAid` y TOKEN-GIFT, mas `noTokens`, que es lo unico que
   anade esta carta. Se centraliza aqui porque sus consumidores son cuatro y
   porque el cuarto (el reparto automatico de fichas de E.beginTurn) es facil de
   olvidar: si se olvidara, un grupo verde apagado recuperaria su ficha al
   comienzo del turno siguiente y la carta no duraria NADA. */
function noTokensFlag(n){
  return !!(n&&n.noTokens)||!!(n&&n.devastated)||!!(n&&n.paralyzed)||!!(n&&n.zapped)||!!(n&&n.actionStripped);
}
function spendGroupToken(pid,uid){
  var nd=findNode(uid);
  if(!nd)throw new Error('Grupo inexistente: '+uid);
  if(findOwnerPid(uid)!==pid)throw new Error('El grupo no te pertenece');
  if(noTokensFlag(nd))throw new Error(card(nd.cardId).name+' no puede gastar su Action token ahora mismo');
  if(!nd.tokens||nd.tokens<1)throw new Error('Sin Action token en '+card(nd.cardId).name);
  nd.tokens--;
  /* L3b — 234: "tripled for its NEXT ACTION". Gastar la ficha ES la accion, asi
     que aqui se consume el triple. Si no se hiciera, el x4/x3 de una carta de
     este tipo seria permanente, que es justo lo contrario de lo que dice. */
  if(nd.tripled)nd.tripled=null;
  /* L5c — 189 Albino Alligators, modo ACCION: "If used with an action, it must
     be played when that action is first declared, and counts only for that
     action". Gastar la ficha ES la accion, asi que aqui se consume, igual que
     el triple de 234. El modo DEFENSA no se toca: caduca por turno. */
  if(nd.timedBoost&&nd.timedBoost.mode==='action')nd.timedBoost=null;
  /* L33 — 377 Sucked Dry: "for one action only". Gastar la ficha ES la accion:
     la destruccion diferida se dispara (settle/endTurn la ejecutan). */
  if(nd.burstMul){nd.burstMul=null;nd.destroyAfterAction=true;}
}

/* P1-022 — REGLA OFICIAL, inwo_rules_extracted.txt:405 (columna derecha):
   "Illuminati Groups can attack, but cannot be attacked! The only way to
   destroy Illuminati is to take away all the Groups they control."
   Y el Glosario (:1079-1081): "Illuminati Groups never have alignments or
   attributes. They can never be destroyed, except by losing all their puppets."

   De la segunda cita se deduce que el Illuminati NO puede ayudar ni oponerse
   nunca: no tiene alineaciones (que ayudan/oponen) ni Global Power (P2-R5), asi
   que las comprobaciones de addSupport lo rechazan sin codigo extra para el. Por
   eso la primera frase es la declaracion COMPLETA de su participacion en
   combate: solo puede ser el atacante.

   Y para ATACAR no hace falta ningun helper: el Illuminati es un grupo mas y
   gasta su propia ficha de grupo con spendGroupToken(), igual que cualquier
   titere. Se intento primero un helper que gastara `pl.illumTokens` (el contador
   de accion Illuminati que usan exchangeForPlot / playResource / moveGroup /
   angst / dictatorship)    y se retiro al MEDIR: beginTurn() ya pone `tokens:1`
   en la raiz porque su walk() incluye la raiz, asi que el Illuminati tiene ficha
   propia y el helper habia hecho gastar DOS pools distintos (illumTokens 2->1
   y tokens intacto) por un solo ataque. Un ataque se paga con una sola ficha. */

/* ================= ATTACKS ================= */
/* Rulebook 79-84: "you may not do anything to a rival who has not yet completed
   his first turn! You may not interfere with their attacks or target them with
   any card (however, you may play cards that affect all players, such as New
   World Order cards)." Excepcion: si el te ataca en su primer turno, puedes
   responder. La vieja twoPlayerGuard bloqueaba a AMBOS hasta que ambos
   completaran su primer turno (de mas) y no cubria Plots ni Instant Attacks. */
function isProtectedFirstTurn(targetPid, byPid){
  if(targetPid==null||targetPid<0||targetPid===byPid)return false;
  var tp=S.players[targetPid];
  return !!tp && ((tp.turnsCompleted|0) < 1);
}
E.declareAttack=function(pid,type,target){
  requireOwnMain(pid);
  if(S.attack)throw new Error('Ya hay un ataque en curso');
  if(type!=='control'&&type!=='destroy')throw new Error('Tipo de ataque inválido');
  if(!target||typeof target!=='object')throw new Error('Objetivo de ataque inválido');
  var pl=S.players[pid];
  var attackerUid=target.attackerUid;
  var att=findNode(attackerUid);
  if(!att)throw new Error('Atacante inexistente');
  if(findOwnerPid(attackerUid)!==pid)throw new Error('El atacante no te pertenece');
  if(att.paralyzed||att.zapped||att.devastated)throw new Error('Atacante no puede actuar');
  var attCard=card(att.cardId);
  if(!attCard)throw new Error('Atacante sin carta válida');
  /* L35 — 244 Book of Kells: "allows that group to act twice per turn, as long
     as neither action is an Attempt to Destroy". */
  var rK35=resEntryOf(pid,'kells_boost');
  if(rK35&&rK35.linkedTo===attackerUid&&type==='destroy')throw new Error('Book of Kells: el grupo Magic enlazado no puede realizar Intentos de Destruir');
  /* L37 — 385 Hitler's Brain: "You may not take control of any Peaceful group
     while you have it". */
  if(type==='control'&&target.uid&&resEntryOf(pid,'brain_draw')){
    var tH37=findNode(target.uid),tcH37=tH37?card(tH37.cardId):null;
    if(tcH37&&hasAttr(tcH37,'peaceful',tH37))throw new Error("Hitler's Brain: no puedes tomar el control de grupos Peaceful");
  }

  var A={id:'a'+(S.uidCounter++),pid:pid,type:type,
    attackerUid:attackerUid,aids:[],opposes:[],privilege:false,privilegeLocked:false,
    boosts:[],defBoosts:[],selfDefended:false,selfDefTokens:0,resolved:false};
  var tn='';

  if(isNeutralUid(target.uid)){
    var na=S.neutralArea.filter(function(n){return n.uid===target.uid;})[0];
    if(!na)throw new Error('Objetivo neutral inexistente: '+target.uid);
    var neutralCard=card(na.cardId);
    if(!neutralCard)throw new Error('La carta neutral no tiene datos válidos');
    A.neutralTarget=target.uid;
    tn=neutralCard.name;
  }else{
    var tgt=findNode(target.uid);
    var handOwner=-1;
    if(tgt){
      var tCard=card(tgt.cardId);
      if(!tCard)throw new Error('El grupo objetivo no tiene datos válidos');
      if(tCard.type==='illuminati')throw new Error('Los Illuminati no pueden ser atacados');
      var owner=findOwnerPid(target.uid);
      if(owner<0)throw new Error('El objetivo no tiene propietario');
      if(isProtectedFirstTurn(owner,pid))
        throw new Error('No puedes atacar a un rival que aun no ha completado su primer turno');
      if(type==='control'&&owner===pid)throw new Error('No puedes tomar control de tu propio grupo');
      /* L64 - estructura protegida (Reformed Church of Satan): los ataques que
         casen vsAtk (atacante) contra OTROS grupos de la estructura del objetivo
         se rechazan; contra la propia carta solo se puede destruir. */
      (function(){
        if(owner===pid)return;
        var guard64=null;
        walk(S.players[owner].structure,function(g64){
          if(guard64||g64.cardId==null)return;
          var gc64=card(g64.cardId);
          if(gc64&&bonusPart(gc64.effect,'structureGuard'))guard64=g64;
        });
        if(!guard64)return;
        var sg64=bonusPart(card(guard64.cardId).effect,'structureGuard');
        var atc64=attCard;
        var isSide64=!sg64.vsAtk||(atc64&&vsMatchQ(sg64.vsAtk,att,atc64));
        if(!isSide64)return;
        var gName64=card(guard64.cardId).name;
        if(target.uid===guard64.uid){
          if(type==='control')throw new Error(gName64+' solo puede ser atacada para DESTRUIR, no para controlar');
        }else{
          throw new Error(gName64+': los '+(sg64.vsAtk&&sg64.vsAtk.align?sg64.vsAtk.align+'s':'atacantes de ese tipo')+' no pueden atacar el resto de tu estructura');
        }
      })();

      /* L50 - Intellectuals: el master no puede ser CAPTURADO (solo Disaster/Assassination). */
      (function(){
        var mp50=false;
        (tgt.children||[]).forEach(function(k50){if(mp50||k50.cardId==null)return;var kc50=card(k50.cardId);if(kc50&&bonusPart(kc50.effect,'mp'))mp50=true;});
        if(mp50&&type==='control')throw new Error('Ese grupo controla a los Intellectuals: no puede ser capturado (solo Disaster o Assassination)');
      })();
      if(owner!==pid&&pl.immuneFrom[owner]&&(pl.immuneFrom[owner].indexOf?pl.immuneFrom[owner].indexOf(target.uid):-1)>=0)
        throw new Error('Tu ataque anterior contra '+S.players[owner].name+' falló: inmune el resto del turno');
      A.targetPid=owner;A.targetUid=target.uid;tn=tCard.name;
      /* P1-009: la Discordian Society es INMUNE a los ataques de grupos Government
         y Straight. Antes sólo se anotaba una nota en el desglose (la inmunidad no
         se ejecutaba). Ahora es una acción ilegal. */
      /* L45: inmunidad a ataques por el perfil del atacante (Goldfish Fanciers,
         Empty Vee...). En Instant Attacks no hay nodo atacante identificado:
         limitacion declarada (solo ataques normales). */
      if(attackImmuneBlocked(tgt,tCard,att,attCard,type))
        throw new Error('La estructura rival es inmune a ataques de este tipo (por su texto impreso)');
      /* L51 - Deprogrammers: su texto exime el bloqueo Discordian. */
      var igD51=(attCard&&attCard.effect&&attCard.effect.ignoreDiscordian===true);
      if(!igD51&&discordianBlocks(owner,att,attCard))
        throw new Error('La estructura Discordian es inmune a atacantes Straight/Government');
    }else{
      /* OBD: se ataca para CONTROLAR un grupo de la PROPIA mano. El fallo lo manda
         al area neutral (uncontrolled area); el exito lo captura a tu estructura.
         Antes este bloque buscaba la carta en una mano RIVAL (invento del motor). */
      if(type!=='control')throw new Error('Solo control se lanza contra cartas de la mano');
      if(typeof target.handIdx!=='number'||target.handIdx<0||!C.cards[target.handIdx])
        throw new Error('Carta de mano no encontrada');
      if(S.players[pid].hand.indexOf(target.handIdx)<0)
        throw new Error('Carta de mano no encontrada (solo puedes atacar grupos de TU propia mano)');
      A.handTarget={idx:target.handIdx,owner:pid};
      tn=C.cards[target.handIdx].name;
    }
  }
  if(type==='control'&&!A.handTarget&&openArrows(pid).length<1)
    throw new Error('Necesitas al menos una flecha libre para atacar a controlar');

  /* L32 — Russia: "Russia has +4 for direct control of any Communist group,
     and a +2 for any attempt to control or destroy a Communist group.
     However, any Communist group gets a +4 for direct control of Russia!"
     Communist es ATRIBUTO (hasAttr), no alineacion (P1-018). Los bonos viven
     en A.boosts y computeStrength los suma; el +2 del dueno se aplica a sus
     ataques (el atacante pertenece a quien controla la Russia), no a los de
     aiding de terceros (laguna declarada en plan.md SS82). */
  var rusHas32=false;
  walk(pl.structure,function(nR32){
    if(rusHas32||nR32.cardId==null)return;
    var cR32=card(nR32.cardId);
    if(cR32&&cR32.effect&&cR32.effect.kind==='communist_bonuses')rusHas32=true;
  });
  var rusT32=null,tcr32=null;
  if(A.targetUid){
    rusT32=findNode(A.targetUid);
    tcr32=rusT32?card(rusT32.cardId):null;
  }
  var rusTgtCom32=(tcr32&&hasAttr(tcr32,'communist',rusT32))||false;
  var rusAttCom32=hasAttr(attCard,'communist',att);
  /* P1-165: el +4 directo es del ATACANTE Rusia (kind communist_bonuses) contra
   * un grupo Communist (la version anterior exigia que el OBJETIVO fuera Rusia:
   * invertido, y dejaba el +4 directo sin aplicarse nunca). */
  if(A.type==='control'&&attCard&&attCard.effect&&attCard.effect.kind==='communist_bonuses'&&rusTgtCom32){
    A.boosts.push({name:'Russia',v:4});
    log('Russia: +4 por el control directo de un grupo Communist');
  }
  if((A.type==='control'||A.type==='destroy')&&rusHas32&&rusTgtCom32){
    A.boosts.push({name:'Russia',v:2});
    log('Russia: +2 al intento contra un grupo Communist');
  }
  if(A.type==='control'&&rusT32&&tcr32&&tcr32.effect&&tcr32.effect.kind==='communist_bonuses'&&rusAttCom32){
    /* objetivo ES Russia y el atacante es Communist: "any Communist group
       gets a +4 for direct control of Russia" */
    A.boosts.push({name:'Russia',v:4});
    log('Russia: +4 para el grupo Communist que la controla directamente');
  }
  /* L34 — pasivas de la familia ataque: Clone Arrangers (+4 control Personality),
   * Rogue Boomer (+5 control Nation si el dueno tiene el Resource) y
   * Sweepstakes Prize (+4 permanente de la Personality linkeada). */
  var attA34=findNode(A.attackerUid);
  var acA34=attA34?card(attA34.cardId):null;
  var tnA34=findNode(A.targetUid);
  var tcA34=tnA34?card(tnA34.cardId):null;
  var ownA34=S.players[pid];
  if(A.type==='control'&&tnA34&&tcA34&&tcA34.subtype==='personality'&&acA34&&acA34.effect&&acA34.effect.kind==='clone_revive'){
    A.boosts.push({name:'Clone Arrangers',v:4});
    log('Clone Arrangers: +4 al control de la Personality (reemplazo con clon)');
  }
  if(A.type==='control'&&tnA34&&tcA34&&hasAttr(tcA34,'nation',tnA34)&&ownA34.resources&&ownA34.resources.some(function(rb34){var cb34=card(rb34.cardId);return cb34&&cb34.effect&&cb34.effect.kind==='rogue_boost';})){
    A.boosts.push({name:'Rogue Boomer',v:5});
    log('Rogue Boomer: +5 al control de una Nation (intimidacion)');
  }
  if(A.type==='control'&&attA34&&ownA34.linkedPlots&&ownA34.linkedPlots.some(function(lp34){var lc34=card(lp34.cardId);return lp34.linkedTo===A.attackerUid&&lc34&&lc34.effect&&lc34.effect.kind==='sweepstakes_link';})){
    A.boosts.push({name:'Sweepstakes Prize',v:4});
    log('Sweepstakes Prize: +4 permanente de la Personality rica');
  }
  /* Only spend the attacker token after every target validation has passed. */
  /* P1-022: la raiz Illuminati SI puede atacar (regla oficial
     inwo_rules_extracted.txt:405, "Illuminati Groups can attack, but cannot be
     attacked!") y lo hace como cualquier grupo: gasta SU ficha de grupo con
     spendGroupToken(). Se midio que antes ya funcionaba (declareAttack con
     attackerUid='p0-root' abria el ataque y la ficha de la raiz bajaba), asi que
     este lote NO anade ninguna capacidad: solo deja constancia de la regla y
     evita el error de modelar una capacidad que ya existia. Un ataque se paga
     con UNA ficha, nunca con dos pools a la vez. */
  spendGroupToken(pid,attackerUid);
  S.attack=A;
  log(pl.name+' declara ataque a '+type+' con '+attCard.name+' contra '+(tn||'?'));  /* L33 — 419 World War Three: "Any Nation making a direct Attack to Destroy
     against another Nation has tripled power." Global: basta con que ALGUIEN
     tenga la carta en juego (linkedPlots, linkedTo:null). reward/fallo: settle(). */
  (function(){
    var anW=findNode(target.attackerUid),tnW=findNode(target.uid);
    if(!anW||!tnW||A.type!=='destroy')return;
    var acW=card(anW.cardId),tcW=card(tnW.cardId);
    if(!acW||!tcW||!hasAttr(acW,'nation')||!hasAttr(tcW,'nation'))return;
    var hasWW=S.players.some(function(qw){return (qw.goalCardsExposed||[]).indexOf('worldwarthree')>=0;});
    if(!hasWW)return;
    A.boosts.push({name:'World War Three',v:2*curPower(anW)});
    log('World War Three: '+acW.name+' ataca con el triple de su Poder');
  })();

  return publicState();
};

/* P1-026 — el ataque PRIVILEGIADO. Este metodo no estaba cableado en ningun
 * sitio de produccion (0 llamadores) y su campo no lo leia nadie: el poder
 * "1 vez por turno" de los Bavarianos era decorativo. Ahora se usa y se
 * controla. Quien lo llama tiene que ser el atacante, porque el privilegio lo
 * concede el atacante sobre SU ataque. */
E.togglePrivilege=function(){
  if(!S.attack||S.attack.resolved)throw new Error('Sin ataque activo');
  var A=S.attack;
  /* El privilegio se concede al declarar el ataque, antes de que nadie pueda
     ayudar: si se admitiera despues, el que ya habia aportado su ficha se
     veria cobrado su participacion sin previo aviso. */
  if(A.aids.length||A.opposes.length)
    throw new Error('El ataque debe volverse privilegiado ANTES de que nadie participe');
  if(A.privilege){A.privilege=false;return publicState();}
  var per=illuEff(A.pid).privilegedPerTurn;
  if(!per)
    throw new Error('Tu facción Illuminati no concede ataques privilegiados');
  var pl=S.players[A.pid];
  if((pl.flags.privilegedUsed||0)>=per)
    throw new Error('Ya has usado tu ataque privilegiado este turno');
  pl.flags.privilegedUsed=(pl.flags.privilegedUsed||0)+1;
  A.privilege=true;
  log(S.players[A.pid].name+' declara el ataque PRIVILEGIADO: nadie más que atacante y defensor puede participar');
  return publicState();
};

/* L32 — Weather Satellite: "You may increase by 4, or decrease by 2, the
 * power of any other Attack to Destroy (including Disasters) against any
 * Place except Space ones. The Satellite gets two Action tokens, but may not
 * use them in the same attack." Accion activable sobre el ataque a destroy
 * ABIERTO de su dueno (patron togglePrivilege). La mitad de Hurricanes/Tidal
 * Wave/Tornado (+8/-4) queda declarada: las Disasters son instant attacks de
 * E.playPlot y no crean S.attack (plan.md SS82). */
E.weatherMod=function(pid,v){
  if(!S.attack||S.attack.resolved)throw new Error('Weather Satellite: no hay un ataque en curso');
  var A=S.attack;
  if(A.pid!==pid)throw new Error('Weather Satellite: solo modifica tus ataques');
  if(A.type!=='destroy')throw new Error('Weather Satellite: solo modifica ataques a Destroy');
  var pl=S.players[pid];
  var nd=findNode(A.targetUid);
  var tc=nd?card(nd.cardId):null;
  if(!tc||tc.subtype!=='place')throw new Error('Weather Satellite: solo modifica ataques contra un Place');
  if(hasAttr(tc,'space',nd))throw new Error('Weather Satellite: "against any Place except Space ones"');
  v=Number(v);
  /* LIMITACION DECLARADA: el texto Unlimited habla tambien de +10/-4 a Hurricane,
     Rain of Frogs o Tornado, pero esos son Instant Attacks (pendingAttack) y aqui
     solo se modifica S.attack (ataque declarado). Ver CARD_EDITION_DELTAS.md. */
  if(v!==4&&v!==-2)throw new Error('Weather Satellite: elige +4 o -2');
  var sat=null;
  for(var q=0;q<pl.resources.length;q++){
    var rc=card(pl.resources[q].cardId);
    if(rc&&rc.effect&&rc.effect.kind==='disaster_mod'){sat=pl.resources[q];break;}
  }
  if(!sat)throw new Error('Weather Satellite: no tienes el Satellite en juego');
  if((sat.tokens||0)<1)throw new Error('Weather Satellite: sin Action tokens');
  sat.tokens--;
  A.boosts.push({name:'Weather Satellite',v:v});
  log('Weather Satellite modifica el ataque ('+(v>0?'+':'')+v+') — gasta 1 ficha');
  return publicState();
};

/* P2-R5 — ¿`uid` es master o titere DIRECTO del objetivo `tNode`? Regla de
   oposicion (inwo_rules_extracted.txt:469-472): "A Group can oppose an Attack to
   Control ... if it has at least one alignment identical to the target, or if it
   is the target's master or puppet." Ejemplo oficial (:573-575): los Wargamers,
   titere de B.A.T.F., se oponen aunque no compartan alineacion ni tengan GP. */
function isMasterOrPuppetOf(uid,tNode){
  if(!tNode)return false;
  if((tNode.children||[]).some(function(c){return c.uid===uid;}))return true;
  var owner=findOwnerPid(tNode.uid);
  if(owner<0)return false;
  var parent=findNodeThatHas(S.players[owner].structure,tNode.uid);
  return !!(parent&&parent.uid===uid);
}

/* L46 — CONDUCTOR DE ACCIONES DE GRUPO. Un grupo con {kind:'group_action',
   act:...} gasta SU ficha y el motor ejecuta el efecto. La UI ofrece el boton
   (patron pendbar) y pasa opts por accion. Handlers:
     extra_plot_draw    — el dueno roba una Plot extra (Silicon Valley).
     discard_exposed    — fuerza a un rival a descartar una Plot expuesta
                          (Psychiatrists: excepto Goals; Templars: a eleccion
                          con pickChoice).
     discard_groups_top — el rival descarta la primera carta de su Groups deck
                          (Society for Creative Anarchism). */
/* L69 - FAMILIA RELIEF. Regla OFICIAL, inwo_rules_extracted.txt:690-694
   (WDH v1.2, "Devastation and Relief"): "Relief restores a Devastated Place to
   normal. The Place (and its puppets, and their puppets, etc.) will once again
   count toward victory and be able to get Action tokens. To give Relief, spend
   actions with a total Power three times the printed Power of the Devastated
   Place. These actions can be spent at any time by one or more players, as long
   as they are all spent at the same time."
   Dos cartas del lote imprimen "As its action ... bring Relief to one
   Devastated Place" (Red Cross y CDC): su accion cubre el coste entero, y por
   eso se pasa `opts.free`. Boy Sprouts NO lleva esa frase —gasta su accion
   dentro de la regla general y cuenta con Poder 12 a efectos de Relief—, asi
   que su llamada no pasa `free` y paga el 3x como cualquier grupo.
   LIMITACION DECLARADA (no es la regla, es el motor): la regla permite que
   VARIOS jugadores aporten acciones al MISMO Relief. Esta funcion acepta una
   lista de grupos (`uids`), pero todos tienen que ser del mismo `pid`: el
   estado no tiene manera de que dos jugadores gasten fichas "a la vez" sin una
   ventana de contribucion que no existe. El API si admite la lista, asi que el
   dia que esa ventana se monte no hay que tocar el cuerpo de reglas.
   Relief NO gasta la ficha del grupo que lo pide: la gasta quien llama (ver el
   `if(!freeLook&&...)` de useGroupAction), igual que todas las acciones de
   grupo. La razon es que aqui el token se gasta POR REGLA ("spend actions"), no
   por carta. */
E.giveRelief=function(pid,uids,targetUid,opts){
  opts=opts||{};
  if(!Array.isArray(uids))throw new Error('giveRelief: uids tiene que ser una lista');
  if(S.phase!=='main')throw new Error('Solo en fase principal');
  var tn=findNode(targetUid);
  var tc=tn?card(tn.cardId):null;
  if(!tn||!tc)throw new Error('Ese Place no esta en juego');
  if(tc.subtype!=='place')throw new Error('Solo se puede dar Relief a un Place ('+tc.name+' no lo es)');
  if(!tn.devastated)throw new Error(cap(tc.name)+' no esta Devastado: el Relief no tiene nada que restaurar');
  var costL69=3*(Number(tc.power)||0);
  var spentL69=[],powerL69=0,namesL69=[],drawersL69=0;
  for(var iL69=0;iL69<uids.length;iL69++){
    var nL69=findNode(uids[iL69]);
    if(!nL69||nL69.cardId==null)throw new Error('El grupo que gasta la accion no esta en juego');
    if(findOwnerPid(uids[iL69])!==pid)throw new Error('Solo puedes gastar acciones de TUS grupos');
    var cnL69=card(nL69.cardId);
    if(nL69.devastated||nL69.paralyzed||nL69.zapped)throw new Error(cnL69.name+' no puede gastar su accion');
    if(nL69.tokens==null||nL69.tokens<1)throw new Error(cnL69.name+' no tiene Action token');
    /* Boy Sprouts: "For purposes of bringing Relief, they have a Power of 12". */
    var rpL69=bonusPart(cnL69.effect,'reliefPower');
    var pL69=rpL69?(Number(rpL69.value)||0):curPower(nL69);
    powerL69+=pL69;
    namesL69.push(cnL69.name+(rpL69?' ('+pL69+' para Relief)':' ('+pL69+')'));
    if(bonusPart(cnL69.effect,'reliefDraw'))drawersL69++;
    spentL69.push(nL69);
  }
  if(!spentL69.length)throw new Error('Indica al menos un grupo que gaste su accion para el Relief');
  if(!opts.free&&powerL69<costL69)
    throw new Error('El Relief de '+tc.name+' exige '+costL69+' de Poder en acciones (3x su Poder impreso de '+tc.power+'); estos grupos solo suman '+powerL69);
  spentL69.forEach(function(n69){n69.tokens--;});
  /* Misma pasada que reliefPending en expireTurnFlags (P1-011): el subarbol
     ENTERO, porque devastar marca el subarbol entero, y la ficha vuelve a 1. */
  walk(tn,function(x69){x69.devastated=false;if(x69.tokens!=null&&x69.tokens<1)x69.tokens=1;});
  S.lastRelief={areaUid:tn.uid,turn:S.turn};
  log('Relief a '+tc.name+' con '+namesL69.join(', ')+' — '+powerL69+' de Poder'+(opts.free?' (la accion de la carta cubre el coste)':''));
  /* Boy Sprouts: "Whenever the Boy Sprouts help to bring Relief to any
     Devastated location, you may draw a Plot card." Una por grupo participante
     que lleve reliefDraw. DESVIACION DECLARADA: "you may" es una decision del
     jugador y el motor headless no pregunta; se roba siempre. */
  for(var dL69=0;dL69<drawersL69;dL69++){
    if(plotDrawBlocked(pid)){log('Sin robo de Plot: el Relief no puede robar este turno');break;}
    var ixL69=drawFrom(S.plotDeck,S.plotDiscard,'plots');
    if(ixL69==null){log('No quedan Plot cards que robar por el Relief');break;}
    S.players[pid].hand.push(ixL69);
    log('Boy Sprouts: robas una Plot por ayudar a traer Relief a '+tc.name);
  }
  return {relieved:tn.uid,power:powerL69,drawn:drawersL69};
};

E.useGroupAction=function(pid,uid,opts){
  opts=opts||{};
  if(S.phase!=='main')throw new Error('Solo en fase principal');
  var nd=findNode(uid);
  if(!nd)throw new Error('Grupo inexistente');
  if(findOwnerPid(uid)!==pid)throw new Error('El grupo no te pertenece');
  if(nd.paralyzed||nd.zapped||nd.devastated)throw new Error('El grupo no puede actuar');
  var c=card(nd.cardId);
  var e=bonusPart(c&&c.effect,'ga')||c&&c.effect;
  if(!e||(c.effect.kind!=='group_action'&&!(c.effect.kind==='combo_bonus'&&c.effect.ga)))throw new Error(c.name+': no tiene accion de grupo jugable');
  if(nd.tokens==null||nd.tokens<1)throw new Error(c.name+': sin Action token');
  if(S.attack&&!S.attack.resolved)throw new Error(c.name+': no durante un ataque');
  var act=String(e.act||'');
  var freeLook=(act==='look_hand'&&!opts.expose);
  var out;
  if(act==='extra_plot_draw'){
    if(S.pendingDraw)throw new Error('Primero resuelve la eleccion de robo pendiente');
    if(plotDrawBlocked(pid))throw new Error('Unlucky 13: no puedes robar Plot cards este turno');
    var ix=drawFrom(S.plotDeck,S.plotDiscard,'plots');
    if(ix==null)throw new Error('No quedan Plot cards');
    S.players[pid].hand.push(ix);
    log(c.name+': '+S.players[pid].name+' roba una Plot extra');
    out={idx:ix};
  }else if(act==='look_hand'){
    var what=String(e.what||'group');
    var cnt=Number(e.count)||2;
    var rpid3=opts.rivalPid!=null?opts.rivalPid:(pid===0?1:0);
    var rv3=S.players[rpid3];
    if(!rv3)throw new Error(c.name+': ese rival no existe');
    var pool=rv3.hand.filter(function(ix2){
      var cc=card(ix2);
      if(!cc)return false;
      return what==='plot'?cc.type==='plot':cc.type==='group';
    });
    if(pool.length<cnt)throw new Error(c.name+': la mano de '+rv3.name+' no tiene '+cnt+' cartas de ese tipo');
    var picks=[];
    var pool2=pool.slice();
    for(var iL=0;iL<cnt&&pool2.length;iL++)picks.push(pool2.splice(Math.floor(_rnd()*pool2.length),1)[0]);
    var names=picks.map(function(ix5){return card(ix5).name;}).join(', ');
    if(opts.expose){
      picks.forEach(function(ix5){if(rv3.exposedPlots.indexOf(ix5)<0)rv3.exposedPlots.push(ix5);});
      log(c.name+': las cartas de la mano de '+rv3.name+' quedan EXPUESTAS: '+names);
    }else{
      log(c.name+': miras '+cnt+' cartas de la mano de '+rv3.name+': '+names);
    }
    out={looked:picks};
  }else if(act==='places_roll_draw'){
    var nP=0;
    walk(S.players[pid].structure,function(x46){if(x46.cardId!=null){var cc46=card(x46.cardId);if(cc46&&cc46.subtype==='place')nP++;}});
    var rl=roll2d6();
    if(rl<=nP){
      var got=0;
      for(var iD=0;iD<rl;iD++){
        var ixD=drawFrom(S.plotDeck,S.plotDiscard,'plots');
        if(ixD==null)break;
        S.players[pid].hand.push(ixD);got++;
      }
      log(c.name+': tirada '+rl+' <= '+nP+' Places — robas '+got+' Plot'+(got===1?'':'s'));
    }else{
      log(c.name+': tirada '+rl+' > '+nP+' Places — sin botin');
    }
    out={roll:rl,places:nP};
  }else if(act==='strip_token'){
    /* L49 - S.M.O.F.: quita la ficha de accion de un grupo rival del atributo. */
    var attrS=String(e.attr||'');
    var rpidS=opts.rivalPid!=null?opts.rivalPid:(pid===0?1:0);
    var rvS=S.players[rpidS];
    if(!rvS)throw new Error(c.name+': ese rival no existe');
    var targetS=null;
    if(opts.targetUid){
      targetS=findNode(opts.targetUid);
      if(!targetS||findOwnerPid(targetS.uid)!==rpidS)throw new Error(c.name+': ese grupo no es del rival');
      if(!targetS.cardId||!hasAttr(card(targetS.cardId),attrS,targetS))throw new Error(c.name+': el objetivo no tiene el atributo '+attrS);
    }else{
      walk(rvS.structure,function(nS){if(targetS||nS.cardId==null)return;var cs2=card(nS.cardId);if(cs2&&hasAttr(cs2,attrS,nS)&&(nS.tokens||0)>=1)targetS=nS;});
    }
    if(!targetS)throw new Error(c.name+': el rival no tiene ningun grupo '+attrS+' con ficha');
    if((targetS.tokens||0)<1)throw new Error(c.name+': ese grupo no tiene Action token');
    targetS.tokens--;
    log(c.name+': le quita la ficha de accion a '+card(targetS.cardId).name+' de '+rvS.name);
    out={stripped:targetS.uid};
  }else if(act==='move_free'||act==='reorg'){
    /* L49 - mover gratis una vez por turno (Offshore Banks, Phone Phreaks) o
       reorganizar (Elders of Zion, que ademas paga una accion Illuminati). */
    var uidM=opts.uid;
    var newP=opts.newParentUid;
    if(uidM==null||newP==null)throw new Error(c.name+': indica grupo y nuevo padre (opts.uid, opts.newParentUid)');
    var ndM=findNode(uidM);
    if(!ndM)throw new Error(c.name+': el grupo no existe');
    if(!e.anyGroup&&findOwnerPid(uidM)!==pid)throw new Error(c.name+': solo puedes mover grupos de tu estructura');
    if(findNode(newP)==null&&newP!=='root')throw new Error(c.name+': el nuevo padre no existe');
    if(e.illumCost){if(S.players[pid].illumTokens<1)throw new Error(c.name+': requiere una accion de tu Illuminati');S.players[pid].illumTokens--;}
    E.moveGroup(pid,uidM,newP);
    log(c.name+': mueve '+card(ndM.cardId).name);
    out={moved:uidM};
  }else if(act==='reverse_align'){
    /* L63 - Gay Activists: invertir una alineacion hasta fin de turno. */
    var uidA63=opts.uid;
    var alA63=String(opts.align||'').toLowerCase();
    if(uidA63==null||!alA63)throw new Error(c.name+': indica grupo y alineacion (opts.uid, opts.align)');
    var ndA63=findNode(uidA63);
    if(!ndA63||ndA63.cardId==null)throw new Error(c.name+': ese grupo no esta en juego');
    var opp63=OPPOSITES[alA63];
    if(!opp63)throw new Error(c.name+': esa alineacion no existe');
    ndA63.alignsTmpTurn=S.turn;
    ndA63.alignsTmpAdded=[opp63];
    ndA63.alignsTmpRemoved=[alA63];
    log(c.name+': invierte '+alA63+' por '+opp63+' en '+card(ndA63.cardId).name+' hasta fin de turno');
    out={reversed:uidA63,from:alA63,to:opp63};
  }else if(act==='link_hidden_plot'){
    /* L64 - Fidel Castro: ligar una Plot de la mano al grupo (fuera de exposicion). */
    var plH64=S.players[pid];
    if(!plH64.hand.length)throw new Error(c.name+': no tienes Plots en la mano');
    var idxH64=opts.plot!=null?opts.plot:plH64.hand[plH64.hand.length-1];
    var posH64=plH64.hand.indexOf(idxH64);
    if(posH64<0)throw new Error(c.name+': esa Plot no esta en tu mano');
    plH64.hand.splice(posH64,1);
    nd.hiddenPlot=idxH64;
    log(c.name+': liga una Plot oculta ('+card(idxH64).name+')');
    out={hidden:idxH64};
  }else if(act==='hide_exposed'){
    /* L60 - Fast Food Chains: esconder hasta N Plots expuestas propias. */
    var n60=Number(e.count)||2;
    var pl60=S.players[pid];
    var hid60=0;
    for(var q60=pl60.exposedPlots.length-1;q60>=0&&hid60<n60;q60--){
      pl60.hand.push(pl60.exposedPlots[q60]);
      pl60.exposedPlots.splice(q60,1);
      hid60++;
    }
    if(!hid60)throw new Error(c.name+': no tienes Plots expuestas que esconder');
    log(c.name+': esconde '+hid60+' Plot(s) expuesta(s)');
    out={hidden:hid60};
  }else if(act==='give_token'){
    /* L60 - NASA: dar su ficha a otro grupo propio con `attr` y sin ficha. */
    var to60=opts.uid;
    if(to60==null)throw new Error(c.name+': indica el grupo destinatario (opts.uid)');
    var ndT60=findNode(to60);
    if(!ndT60||findOwnerPid(to60)!==pid)throw new Error(c.name+': el grupo destinatario debe ser tuyo');
    var tcT60=card(ndT60.cardId);
    if(e.attr&&!hasAttr(tcT60,e.attr,ndT60)&&nodeAligns(ndT60,tcT60).indexOf(String(e.attr).toLowerCase())<0)throw new Error(c.name+': solo a grupos '+e.attr);
    if((ndT60.tokens||0)>=1)throw new Error(c.name+': ese grupo ya tiene ficha');
    if((nd.tokens||0)<1)throw new Error(c.name+': este grupo no tiene ficha que dar');
    ndT60.tokens=1;
    log(c.name+': da su ficha de accion a '+tcT60.name);
    out={given:to60};
  }else if(act==='discard_exposed'){
    var rpid=opts.rivalPid!=null?opts.rivalPid:(pid===0?1:0);
    var rv=S.players[rpid];
    if(!rv)throw new Error(c.name+': ese rival no existe');
    var ex=(rv.exposedPlots||[]).filter(function(ix2){
      var cc=card(ix2);
      if(e.exceptGoal&&cc&&cc.subtype==='goal')return false;
      return true;
    });
    if(!ex.length)throw new Error(c.name+': '+rv.name+' no tiene ninguna Plot expuesta'+(e.exceptGoal?' (excepto Goals)':''));
    var pick=opts.exposedIdx;
    if(e.pickChoice&&pick!=null&&ex.indexOf(pick)<0)throw new Error(c.name+': esa Plot ya no esta expuesta');
    if(pick==null||ex.indexOf(pick)<0)pick=ex[0];
    removeFromHand(rv,pick);discardPlot(pick,rpid);
    log(c.name+': '+rv.name+' descarta su Plot expuesta '+card(pick).name);
    out={discarded:pick};
  }else if(act==='discard_groups_top'){
    var rpid2=opts.rivalPid!=null?opts.rivalPid:(pid===0?1:0);
    var rv2=S.players[rpid2];
    if(!rv2)throw new Error(c.name+': ese rival no existe');
    if(!S.groupDeck.length)throw new Error(c.name+': el Groups deck del rival esta vacio');
    var ix3=S.groupDeck.pop();
    S.groupDiscard.push(ix3);
    log(c.name+': '+rv2.name+' descarta la primera carta de su Groups deck ('+card(ix3).name+')');
    out={discarded:ix3};
  }else if(act==='cancel_media_action'||act==='cancel_personality_action'||act==='cancel_government_action'){
    /* L71 — Dan Quayle / Elvis / Dentists: "By using his action, he can cancel
       any action taken by ...". Se cancela una accion YA TOMADA devolviendo la
       ficha gastada (mismo criterio que l36CancelSpent). */
    if(opts.targetUid==null)throw new Error(c.name+': elige el grupo cuya accion cancelas (opts.targetUid)');
    var tgt71=findNode(opts.targetUid);
    if(!tgt71||tgt71.cardId==null)throw new Error(c.name+': ese grupo no esta en juego');
    var tc71=card(tgt71.cardId);
    if(act==='cancel_media_action'&&!hasAttr(tc71,'media',tgt71))throw new Error(c.name+': el objetivo debe ser un grupo Media');
    if(act==='cancel_personality_action'&&(!tc71||tc71.subtype!=='personality'))throw new Error(c.name+': el objetivo debe ser una Personality');
    if(act==='cancel_government_action'&&nodeAligns(tgt71,tc71).indexOf('government')<0)throw new Error(c.name+': el objetivo debe ser un grupo Government');
    l36CancelSpent(tgt71,c.name);
    out={cancelled:tgt71.uid};
  }else if(act==='bring_relief'){
    /* L69 - Red Cross ("As its action, the Red Cross can also bring Relief to
       one Devastated Place") y CDC ("As its action, the CDC can supply Relief to
       one Devastated location each turn"): `free` = la accion cubre el coste.
       Boy Sprouts usa la MISMA rama sin `free` y paga el 3x de la regla.
       El objetivo se ELIGE (opts.targetUid), nunca se autoelige (DoD 6). */
    if(opts.targetUid==null)throw new Error(c.name+': indica el Place Devastado que recibe el Relief (opts.targetUid)');
    var res69=E.giveRelief(pid,[uid],opts.targetUid,{free:!!e.free});
    out={relieved:res69.relieved,power:res69.power};
  }else{
    throw new Error(c.name+': accion de grupo desconocida ('+act+')');
  }
  /* L69: 'bring_relief' ya gasto la ficha dentro de E.giveRelief (la regla la
     gasta, no la carta). Contarla aqui seria gastarla dos veces. */
  if(!freeLook&&act!=='bring_relief')nd.tokens--;
  return out===undefined?publicState():out;
};
/* L46 — privilege_break: "can interfere in any privileged attack... making that
   attack no longer privileged" (Moonies, Religious Reich, Israel). El grupo
   participante habilita su entrada y DESHACE el privilegio para el resto. */
function privilegeBreakBy(uid){
  var nd=findNode(uid);
  if(!nd||nd.cardId==null)return false;
  var c=card(nd.cardId);
  var e=c&&c.effect;
  if(!e||e.breakPrivilege!==true)return false;
  var fi=bonusPart(e,'fi');
  if(fi&&fi.vs&&Object.keys(fi.vs).length){
    var an=findNode(S.attack?S.attack.attackerUid:null);
    var ac=an?card(an.cardId):null;
    if(!ac||!vsMatchQ(fi.vs,an,ac))return false;
  }
  return true;
}
/* aid/oppose entries: {uid,power} — eligibility checked here */
/* aid/oppose entries: {uid,power} — eligibility checked here */
E.addSupport=function(pid,entry){
  if(!S.attack||S.attack.resolved)throw new Error('Sin ataque activo');
  var A=S.attack;
  if(!entry||typeof entry!=='object')throw new Error('Apoyo inválido');
  /* Rulebook 636-637: "If the attacker is trying to control a Group from his own
     hand, nobody else can interfere with that attack." */
  if(A.handTarget&&pid!==A.pid)
    throw new Error('Si el atacante controla un grupo de su propia mano, nadie mas puede interferir en el ataque');
  /* P1-026 — `privilege` existia desde la primera version pero NO lo leia nadie:
   * se inicializaba en `E.declareAttack`, se pintaba en la UI ("PRIVILEGED") y
   * `E.togglePrivilege` no tenia ni un solo llamador en produccion. O sea, el
   * ataque privilegiado de los Illuminati Bavarianos ("1 vez por turno") era
   * puro adorno. Ahora SI se aplica, y este es el UNICO punto donde puede
   * aplicarse: `E.addSupport` es la unica puerta por la que un tercero se suma
   * a un ataque (ayudar u oponerse son la misma llamada).
   *
   * Regla oficial, inwo_rules_extracted.txt:1140-1148, glosario "Interference":
   * "Interference is participation in an attack by players other than the
   *  attacker and defender. If a player is unable to interfere in an attack
   *  (usually because it has been made Privileged), he cannot use any Plot,
   *  action, or special ability to affect that attack (though he may be able to
   *  affect the die roll after the attack is over)."
   * Es decir: el privilegio cierra la INTERFERENCIA (ayudar/oponerse), y el
   * mismo texto deja el rodadero abierto — por eso la ventana de P1-024 no se
   * mira para nada aqui. Solo quedan dentro atacante y defensor. */
  /* L36 — The Frog God (402): "You may interfere with a privileged attack, on
   * either side." Tras usar la accion del idolo (E.useFrogGod), los grupos del
   * dueno pueden intervenir en ESTE turno aunque el ataque sea privilegiado;
   * cada grupo que interfiere gasta su propia ficha (regla impresa). */
  if(A.privilege&&pid!==A.pid&&pid!==A.targetPid
     &&!(S.frogGodOpen&&S.frogGodOpen.pid===pid&&S.frogGodOpen.turn===S.turn)
     /* L38 — 414 Bimbo at Eleven: "Privileged except for Media groups: any Media
        group can interfere on either side." */
     &&!(A.privilegeMediaFree&&(function(){var sM38=findNode(entry.uid);var cM38=sM38?card(sM38.cardId):null;return !!(cM38&&hasAttr(cM38,'media',sM38));})())
     &&!privilegeBreakBy(entry.uid))
    throw new Error('El ataque es PRIVILEGIADO: solo el atacante y el defensor pueden participar');
  if(entry.selfDefend){
    if(pid!==A.targetPid||!A.targetUid)throw new Error('Solo un defensor de un grupo en juego puede autoprotegerse');
    var nd=findNode(A.targetUid);
    if(!nd)throw new Error('El grupo defensor ya no está en juego');
    /* P2-R6: regla oficial (inwo_rules_extracted.txt:445-451): "If the target has
       more than one token, it can spend them all, and each one gets the bonus!"
       El Poder se dobla, luego se triplica, luego se cuadruplica...: con n fichas
       el factor es (1+n). Se puede llamar varias veces (tokens:1) y las fichas se
       acumulan en A.selfDefTokens; computeStrength aplica (1+n). */
    var nDef=Math.floor(entry.tokens||1);
    if(nDef<1)throw new Error('Número de fichas de autodefensa inválido');
    if(nd.tokens==null||nd.tokens<nDef)throw new Error('Defensor sin Action tokens suficientes');
    nd.tokens-=nDef;A.selfDefended=true;A.selfDefTokens=(A.selfDefTokens||0)+nDef;
    return publicState();
  }
  var sup=findNode(entry.uid);
  if(!sup)throw new Error('Apoyo inexistente');
  if(sup.paralyzed||sup.zapped||sup.devastated)throw new Error('Grupo no puede actuar');
  if(findOwnerPid(entry.uid)!==pid)throw new Error('El grupo no te pertenece');
  /* L61 - Italy: defender un grupo Weird propio es gratis (free action). */
  var sc61=card(sup.cardId);
  var fd61=sc61&&sc61.effect&&bonusPart(sc61.effect,'freeDefend');
  var freeDef61=false;
  if(fd61&&A.targetUid&&findOwnerPid(A.targetUid)===pid){
    var td61=findNode(A.targetUid);
    if(td61&&vsMatchQ(fd61.vs,td61,card(td61.cardId)))freeDef61=true;
  }
  if(!freeDef61&&(sup.tokens==null||sup.tokens<1))throw new Error('Sin Action token');
  var sc=card(sup.cardId);
  if(!sc)throw new Error('El grupo de apoyo no tiene datos válidos');
  /* P2-R7 — "No Duplicates in the Same Attack!" (inwo_rules_extracted.txt:443-446):
     un grupo no puede gastar mas de una ficha en el MISMO ataque (la excepcion es
     la autodefensa, rama de arriba). Y (:576) "no Group may attack itself, or aid
     an attack on itself": el atacante no ayuda su ataque y el objetivo no se
     apoya a si mismo (su via legal es selfDefend). */
  if(A.aids.concat(A.opposes).some(function(x){return x.uid===entry.uid;}))
    throw new Error('Ese grupo ya participa en este ataque (máx 1 ficha por ataque)');
  if(entry.uid===A.attackerUid)throw new Error('El atacante no puede ayudar su propio ataque');
  if(entry.uid===A.targetUid)throw new Error('El objetivo se defiende a sí mismo (selfDefend), no como apoyo');
  var tNode=A.targetUid?findNode(A.targetUid):null;
  var tCard=tNode?card(tNode.cardId):(A.handTarget?C.cards[A.handTarget.idx]:null);
  if(!tCard)throw new Error('Objetivo no encontrado');
  /* P2-R5 — elegibilidad por alineacion. Regla oficial "Aiding or Opposing
     Attacks" (inwo_rules_extracted.txt:466-473) y "Attack to Destroy" 4
     (:581-590):
       - ayudar a CONTROLAR: >=1 alineacion COMUN con el objetivo.
       - OPONERSE a controlar: alineacion comun O ser master/titere del objetivo.
       - ayudar a DESTRUIR: >=1 alineacion OPUESTA al objetivo.
       - OPONERSE a destruir: MISMA regla que oponerse a controlar (identica o
         master/titere), NO la de ayudar.
     Global Power (:502-504, :589-590): "If a Group's alignments don't let it use
     its normal Power to aid or oppose an attack, it can still use its Global
     Power." No supera el Poder regular actual (:513-516) ni escala con boosts. */
  var supAligns=nodeAligns(sup,sc),tAligns=nodeAligns(tNode,tCard);
  var eligible=false;
  if(A.type==='control'){
    eligible=shares(supAligns,tAligns);
    if(entry.oppose)eligible=eligible||isMasterOrPuppetOf(entry.uid,tNode);
  }else if(entry.oppose){
    eligible=shares(supAligns,tAligns)||isMasterOrPuppetOf(entry.uid,tNode);
  }else{
    for(var iA=0;iA<supAligns.length&&!eligible;iA++){
      for(var jA=0;jA<tAligns.length;jA++){if(isOpposite(supAligns[iA],tAligns[jA])){eligible=true;break;}}
    }
  }
  /* L43: free_interfere — este grupo puede entrar aunque las alineaciones no
     den, si el ataque es de/hacia el tipo que su texto declara. Va DESPUES de
     las ramas de alineacion porque esas asignan `eligible`. */
  if(!eligible&&fiMatch43(bonusPart(sc.effect,'fi'),tNode,tCard,entry.uid))eligible=true;
  var pw=(typeof entry.power==='number')?entry.power:curPower(sup);
  if(typeof entry.power!=='number'){var gp45=grantPowerBonus(sup)+ppcSelfBonus(sup);if(gp45)pw+=gp45;}
  /* L45: aid_power — bono al poder aportado por este apoyo (A.M.A. protect). */
  var aid45=bonusPart(sc.effect,'aid');
  if(aid45){
    var cA45=aid45.clauses||[{vs:aid45.vs,value:aid45.value}];
    cA45.forEach(function(clA){if(vsMatchQ(clA.vs,tNode,tCard))pw+=(Number(clA.value)||0);});
  }
  if(!eligible){
    var gpE=(typeof sc.globalPower==='number')?sc.globalPower:null;
    if(gpE!=null&&gpE>0)pw=Math.min(gpE,pw);
    else throw new Error(A.type==='control'
      ?(entry.oppose?'Para OPONERSE a controlar hace falta ≥1 alineación común con el objetivo, ser su master/títere o tener Global Power'
                    :'Para ayudar a controlar hace falta ≥1 alineación común con el objetivo o Global Power')
      :(entry.oppose?'Para OPONERSE a destruir hace falta ≥1 alineación común con el objetivo, ser su master/títere o tener Global Power'
                    :'Para ayudar a destruir hace falta ≥1 alineación opuesta al objetivo o Global Power'));
  }
  /* L65 - Punk Rockers: si participa (cualquier bando), ningun Weird o Liberal
     puede ayudar al objetivo. */
  if(entry.oppose){
    var pr65=false;
    A.aids.concat(A.opposes).forEach(function(p65){
      if(pr65)return;
      var n65=findNode(p65.uid);
      if(n65&&n65.cardId!=null){var c65=card(n65.cardId);if(c65&&c65.effect&&c65.effect.kind==='punk_ban_aids')pr65=true;}
    });
    if(pr65){
      var al65=nodeAligns(sup,sc);
      if(al65.indexOf('weird')>=0||al65.indexOf('liberal')>=0)
        throw new Error('Punk Rockers: ningun grupo Weird o Liberal puede ayudar al objetivo');
    }
  }
  if(!freeDef61)spendGroupToken(pid,entry.uid);
  else log(card(sup.cardId).name+': defiende como accion gratis (Italy)');
  (entry.oppose?A.opposes:A.aids).push({uid:entry.uid,name:sc.name,power:pw});
  /* L46: el privilegio se deshace para todos. */
  if(A.privilege&&privilegeBreakBy(entry.uid)){A.privilege=false;log(sc.name+' interfiere y DESHACE el privilegio del ataque');}
  log((entry.oppose?'Se OPONE ':'Ayuda ')+sc.name+' (+'+pw+')');
  return publicState();
};
E.addBoost=function(pid,idx,toDefense){
  if(!S.attack||S.attack.resolved)throw new Error('Sin ataque activo');
  if(pid!==S.attack.pid)throw new Error('Solo el atacante puede usar esta carta');
  var pl=S.players[pid];var i=pl.hand.indexOf(idx);
  if(i<0)throw new Error('No tienes esa carta');
  var c=C.cards[idx];
  if(!c||c.type!=='plot')throw new Error('Solo una carta Plot puede(boost)');
  var kind=c.effect&&c.effect.kind;
  if(kind!=='boost10'&&kind!=='boost10_attack')
    throw new Error('Esta carta no tiene efecto de boost válido');
  if(kind==='boost10_attack'&&toDefense)throw new Error('Este boost solo mejora el ataque');
  /* P2-R9 — "No player may use duplicates of the same Plot card in a single
     attack, or to defend against a single attack" (inwo_rules_extracted.txt:
     447-449). El ejemplo oficial (:525-529) usa dos +10 DISTINTOS (Martial Law y
     Martyrs), que siguen permitidos: se compara el NOMBRE, no la instancia. */
  var lst=(toDefense?S.attack.defBoosts:S.attack.boosts);
  if(lst.some(function(b){return b.name===c.name;}))
    throw new Error('No puedes usar un duplicado del mismo Plot en este ataque ('+c.name+')');
  pl.hand.splice(i,1);discardPlot(idx,pid);
  (toDefense?S.attack.defBoosts:S.attack.boosts).push({name:c.name,v:10});
  log((toDefense?'Defensa +10':'Ataque +10')+' jugada ('+c.name+')');
  return publicState();
};

/* ---------------- P1-009: poderes especiales de las facciones Illuminati -------------
   Los 18 Illuminati declaran `effect.kind==='illu_special'`; el bloque
   siguiente centraliza la lectura de esos campos para que ninguna otra función
   tenga que conocer la forma exacta del dato. Nada aquí inventa reglas: cada
   helper traduce un campo que YA existe en cards.js. */
function illuEff(pid){var ic=illuCard(pid);return (ic&&ic.effect)?ic.effect:{};}
/* ¿El bonus {targetAlign,targetAttr} del Illuminati aplica a este objetivo?
   OJO: cuando el dato declara LAS DOS condiciones hay que aplicar OR, no AND.
   Los Gnomes de Zurich dicen "+4 on any attempt to control Corporate groups
   OR Banks" y su effect trae {targetAlign:'corporate', targetAttr:'bank'}: con
   AND ningún grupo del dataset cumpliría ambos a la vez (nadie tiene atributo
   bank) y el bonus quedaría muerto. El texto de la carta es la autoridad. */
function bonusTargetMatches(b,node,tCard){
  if(!b||!tCard)return false;
  if(!b.targetAlign&&!b.targetAttr)return false;
  if(b.targetAlign&&nodeAligns(node,tCard).indexOf(b.targetAlign)>=0)return true;
  if(b.targetAttr&&hasAttr(tCard,b.targetAttr,node))return true;
  return false;
}
/* Bonus de ataque del Illuminati del atacante: control o destroy.
   P1-017: `node` se propaga para que el bonus se evalue contra el grupo concreto. */
function illuAttackBonus(pid,type,node,tCard){
  var b=illuEff(pid).bonus;if(!b)return 0;
  if(b.anyDestroy)return (type==='destroy')?(b.anyDestroy||0):0;
  if(!bonusTargetMatches(b,node,tCard))return 0;
  return (type==='destroy')?((b.destroy||b.anyDestroy||0)):(b.control||0);
}
/* Shangri-La: +5 a defender CUALQUIER ataque recibido. */
function illuDefenseBonus(defPid){
  var db=illuEff(defPid).defenseBonus;
  return (db&&typeof db.anyAttack==='number')?db.anyAttack:0;
}
/* Discordian Society: inmune a atacantes Government/Straight.
   P1-017: se miran las alineaciones del NODO atacante: si Dictatorship lo volvio
   violent, deja de estar government aunque su carta impresa lo siga estando. */
function discordianBlocks(defPid,attNode,attCard){
  var list=illuEff(defPid).immuneToAligns;
  if(!list||!list.length||!attCard)return false;
  var al=nodeAligns(attNode,attCard);
  for(var i=0;i<list.length;i++)if(al.indexOf(list[i])>=0)return true;
  return false;
}
/* Shangri-La: sólo se puede destruir a Violence o al Illuminati rival. */
function shangriLaBlocksDestroy(defPid,node){
  var d=illuEff(defPid).destroyOnly;
  if(!d||!node)return false;
  if(node===S.players[defPid].structure)return !d.allowRivalIlluminati;
  /* OJO: `indexOf` devuelve -1 cuando NO esta, y 0 cuando es el primer elemento.
     Por eso el test es `<0` y NO `!indexOf(...)`: con `!` el veto quedaria muerto
     (Gordo Remora = ['liberal'] -> -1 -> truthy -> `!-1` = false = "no bloqueado",
     y Texas, que si es violent, tambien pasaria). El gate P1-009scenario 7 caza
     exactamente este error, asi que no se puede volver a escribir con `!`. */
  return nodeAligns(node).indexOf('violent')<0;
}
/* Gnomes of Zurich: 6 Plots en mano en lugar de 5. */
/* L46 — limite de mano ampliado por grupos ("+1 extra Plot card in hand at all
   times", Conspiracy Theorists). Se suma al limite de la faccion. */
function handLimitBonusOf(pid){
  var st=(pid!=null&&pid>=0&&S.players[pid])?S.players[pid].structure:null;
  if(!st)return 0;
  var v=0;

  walk(st,function(nd){

    if(nd.cardId==null)return;
    var c=card(nd.cardId);
    var e=c&&c.effect;
    if(e&&e.kind==='hand_limit_bonus')v+=(Number(e.v)||0);
  });
  return v;
}
function plotHandLimitOf(pid){
  var e=illuEff(pid);
  var base=(typeof e.plotHandLimit==='number')?e.plotHandLimit:5;
  return base+handLimitBonusOf(pid);
}
/* Estado del limite de Plots para la UI (elegir que descartar al terminar turno). */
E.plotHandStatus=function(pid){
  var pl=S.players[pid];
  if(!pl)return null;
  var handPlots=pl.hand.filter(function(ix){return C.cards[ix]&&C.cards[ix].type==='plot';});
  var exp=(pl.exposedPlots||[]).slice();
  var limit=plotHandLimitOf(pid);
  var total=handPlots.length+exp.length;
  return {limit:limit, inHand:handPlots.length, exposed:exp.length, total:total,
          excess:Math.max(0,total-limit), handIdx:handPlots.slice(), exposedIdx:exp};
};

/* ---------------- strength calc ---------------- */
E.previewStrength=function(){return computeStrength(false);};
/* L41 — BONOS DE ATAQUE DE LOS GRUPOS (patrón "Has +8 for direct control of any
   Green group" / "Gives +6 on any attempt to destroy any Science group").
   Dos alcances:
     - scope 'self' (por defecto): el bono es del GRUPO atacante, solo cuando ÉL
       ataca ("Has ... for direct control").
     - scope 'owner': el grupo concede el bono a TODOS los ataques de su dueño
       ("Gives ... on any attempt to ..."), lo ejerza quien lo ejerza.
   `atkType` limita a 'control'/'destroy' ('any' = ambos). El calificador `vs`
   filtra el OBJETIVO por alineación, atributo o carta concreta.
   El valor se suma en det.cthulhu (el campo que ya recoge los bonus del
   atacante) para NO alterar la invariante de 12 campos de la fórmula (P1-005). */
function vsMatchQ(vs,tNode,tCard){
  if(!vs)return true;
  var al=nodeAligns(tNode,tCard);
  /* L58 - puppet de X: el MASTER del objetivo casa cardId/align/attr. */
  if(vs.masterCard||vs.masterAlign||vs.masterAttr){
    if(!tNode||tNode.uid==null)return false;
    var ow58=findOwnerPid(tNode.uid);
    var par58=(ow58>=0)?findNodeThatHas(S.players[ow58].structure,tNode.uid):null;
    if(!par58||par58.cardId==null)return false;
    if(vs.masterCard){var pc58=card(par58.cardId);if(!pc58||vs.masterCard.indexOf(pc58.id)<0)return false;}
    var pcA58=card(par58.cardId);
    if(vs.masterAlign){
      var alP58=nodeAligns(par58,pcA58);
      var wantP=vs.masterAlign.map(function(a){return String(a).toLowerCase();});
      var hitP=(vs.match==='any')?wantP.some(function(a){return alP58.indexOf(a)>=0;})
                                  :wantP.every(function(a){return alP58.indexOf(a)>=0;});
      if(!hitP)return false;
    }
    if(vs.masterAttr){
      var wantA=vs.masterAttr.map(function(a){return String(a).toLowerCase();});
      var hitA=(vs.match==='any')?wantA.some(function(a){return hasAttr(pcA58,a,par58);})
                                  :wantA.every(function(a){return hasAttr(pcA58,a,par58);});
      if(!hitA)return false;
    }
  }
  if(vs.align&&al.indexOf(String(vs.align).toLowerCase())<0)return false;
  if(vs.notAlign&&al.indexOf(String(vs.notAlign).toLowerCase())>=0)return false;
  if(Array.isArray(vs.aligns)&&vs.aligns.length){
    var want=vs.aligns.map(function(a){return String(a).toLowerCase();});
    var hit=(vs.match==='any')?want.some(function(a){return al.indexOf(a)>=0;}):want.every(function(a){return al.indexOf(a)>=0;});
    if(!hit)return false;
  }
  if(vs.attr&&!hasAttr(tCard,String(vs.attr).toLowerCase(),tNode))return false;
  if(vs.notAttr&&hasAttr(tCard,String(vs.notAttr).toLowerCase(),tNode))return false;
  if(Array.isArray(vs.attrs)&&vs.attrs.length){
    var any=(vs.match==='any');
    var ok=any?vs.attrs.some(function(a){return hasAttr(tCard,String(a).toLowerCase(),tNode);})
              :vs.attrs.every(function(a){return hasAttr(tCard,String(a).toLowerCase(),tNode);});
    if(!ok)return false;
  }
  /* L69 - vs.subtype: calificador de TIPO de carta ("a Place", "a Personality").
     No existia, y sin el una clausula `atk` no puede expresar "+15 contra un
     Place" (la guerra biologica del CDC). Mismo criterio que vs.attr/vs.align:
     que la clave este ausente significa "no filtra". */
  if(vs.subtype&&(!tCard||tCard.subtype!==String(vs.subtype).toLowerCase()))return false;
  if(vs.cardId&&(!tCard||tCard.id!==vs.cardId))return false;
  if(typeof vs.minPower==='number'&&!(tCard&&tCard.power>=vs.minPower))return false;
  if(typeof vs.maxPower==='number'&&!(tCard&&tCard.power<=vs.maxPower))return false;
  if(vs.puppetOfAttr){
    var oP=tNode?findOwnerPid(tNode.uid):-1;
    var mP=(oP>=0&&tNode)?findNodeThatHas(S.players[oP].structure,tNode.uid):null;
    var mcP=mP?card(mP.cardId):null;
    if(!mcP||!hasAttr(mcP,String(vs.puppetOfAttr).toLowerCase(),mP))return false;
  }
  return true;
}
/* Devuelve la mitad que corresponde ('atk'|'def') de un efecto de bonos. Acepta
   los kinds simples atk_bonus/def_bonus y el combinado combo_bonus, que lleva
   `atk:{clauses,pick}` y `def:{clauses,pick}` — hay cartas con las DOS mitades
   (Black Activists, Trekkies) y una carta tiene un solo `effect`. */
function bonusPart(e,which){
  if(!e)return null;
  if(e.kind==='combo_bonus')return e[which]||null;
  if(which==='atk'&&e.kind==='atk_bonus')return e;
  if(which==='def'&&e.kind==='def_bonus')return e;
  if(which==='fi'&&e.kind==='free_interfere')return e;
  if(which==='flip'&&e.kind==='atk_flip')return e;
  if(which==='immune'&&e.kind==='attack_immune')return e;
  if(which==='grant'&&e.kind==='power_grant')return e;
  if(which==='aid'&&e.kind==='aid_power')return e;
  if(which==='ga'&&e.kind==='group_action')return e;
  if(which==='mp'&&e.kind==='master_protect')return e;
  return null;
}
/* L43 — free_interfere: "may aid or oppose any attack made by, or against, any X
   group" (Big Media) / "aid or oppose any attack on a Secret group" (Junk Mail).
   El calificador mira el ATACANTE o el OBJETIVO segun `side` ('both' = alguno de
   los dos, "other" excluye al propio participante en el bando que toca). */
function fiMatch43(fi,tNode,tCard,selfUid){
  if(!fi)return false;
  /* L46: fi.onlyPrivileged — solo habilita la entrada en ataques PRIVILEGIADOS. */
  if(fi.onlyPrivileged&&!(S.attack&&S.attack.privilege))return false;
  var vs=fi.vs||{};
  /* L48 - fi.vsList: calificadores alternativos (Dinosaur Park). */
  if(Array.isArray(fi.vsList)&&fi.vsList.length){
    var okL=fi.vsList.some(function(vL){return vsMatchQ(vL,findNode(S.attack?S.attack.attackerUid:null),card((S.attack&&findNode(S.attack.attackerUid))?findNode(S.attack.attackerUid).cardId:null))&&vsMatchQ(vL,tNode,tCard);});
    if(!okL)return false;
  }
  var side=fi.side||'both';
  var attN=findNode(S.attack?S.attack.attackerUid:null);
  var attC=attN?card(attN.cardId):null;
  var hitAtt=attC&&vsMatchQ(vs,attN,attC)&&(!attN||attN.uid!==selfUid);
  var hitTgt=tCard&&vsMatchQ(vs,tNode,tCard)&&(!tNode||tNode.uid!==selfUid);
  if(side==='attacker')return hitAtt;
  if(side==='target')return hitTgt;
  return hitAtt||hitTgt;
}
function groupAttackBonus(pid,attNode,attCard,type,tNode,tCard,notes,instant){  if(!tCard&&!tNode)return 0;
  var st=(pid!=null&&pid>=0&&S.players[pid])?S.players[pid].structure:null;
  if(!st)return 0;
  var v=0;
  if(typeof DBG45!=='undefined'&&DBG45)console.log('GAB-ANTESWALK st=',st.uid,'kids=',(st.children||[]).length,'walkType=',typeof walk);
  walk(st,function(nd){
    if(nd.cardId==null)return;
    var c=card(nd.cardId);
    var e=bonusPart(c&&c.effect,'atk');
    if(!e)return;
        /* Compatibilidad: un efecto sin `clauses` se lee como una sola clausula.
       `scope` puede vivir en la clausula (F.B.I.: +10 self y +4 owner en la MISMA
       carta) o en el efecto; por defecto 'self'. */
    var clauses=e.clauses||[{atkType:e.atkType,scope:e.scope,vs:e.vs,value:e.value}];
    var vals=[];
    clauses.forEach(function(cl){
      if(instant && cl.nonInstant === true) return;
      var sc46 = cl.scope || e.scope || 'self';
      if(sc46==='parent'&&nd!==attNode){/* verificado abajo */}
      if(sc46==='parent'){
        /* L48 - 'parent': el grupo con el efecto es TIete del atacante (su master
           ataca: 'Gives its master +6 to any such attempt', Science Fiction Fans). */
        if(!attNode||!(attNode.children||[]).some(function(k48){return k48.uid===nd.uid;}))return;
      }else if(sc46!=='owner'&&nd!==attNode)return; /* 'self': solo el atacante */
      if(cl.atkType&&cl.atkType!=='any'&&cl.atkType!==type)return;
      if(!vsMatchQ(cl.vs,tNode,tCard))return;
      var val=Number(cl.value)||0;
      if(val)vals.push(val);
    });
    if(!vals.length)return;
    var add=(e.pick==='best')?Math.max.apply(null,vals):vals.reduce(function(a,b){return a+b;},0);
    v+=add;if(notes)notes.push(c.name+': +'+add+' al '+type);
  });
  /* L59 - contra-ataque: bonus para los ATACANTES que casen `vs` contra esta
     carta (Tobacco: Green +4 a destruirla; Trekkies: Media +4 a controlarla).
     Solo con atacante real: los instant attacks no entran. */
  if(attNode&&attCard&&tNode&&tNode.cardId!=null&&tCard){
    var tc59=card(tNode.cardId);
    var ca59=tc59&&bonusPart(tc59.effect,'counterAtk');
    if(ca59){
      var cl59=ca59.clauses||[{atkType:ca59.atkType,vs:ca59.vs,value:ca59.value}];
      cl59.forEach(function(cl9){
        if(cl9.atkType&&cl9.atkType!=='any'&&cl9.atkType!==type)return;
        if(vsMatchQ(cl9.vs,attNode,attCard)){
          v+=(Number(cl9.value)||0);
          if(notes)notes.push('Contra-ataque de '+tc59.name+': +'+(Number(cl9.value)||0));
        }
      });
    }
  }
  return v;
}

/* L42 — BONOS DE DEFENSA DE LOS GRUPOS (contrapartida de atk_bonus). El filtro
   mira el BANDO ATACANTE, no el objetivo: "any attack made by, or aided by, a
   Government group" (Antiwar Activists), "against any attack by a Liberal group"
   (Black Activists), "attacks they make against your other groups will be at -3
   Power" (Secular Humanists). `mode` decide donde suma:
     - 'resist': solo en un ataque a CONTROL, donde la defensa es la Resistencia.
     - 'power' : solo en un ataque a DESTRUIR, donde la defensa es el Poder.
     - 'both'  : en los dos.
   Se pliega en det.defenseBonus (campo ya presente en la formula) para no alterar
   la invariante de 12 campos (P1-005). `scope` 'self' = solo el grupo defensor;
   'owner' = cualquiera de los grupos de su dueño. */
function atkSideMatches(vsAtk){  if(!vsAtk)return true;
  var A=S.attack;
  if(!A)return false;
  var an=findNode(A.attackerUid);
  if(an){var ac=card(an.cardId);if(ac&&vsMatchQ(vsAtk,an,ac))return true;}
  for(var i=0;i<A.aids.length;i++){
    var hn=findNode(A.aids[i].uid);
    if(hn){var hc=card(hn.cardId);if(hc&&vsMatchQ(vsAtk,hn,hc))return true;}
  }
  return false;
}
function groupDefenseBonus(defNode,defCard,mode,notes){
  var A=S.attack;
  if(!A)return 0;
  /* Ataques a la propia estructura: el "dueño" es el atacante, no hay bono de
     defensa ajeno que valga (mismo criterio que la posicion/closeness). */
  if(A.targetPid==null||A.targetPid===A.pid)return 0;
  var st=S.players[A.targetPid]?S.players[A.targetPid].structure:null;
  if(!st)return 0;
  var v=0;
  walk(st,function(nd){
    if(!nd.cardId)return;
    var c=card(nd.cardId);
    var e=bonusPart(c&&c.effect,'def');
    if(!e)return;
    /* L48/L51 - def solo a TITERES (Wall Street) o solo al MASTER (Local Police) del grupo con el efecto. */
    var cl48=(e.clauses||[e])[0];
    if(cl48.vsDef&&cl48.vsDef.isPuppetOf){var parD48=findNodeThatHas(st,defNode?defNode.uid:null);if(!parD48||parD48.uid!==nd.uid)return;}
    if(cl48.vsDef&&cl48.vsDef.masterOf===true){var parM48=findNodeThatHas(st,nd.uid);if(!parM48||parM48.uid!==(defNode?defNode.uid:null))return;}
    /* L48 - Wall Street: def solo a los TITERES del grupo con el efecto. */
    var c48=(e.clauses||[e])[0];
    if(c48.vsDef&&c48.vsDef.isPuppetOf){var pD48=findNodeThatHas(st,defNode?defNode.uid:null);if(!pD48||pD48.uid!==nd.uid)return;}
    var clauses=e.clauses||[{atkType:e.atkType,scope:e.scope,vsAtk:e.vsAtk,value:e.value}];
    var vals=[];
    clauses.forEach(function(cl){
      var sc=cl.scope||e.scope||'self';
      /* L48/L51: las clausulas de parentesco (isPuppetOf/masterOf) fijan su destino y NO pasan por el scope. */
      var kin48=cl.vsDef&&(cl.vsDef.isPuppetOf||cl.vsDef.masterOf===true);
      if(!kin48&&sc!=='owner'&&(!defNode||nd.uid!==defNode.uid))return;  /* 'self': solo el defensor */
      if(cl.excludeSelf&&defNode&&nd.uid===defNode.uid)return;   /* "your OTHER groups" */
      var md=cl.mode||e.mode||'both';
      if(md!=='both'&&md!==mode)return;
      if(!atkSideMatches(cl.vsAtk))return;
      var val=Number(cl.value)||0;
      if(val)vals.push(val);
    });
    if(!vals.length)return;
    var add=(e.pick==='best')?Math.max.apply(null,vals):vals.reduce(function(a,b){return a+b;},0);
    v+=add;if(notes)notes.push(c.name+': +'+add+' a la defensa ('+(mode==='resist'?'Resistencia':'Poder')+')');
  });
  return v;
}

/* L45 — INMUNIDAD A ATAQUES. `vsAtk` filtra el ATACANTE; `protects` (opcional)
   filtra a QUIEN protege (Empty Vee solo protege a los Media); `onlyDestroy`
   limita a ataques a destruir (Offshore Banks). */
function attackImmuneBlocked(tNode,tCard,attNode,attCard,atkType){
  if(!tNode)return false;
  var o=findOwnerPid(tNode.uid);
  if(o<0)return false;
  var st=S.players[o]?S.players[o].structure:null;
  if(!st)return false;
  var blocked=false;
  walk(st,function(nd){
    if(blocked||nd.cardId==null)return;
    var c=card(nd.cardId);
    var e=bonusPart(c&&c.effect,'immune');
    if(!e)return;
    if(e.onlyDestroy&&atkType!=='destroy')return;
    if(e.protects&&!vsMatchQ(e.protects,tNode,tCard))return;
    if(vsMatchQ(e.vsAtk||e.vs||{},attNode,attCard))blocked=true;
  });
  return blocked;
}
/* L45 — PODER CONCEDIDO A OTROS ("Increase the Power of all your Media
   Personalities by 2", Recording Industry). Los power_grant de la estructura del
   dueño que casen con `nd` suman a SU Poder (no a su Resistencia). */
function grantPowerBonus(nd){
  if(!nd||nd.cardId==null)return 0;
  var o=findOwnerPid(nd.uid);
  if(o<0)return 0;
  var st=S.players[o]?S.players[o].structure:null;
  if(!st)return 0;
  var v=0;
  walk(st,function(x){
    if(x.cardId==null)return;
    var xc=card(x.cardId);
    var e=bonusPart(xc&&xc.effect,'grant');
    if(!e)return;
    var clauses=e.clauses||[{vs:e.vs,value:e.value}];
    clauses.forEach(function(cl){
      if(cl.excludeSelf&&x.uid===nd.uid)return;
      if(cl.vs&&cl.vs.masterOf===true){var pm50=findNodeThatHas(st,x.uid);if(!pm50||pm50.uid!==nd.uid)return;v+=(Number(cl.value)||0);return;}
      if(vsMatchQ(cl.vs,nd,card(nd.cardId)))v+=(Number(cl.value)||0);
    });
  });
  return v;
}
/* L45 — PODER POR CONTEO ("+1 Power for every other Criminal group in your Power
   Structure", Loan Sharks; Moral Minority). Sube el Poder DEL PROPIO grupo por
   cada otro grupo del dueño que cumpla `eachOf`. */
function ppcSelfBonus(nd){
  if(!nd||nd.cardId==null)return 0;
  var c=card(nd.cardId);
  var e=c&&c.effect&&c.effect.kind==='power_per_count'?c.effect:null;
  if(!e)return 0;
  var o=findOwnerPid(nd.uid);
  if(o<0)return 0;
  var n=0;
  walk(S.players[o].structure,function(x){
    if(x.uid===nd.uid||x.cardId==null)return;
    var xc=card(x.cardId);
    if(xc&&vsMatchQ(e.eachOf,x,xc))n++;
  });
  return n*(Number(e.v)||0);
}

/* L44 — FLIP DE LIDER ("+4, rather than the normal -4", The Mafia; "+8, not the/* L44 — FLIP DE LIDER ("+4, rather than the normal -4", The Mafia; "+8, not the
   normal -4", Tobacco; ICC). Cuando el perfil `vs` casa con ATACANTE y OBJETIVO
   (ambos llevan la alineacion/atributo que origina el -4 por compartir), TODAS
   las penalizaciones por alineaciones compartidas del ataque (n*mag) se anulan y
   se sustituyen por el valor neto del texto: fix = n*mag + value. Si no hay
   ninguna alineacion compartida no hay -4 que anular y el flip no aplica. */
function groupAttackFlip(pid,attNode,attCard,type,tNode,tCard){
  if(!attNode||!attCard||!tCard)return 0;
  var st=(pid!=null&&pid>=0&&S.players[pid])?S.players[pid].structure:null;
  if(!st)return 0;
  var fix=0;
  var mag=(S.alignRule&&typeof S.alignRule.mag==='number')?S.alignRule.mag:4;
  walk(st,function(nd){
    if(nd!==attNode)return; /* los flips del corpus son del grupo atacante */
    var c=card(nd.cardId);
    var e=bonusPart(c&&c.effect,'flip');
    if(!e)return;
    var clauses=e.clauses||[{atkType:e.atkType,vs:e.vs,value:e.value}];
    clauses.forEach(function(cl){
      if(cl.atkType&&cl.atkType!=='any'&&cl.atkType!==type)return;
      if(!vsMatchQ(cl.vs,attNode,attCard))return;
      if(!vsMatchQ(cl.vs,tNode,tCard))return;
      var alA=nodeAligns(attNode,attCard),alT=nodeAligns(tNode,tCard),nS=0;
      alA.forEach(function(a){if(alT.indexOf(a)>=0)nS++;});
      if(nS<1)return;
      fix+=nS*mag+(Number(cl.value)||0);
    });
  });
  return fix;
}

function computeStrength(resolveMode){
  var A=S.attack;
  if(!A)throw new Error('Sin ataque activo');
  var att=findNode(A.attackerUid);
  if(!att)throw new Error('Atacante inexistente');
  var attCard=card(att.cardId);
  if(!attCard)throw new Error('Carta del atacante inexistente');
  var tNode=A.targetUid?findNode(A.targetUid):null;
  var neutralIdx=null;
  if(A.neutralTarget){
    var na=S.neutralArea.filter(function(n){return n.uid===A.neutralTarget;})[0];
    if(!na)throw new Error('Objetivo neutral inexistente');
    neutralIdx=na.cardId;tNode={cardId:na.cardId,tokens:0};
  }
  if(A.targetUid&&!tNode)throw new Error('Objetivo inexistente');
  var tCard=tNode?card(tNode.cardId):(A.handTarget?C.cards[A.handTarget.idx]:null);
  if(!tCard)throw new Error('Carta objetivo inexistente');
  var det={base:0,leaderMod:0,defenseBase:0,defenseBonus:0,defBoosts:0,selfDef:0,posBonus:0,aids:0,opposes:0,boosts:0,cthulhu:0,total:0,notes:[]};

  /* P1-017: las alineaciones se leen del NODO, no de la carta. Una banda con
     'violent' anadido por Dictatorship (239) cuenta como violent para los +4/-4
     de esta funcion, para la defensa del master y para la ayuda/oposicion. */
  var attAligns=nodeAligns(att,attCard),tgtAligns=nodeAligns(tNode,tCard);
  /* L48 - Wall Street: tratar Corporate como Government (o al reves) al atacar. */
  var swA=null;
  walk(S.players[A.pid].structure,function(n48){if(swA||n48.cardId==null)return;var cc48=card(n48.cardId);if(cc48&&cc48.effect&&cc48.effect.kind==='align_swap')swA=cc48.effect;});
  if(swA&&Array.isArray(swA.swap)&&swA.swap.length===2){var mp48={};mp48[swA.swap[0]]=swA.swap[1];mp48[swA.swap[1]]=swA.swap[0];attAligns=attAligns.map(function(ax48){return mp48[ax48]||ax48;});}
  /* L5b — 255 Fear and Loathing: "Identical alignments NOW give +8 on any
     attempt to control, and -8 on any attempt to destroy. The reverse is true
     for opposed alignments." La regla oficial (inwo_rules_extracted.txt:487-493)
     es "+4 por identica / -4 por opuesta"; esta carta SUSTITUYE la magnitud 4
     por la que declare el estado, sin cambiar los signos. Por eso una sola
     variable leida del estado sirve para los DOS bucles, y el 4 deja de estar
     escrito a mano en ninguno. Sin S.alignRule el valor es 4: el comportamiento
     por defecto queda intacto. */
  var alignMag=(S.alignRule&&typeof S.alignRule.mag==='number')?S.alignRule.mag:4;
  if(alignMag!==4)det.notes.push('Regla de alineaciones alterada por '+S.alignRule.card+': +/-'+alignMag+' por alineacion');
  if(A.type==='control'){
    det.base=curPower(att);
    /* L66 - Imelda Marcos: 1d6 contra Gov/Bank (1-5 -> Poder 5; 6 -> muerte). */
    (function(){
      if(!attCard||!attCard.effect)return;
      var ir66=bonusPart(attCard.effect,'imeldaRoll');
      if(!ir66||!tNode||!tCard)return;
      if(det.base>=(Number(ir66.power)||5))return;
      var hit66=!ir66.vsList||ir66.vsList.some(function(v66){return vsMatchQ(v66,tNode,tCard);});
      if(!hit66)return;
      var d66=1+Math.floor(_rnd()*6);
      if(d66>=6){A.imeldaDoomed=true;det.base=(Number(ir66.power)||5);det.notes.push('Imelda Marcos: 6 — sera destruida');}
      else{det.base=(Number(ir66.power)||5);det.notes.push('Imelda Marcos: '+d66+' — Poder 5');}
    })();

    /* L45: pasivas de poder del atacante (grant + conteo). */
    var gb45c=grantPowerBonus(att)+ppcSelfBonus(att);
    if(gb45c){det.boosts+=gb45c;det.notes.push('Pasivas de poder: +'+gb45c);}
    for(var i=0;i<attAligns.length;i++){ /* leader ±alignMag vs target aligns */
      if(tgtAligns.indexOf(attAligns[i])>=0)det.leaderMod+=alignMag;
      else{var isOpp=false;for(var j=0;j<tgtAligns.length;j++)if(isOpposite(attAligns[i],tgtAligns[j]))isOpp=true;
        /* L35 — 385 A Thousand Points of Light: "Opposed alignments now have no
           effect either on attempts to control or attempts to destroy." El +4
           por alineacion identica se conserva; solo se omite la penalizacion. */
        if(isOpp&&!S.thousandLight)det.leaderMod-=alignMag;}
    }
    /* P1-009: bonus del Illuminati atacante (Discordian +4 a Weird, Gnomes +4 a
       Corporate/Bank, Adepts +6 a Magic). Se suma en leaderMod para no alterar la
       fórmula de total que las pruebas verifican. */
    var ibCtl=illuAttackBonus(A.pid,'control',tNode,tCard);
    if(ibCtl){det.leaderMod+=ibCtl;det.notes.push('Bonus del Illuminati atacante: +'+ibCtl);}
    /* L41: bonos de ataque de los grupos del atacante (Al Gore, Black Activists...). */
    var abC41=groupAttackBonus(A.pid,att,attCard,'control',tNode,tCard,det.notes);
    if(abC41)det.cthulhu+=abC41;
    /* L44: flip de lider (ICC: +4 en vez de -4 contra Fanatic Communist). */
    var flC44=groupAttackFlip(A.pid,att,attCard,'control',tNode,tCard);
    if(flC44){det.leaderMod+=flC44;det.notes.push('Flip de alineaciones: +'+flC44);}
    /* P1-014: la Resistencia se lee del NODO, no de la carta. Sin esto, las
       cartas "Resistance Increase" fijarian un valor que la cuenta de fuerza
       nunca leeria. Para un objetivo en la mano no hay nodo y se usa la carta. */
    var R=nodeResistance(tNode,tCard);
    det.defenseBase=R;
    /* L42: bonos de defensa de los grupos del defensor (Resistencia). */
    var dbCtl42=groupDefenseBonus(tNode,tCard,'resist',det.notes);
    if(dbCtl42)det.defenseBonus+=dbCtl42;
    /* L55 Comic Books: ataque de control sobre Weird -> Resistance 0. */
    if(A.type==='control'&&tNode&&tCard&&nodeAligns(tNode,tCard).indexOf('weird')>=0){
      var hasCB55=attCard&&attCard.effect&&attCard.effect.kind==='comics_zero';
      if(!hasCB55){A.aids.forEach(function(aCB){if(hasCB55)return;var nCB=findNode(aCB.uid);if(nCB&&nCB.cardId!=null){var cCB=card(nCB.cardId);if(cCB&&cCB.effect&&cCB.effect.kind==='comics_zero')hasCB55=true;}});}
      if(hasCB55){det.defenseBase=0;det.notes.push('Comic Books: la Resistance del objetivo es 0');}
    }
    if(tNode&&tNode.resistanceOverride!=null)
      det.notes.push('Resistencia fijada en '+R+' por un link permanente');
    /* L3b — 268 Good Polls: "the Power and Resistance ... is tripled, FOR
       DEFENSE ONLY". Aqui, en un ataque a CONTROL, la defensa es la
       Resistencia, asi que se triplica defenseBase. El flag se lee del NODO
       (n.defTriple), no de la carta, porque su duracion es la del grupo. */
    if(tNode&&tNode.defTriple&&tNode.defTriple.untilTurn>S.turn)det.defenseBase*=3;
    /* master-shared alignments +4 each (skip fanatic-vs-fanatic master).
       L2 / P1-028: la regla vive ahora en closenessDefenseBonus(), que ademas la
       reutilizan las nueve cartas de "force_align". Solo se aplica a ataques
       contra un objetivo de OTRO jugador (A.targetPid!=null ya lo garantiza).
       L3b — 355 Resistance is Useless!: "The target also gets no Resistance
       bonus from its masters alignments or special abilities", asi que este
       bloque se salta ENTERO. Lo que la carta CONSERVA son los +5/+10 de
       proximidad al Illuminati que rigen, que son `det.posBonus` de la linea
       siguiente (positionBonus) y no tocan nada aqui. */
    if(A.targetPid!=null&&!(tNode&&tNode.noMasterAlignDefense)){
      det.defenseBonus+=closenessDefenseBonus(A.targetPid,tNode,tCard,attAligns,det.notes);
    }
    det.posBonus=(!A.neutralTarget&&!A.handTarget&&A.targetPid!=null&&A.targetUid)?positionBonus(A.targetPid,A.targetUid):0;
    if(A.selfDefended&&tNode)det.selfDef=(1+(A.selfDefTokens||1))*curPower(tNode);
    /* P1-009: la inmunidad Discordian ya NO se reporta aquí como nota; se hace
       cumplir en declareAttack (ataque normal) y en resolvePlotInstantAttack /
       instantAttack (ataques instantáneos), que no pasan por esta función. */
  }else{ /* destroy */
    det.base=curPower(att);
    /* L66 - Imelda Marcos: 1d6 contra Gov/Bank (1-5 -> Poder 5; 6 -> muerte). */
    (function(){
      if(!attCard||!attCard.effect)return;
      var ir66=bonusPart(attCard.effect,'imeldaRoll');
      if(!ir66||!tNode||!tCard)return;
      if(det.base>=(Number(ir66.power)||5))return;
      var hit66=!ir66.vsList||ir66.vsList.some(function(v66){return vsMatchQ(v66,tNode,tCard);});
      if(!hit66)return;
      var d66=1+Math.floor(_rnd()*6);
      if(d66>=6){A.imeldaDoomed=true;det.base=(Number(ir66.power)||5);det.notes.push('Imelda Marcos: 6 — sera destruida');}
      else{det.base=(Number(ir66.power)||5);det.notes.push('Imelda Marcos: '+d66+' — Poder 5');}
    })();

    /* L45: pasivas de poder del atacante (grant + conteo). */
    var gb45d=grantPowerBonus(att)+ppcSelfBonus(att);
    if(gb45d){det.boosts+=gb45d;det.notes.push('Pasivas de poder: +'+gb45d);}
    for(var k=0;k<attAligns.length;k++){
      if(tgtAligns.indexOf(attAligns[k])>=0)det.leaderMod-=alignMag;
      /* L35 — 385: en destruir, el ajuste opuesto es un BONUS para el atacante;
         A Thousand Points of Light tambien lo suprime. */
      else{for(var m=0;m<tgtAligns.length;m++)if(isOpposite(attAligns[k],tgtAligns[m])&&!S.thousandLight)det.leaderMod+=alignMag;}
    }
    /* P1-011 (P0) — REGLA OFICIAL, inwo_rules_extracted.txt:561-580, "Attack to
       Destroy", punto (1): "Instead of rolling 'Power minus Resistance,' roll
       'Power minus Power.' That is, the target defends with its Power rather
       than its Resistance." Antes el motor NUNCA restaba el Poder del objetivo en
       una destrucción (defenseBase se quedaba en 0), de modo que un grupo con
       Poder 2 podía destruir a un grupo con Poder 14 si las alineaciones y la
       posición no lo impedían. La comprobación es empírica: la sonda
       scripts/_tmp_probe_destroy.js+KKK(2) contra Texas(14) devolvía
       defenseBase:0, total:-12 (fallaba sólo por la penalización de
       alineaciones y el +10 posicional, no por el Poder del defensor).
       NO se resta defenseBonus: el punto (1) sigue diciendo "The target's common
       alignments with its master do not help — those increase Resistance, which
       is not used in this attack".
       defenseBase ya forma parte de los 12 campos de la fórmula de total, así
       que la fórmula NO cambia y la invariante que verifica la prueba P1-005 se
       mantiene intacta. */
    det.defenseBase=tNode?defenderPower(tNode,true):0;
    /* L45: pasivas de poder del OBJETIVO (defiende con su Poder en destroy). */
    var gd45=grantPowerBonus(tNode)+ppcSelfBonus(tNode);
    if(gd45)det.defenseBase+=gd45;
    /* L42: bonos de defensa de los grupos del defensor (Poder). */
    var dbDst42=groupDefenseBonus(tNode,tCard,'power',det.notes);
    if(dbDst42)det.defenseBonus+=dbDst42;
    /* L3b — 268 Good Polls, segunda mitad: en un ataque a DESTRUIR el objetivo
       se defiende con su PODER (regla de §25, por eso `defenderPower` y no
       `nodeResistance`), asi que "el Poder y la Resistencia se triplican" se
       aplica aqui multiplicando defenseBase. Mismo flag, misma caducidad. */
    if(tNode&&tNode.defTriple&&tNode.defTriple.untilTurn>S.turn)det.defenseBase*=3;
    /* L5c — 189 Albino Alligators en modo DEFENSA: al defenderse de un ataque a
       DESTRUIR el objetivo usa su PODER, asi que aqui (y no en nodeResistance) es
       donde suma el "+10 Power". La rama de Resistencia ya la cubre
       nodeResistance(), que no necesita modo.
       OJO con la caducidad: "the bonus lasts UNTIL THE END of the current turn"
       deja `untilTurn = S.turn` (inclusivo), al contrario que 268 que dura hasta
       el principio del turno SIGUIENTE (`untilTurn = S.turn + jugadores`). Por eso
       la comprobacion es `<=`, no `>`: con `>` el bonus no se aplicaria nunca. */
    if(tNode&&tNode.timedBoost&&tNode.timedBoost.mode==='defense'&&tNode.timedBoost.stat==='power'&&typeof tNode.timedBoost.v==='number'&&tNode.timedBoost.untilTurn!=null&&S.turn<=tNode.timedBoost.untilTurn)det.defenseBase+=tNode.timedBoost.v;
    /* P1-011 — REGLA OFICIAL, mismo apartado, punto (2): "You may try to destroy
       a Group in your own Power Structure. The target does not get a defense
       bonus for closeness to the Illuminati in this case." Se compara el
       objetivo con el atacante para NO conceder la defensa posicional cuando la
       víctima es un grupo propio. */
    if(!A.neutralTarget&&!A.handTarget&&A.targetPid!=null&&A.targetUid&&A.targetPid!==A.pid)det.posBonus=positionBonus(A.targetPid,A.targetUid);
    if(A.selfDefended&&tNode)det.selfDef=(1+(A.selfDefTokens||1))*curPower(tNode);
    /* P1-009: Servants of Cthulhu +4 a cualquier destroy (el campo cthulhu ya
       participa en la fórmula de total). Se generaliza el antiguo caso
       hard-coded 'cthulhu' para que el bonus llegue por el dato, no por el id. */
    var ibDst=illuAttackBonus(A.pid,'destroy',tNode,tCard);
    if(ibDst){det.cthulhu+=ibDst;det.notes.push('Bonus del Illuminati atacante (destroy): +'+ibDst);}
    /* L44: flip de lider (The Mafia: +4 en vez de -4 al destruir Criminal). */
    var flD44=groupAttackFlip(A.pid,att,attCard,'destroy',tNode,tCard);
    if(flD44){det.leaderMod+=flD44;det.notes.push('Flip de alineaciones: +'+flD44);}
    /* L41: bonos de ataque de los grupos del atacante (Anti-Nuclear, F.B.I....). */
    var abD41=groupAttackBonus(A.pid,att,attCard,'destroy',tNode,tCard,det.notes);if(typeof DBG45!=='undefined'&&DBG45)console.log('DBG45CALL pid=',A.pid,'att=',att&&att.uid,'stKids=',(S.players[A.pid].structure.children||[]).length);
    if(abD41)det.cthulhu+=abD41;
    /* P1-016: Bodyguard (+6 "against any Attempt to Destroy, including further
       Assassinations") y Talisman of Ahrimanes (+2 contra cualquier destruccion).
       Se pliega en det.defBoosts, que YA participa en la formula de total, en vez
       de inventar un campo nuevo: la formula tiene una invariante verificada por
       la prueba P1-005 y no admite campos añadidos. Ojo: esto va DESPUES de
       defenseBase, que es el Poder del objetivo, y no lo sustituye. */
    var pgB=destroyDefenseBonus(tNode,false);
    /* L69: el valor puede ser NEGATIVO (Red Cross, -15). El signo se ajusta en la
       nota para que no se lea "+-15", y el campo sigue restando igual. */
    if(pgB){det.defBoosts+=pgB;det.notes.push('Proteccion permanente: '+(pgB<0?'-':'+')+Math.abs(pgB)+' contra el ataque a destruir');}
    if(neutralIdx!=null){det.posBonus=0;}
  }
  /* P1-009: Shangri-La concede +5 a defender CUALQUIER ataque (texto oficial). */
  if(A.targetPid!=null){
    var db=illuDefenseBonus(A.targetPid);
    if(db){det.defBoosts+=db;det.notes.push('Defensa del Illuminati (Shangri-La): +'+db);}
  }
  A.aids.forEach(function(a){det.aids+=a.power;});
  /* L52 - Pollsters: si su dueno es atacante o defensor, las penalizaciones de alineacion que irian CONTRA EL se anulan. */
  (function(){
    var hasP=false;
    [A.pid,A.targetPid].forEach(function(q52){if(hasP||q52==null||q52<0||!S.players[q52])return;walk(S.players[q52].structure,function(n52){if(hasP||n52.cardId==null)return;var pc52=card(n52.cardId);if(pc52&&pc52.effect&&pc52.effect.kind==='pollster_shield')hasP=true;});});
    if(hasP&&det.leaderMod<0){det.notes.push('Pollsters: penalizaciones de alineacion anuladas');det.leaderMod=0;}
  })();
  A.opposes.forEach(function(o){det.opposes+=o.power;});
  /* L55 EFF: si el dueno del defensor controla EFF y el objetivo es Computer,
     el Poder total gastado por los defensores se dobla. */
  if(A.targetPid!=null&&A.targetUid&&tNode&&tCard&&hasAttr(tCard,'computer',tNode)){
    var hasE55=false;
    walk(S.players[A.targetPid].structure,function(n55){if(hasE55||n55.cardId==null)return;var cc55=card(n55.cardId);if(cc55&&cc55.effect&&cc55.effect.kind==='eff_shield')hasE55=true;});
    if(hasE55&&det.opposes>0){det.opposes*=2;det.notes.push('EFF: el Poder de los defensores se dobla');}
  }
  /* L50 - KKK: si su dueno intenta destruir un Peaceful, TODOS los grupos Violent del ataque (ambos bandos) doblan su Poder. */
  var kkk50=null;
  walk(S.players[A.pid].structure,function(n50){if(kkk50||n50.cardId==null)return;var kc50=card(n50.cardId);if(kc50&&kc50.effect&&kc50.effect.kind==='kkk_double')kkk50=kc50.effect;});
  if(kkk50&&A.type==='destroy'&&tNode&&nodeAligns(tNode,tCard).indexOf('peaceful')>=0){
    if(nodeAligns(att,attCard).indexOf('violent')>=0)det.base*=2;
    if(nodeAligns(tNode,tCard).indexOf('violent')>=0)det.defenseBase*=2;
    A.aids.forEach(function(a50){var an50=findNode(a50.uid);var ac50=an50?card(an50.cardId):null;if(ac50&&nodeAligns(an50,ac50).indexOf('violent')>=0)det.aids+=a50.power;});
    A.opposes.forEach(function(o50){var on50=findNode(o50.uid);var oc50=on50?card(on50.cardId):null;if(oc50&&nodeAligns(on50,oc50).indexOf('violent')>=0)det.opposes+=o50.power;});
    det.notes.push('KKK: los grupos Violent del ataque doblan su Poder');
  }
  A.boosts.forEach(function(b){det.boosts+=b.v;});
  A.defBoosts.forEach(function(b){det.defBoosts+=b.v;});
  ['base','leaderMod','defenseBase','defenseBonus','defBoosts','posBonus','selfDef','aids','opposes','boosts','cthulhu'].forEach(function(k){
    if(!isFinite(det[k])){try{console.warn('INWO: campo NaN en fuerza →',k);}catch(e){}det[k]=0;}
  });
  var total=det.base+det.leaderMod-det.defenseBase-det.defenseBonus-det.defBoosts-det.posBonus-det.selfDef+det.aids-det.opposes+det.boosts+det.cthulhu;
  if(!isFinite(total)){try{console.warn('INWO: fuerza total NaN → forzada a 0',det);}catch(e){}total=0;}
  det.total=total;
  /* L3b — 234 Currency Speculation, cierre: "tripled for its next action OR
     DEFENSE". La defensa ya ha usado el triple en las lineas de arriba, asi que
     aqui se consume. Y SOLO cuando `resolveMode` es cierto: `E.previewStrength`
     llama a esta misma funcion para ENSEÑAR numeros, y una vista previa no
     puede gastar el efecto de una carta. Es el mismo motivo por el que el
     triple se apaga en spendGroupToken y no en el sitio donde se calcula. */
  if(resolveMode&&A&&!A.neutralTarget&&!A.handTarget&&tNode&&tNode.tripled){
    det.notes.push('El triple de '+card(tNode.cardId).name+' se consume al defenderse');
    tNode.tripled=null;
  }
  return det;
}

/* ==========================================================================
   P1-024 — VENTANA DE RODADERO (post-tirada, pre-efecto).

   P1-016 resolvio la ventana de la pagina 15 para el ataque instantaneo: el
   ataque se ANUNCIA, se gastan los costes, y todavia asi otro jugador puede
   cancelarlo porque los dados no estan tirados. Las seis cartas de este bloque
   (Bribery, Computer Virus, Murphy's Law, Time Warp, Mistaken Identity,
   Mothers' March) no atacan: EDITAN un rodadero ya tirado. Les hace falta la
   ventana complementaria, exactamente en el otro extremo de la secuencia: la
   tirada ya esta hecha y el efecto todavia no se ha comparado ni aplicado.

   El mecanismo es el mismo que P1-016, no uno nuevo: se comprueba si alguien
   puede responder de verdad, y si puede la resolucion se APLAZA en
   S.pendingRoll en vez de ejecutarse. El contexto no serializable (la funcion
   que sabe aplicar el efecto) vive en ROLL_CTX, fuera de S, porque S se
   serializa entero en publicState y no admite funciones.

   Decision de diseno, no de regla: la ventana se abre DESPUES de tirar y
   ANTES de comparar. Quien juegue una de estas cartas puede (a) cancelar el
   resultado, (b) cambiar el numero, o (c) obligar a repetir la tirada. Como
   maximo se honra UNA repeticion, y la repeticion no reabre la ventana: por
   eso rd.reroll se consulta en rollReactionAllowed(). Mothers' March dice
   literalmente "No player may do anything else to change the strength of the
   re-rolled attack", asi que durante la repeticion no se admite nada mas.
   ========================================================================== */
var ROLL_CTX=null;
var ROLL_KINDS=['bribery','computervirus','murphyslaw','timewarp','mistakenidentity','mothersmarch','fnord'];

/* Que etiqueta tiene el rodadero pendiente. Para la UI. */
function attackTargetName(A){
  if(A.neutralTarget){
    var nn=S.neutralArea.find(function(x){return x.uid===A.neutralTarget;});
    return nn?card(nn.cardId).name:'el ÁREA NEUTRAL';
  }
  if(A.handTarget){
    var hc=C.cards[A.handTarget.idx];
    return hc?('la mano de '+S.players[A.handTarget.owner].name):'la mano rival';
  }
  var tn=findNode(A.targetUid);
  return tn?card(tn.cardId).name:'el objetivo';
}

/* ¿Esta carta puede reaccionar a este rodadero concreto? Devuelve {ok} o {why},
   y el motor usa ese why como texto de rechazo. Las condiciones que dependen del
   texto impreso son TODAS las de "Play this card when/immediately after ...". */
function rollReactionAllowed(eff,pid,P){
  if(ROLL_KINDS.indexOf(eff.kind)<0)return{ok:false,why:'esta carta no responde a rodaderos'};
  if(P.reroll)return{ok:false,why:'la tirada ya se esta repitiendo'};
  if(eff.kind==='mistakenidentity'&&P.klass!=='assassination')
    return{ok:false,why:'solo se juega despues de un Assassination, y este rodadero no lo es'};
  if(eff.kind==='timewarp'&&!(P.success&&pid!==P.pid))
    return{ok:false,why:'solo tras una tirada exitosa de otro jugador'};
  if(eff.kind==='mothersmarch'&&!(P.success&&P.klass==='destroy'))
    return{ok:false,why:'solo tras un ataque a destruir exitoso'};
  if(eff.kind==='fnord'&&pid!==P.pid)
    return{ok:false,why:'solo reacciona a rodaderos que hiciste tu'};
  return{ok:true};
}

/* Abre la ventana. Devuelve true si la resolucion queda aplazada. */
function openRollWindow(rd){
  if(S.pendingRoll)return false;
  var P={label:rd.label,target:rd.target,klass:rd.klass,pid:rd.pid,
         roll:rd.roll,total:rd.total,success:!!rd.wasSuccess,
         mods:[],reroll:null,cancelled:null,responders:[],
         /* P1-027: THE SECOND BULLET (398) necesita saber de que ataque es este
          * rodadero para poder gastar las fichas de los grupos que YA Harran
          * participaron (`A.aids`). No sale en publicState(): la proyeccion es
          * campo a campo y lo ignora. */
         attack:rd.attack||null};
  /* Se listan los autores posibles (para que la UI sepa a quien preguntar), pero
     la ventana solo se abre si hay al menos uno (contrato P1-016: sin nadie que
     pueda reaccionar, la tirada se resuelve EN EL ACTO). */
  for(var p=0;p<S.players.length;p++){
    var h=S.players[p].hand;
    for(var i=0;i<h.length;i++){
      var k=(C.cards[h[i]]||{}).effect;
      if(k&&ROLL_KINDS.indexOf(k.kind)>=0&&rollReactionAllowed(k,p,P).ok)
        P.responders.push({pid:p,name:S.players[p].name,cardIdx:h[i],cardName:C.cards[h[i]].name});
    }
  }
  if(!P.responders.length)return false;
  S.pendingRoll=P;
  ROLL_CTX={finish:rd.finish};
  log(rd.label+': rodadero '+rd.roll+' sobre una fuerza de '+rd.total+
      (rd.wasSuccess?' (éxito)':' (fallo)')+' — VENTANA DE REACCION ABIERTA');
  return true;
}

/* P1-024 — Cierra la ventana: aplica, cancela o repite. */
function closePendingRoll(){
  var P=S.pendingRoll;
  if(!P)return null;
  S.pendingRoll=null;
  var ctx=ROLL_CTX;ROLL_CTX=null;
  /* Fase 3: una ventana sin contexto (inyectada a mano por un test, o cuyo
   * ataque ya no existe) no puede aplicar su efecto: se cierra en seco en vez
   * de reventar en `ctx.finish`. El contrato de resolvePendingRoll ya es
   * tolerante (no-op si no hay ventana); esto extiende la tolerancia al caso
   * sin contexto. */
  if(!ctx){
    log('VENTANA SIN CONTEXTO: '+P.label+' se aplica en seco (sin efecto)');
    return publicState();
  }
  var res;
  if(P.cancelled){
    log('CANCELADO: '+P.cancelled.cardName+' de '+P.cancelled.name+' — '+P.label+' falla automaticamente');
    res=ctx.finish(null,P.total,true,P.cancelled.cardName);
  }else if(P.reroll){
    var nt=P.total+(P.reroll.penalty||0);
    var r2=(nt<2)?null:roll2d6();
    log(P.reroll.cardName+' obliga a repetir la tirada'+
        (P.reroll.penalty?(' con penalizacion '+P.reroll.penalty):'')+': nueva fuerza ≤'+nt);
    res=ctx.finish(r2,nt,false,null);
    P.mods.push({card:P.reroll.cardName,kind:'reroll',penalty:P.reroll.penalty||0});
  }else{
    res=ctx.finish(P.roll,P.total,false,null);
  }
  if(res&&typeof res==='object'&&res.plot)S.lastResult=res;
  var outR=publicState();
  if(res&&typeof res==='object'&&res.plot)outR.lastPlotResult=res;
  return outR;
}

/* Cierre de la ventana desde fuera del motor (la UI y la IA). Igual que
   E.resolvePendingAttack: si no hay nada pendiente NO es un error. */
E.resolvePendingRoll=function(){
  if(!S.pendingRoll){
    var out0=publicState();
    out0.lastPlotResult={ok:false,reason:'No hay ningun rodadero pendiente'};
    return out0;
  }
  return closePendingRoll();
};

/* ================= P1-025/P1-026/P1-027 — la ventana de SUCESO =================
   Tercera familia de ventanas, y la que cierra el circulo de §38. Las otras dos
   ya existen: P1-016 (`S.pendingAttack`, el ataque esta declarado y los dados
   todavia no) y P1-024 (`S.pendingRoll`, los dados ya estan tirados). Esta
   tercera no mira dados ni ataques: mira SUCESOS DE CARTA — alguien robo una
   Plot, alguien descarto una Plot.

   Misma arquitectura, por el mismo motivo: `S` se serializa entero dentro de
   `publicState()`, asi que la parte no serializable (si la hubiera) va en una
   variable de modulo. Aqui no hace falta: el efecto de cerrar la ventana es
   "mover una carta del descarte a una mano", que es puro dato. Por eso esta
   ventana SI lleva su efecto dentro de `S.pendingEvent.data`.

   Y misma regla de apertura: la ventana solo se abre si ALGUIEN tiene una carta
   valida para ese suceso. Si nadie puede reaccionar, no hay ventana — porque una
   ventana que nadie puede cerrar es un atasco, y ya se pagaron dos de esos en
   §33 (por eso los Disasters no abren ventana de ataque). */
var EVENT_CTX=null;
/* L6 anade un tercer tipo de suceso: `autoTakeover` (210 Botched Contact y 359
   Sabotage). `eventReactionAllowed` RECHAZA por defecto todo kind que no este en
   esta lista, asi que un kind nuevo que responda a un suceso tiene que registrarse
   aqui o su rama nunca se alcanzaria (el mismo defecto de clase "el dato existe
   pero vive en otro sitio" que P1-026 y P1-031). 278 Hex y 259 Foiled! NO entran:
   no responden a un suceso abierto, se juegan directamente. */
var EVENT_KINDS=['stealing_the_plans','embezzlement','takeover_return','dup_payoff'];

/* ¿Esta carta sirve para este suceso, y la puede jugar este jugador? */
function eventReactionAllowed(eff,pid,ev){
  if(!eff||EVENT_KINDS.indexOf(eff.kind)<0)return {ok:false,why:'no es una carta de reaccion a un suceso'};
  /* Ni el que provoked el suceso ni ... nadie mas se auto-reacciona: "another
     player" en Embezzlement y "someone else" en Stealing the Plans. */
  if(pid===ev.byPid)return {ok:false,why:'el suceso lo provocaste tu'};
  if(ev.kind==='plotDrawn'){
    if(eff.kind!=='embezzlement')return {ok:false,why:'solo reacciona a que otro jugador robe una Plot'};
    if(ev.data&&ev.data.claimed)
      return {ok:false,why:'esa Plot ya fue reclamada'};
    /* "you must discard one other Plot card from your own hand": sin Plot que
       descartar no se puede jugar. Se comprueba AQUI y no al aplicar para que la
       UI pueda razonar y la ventana pueda seguir abierta para otro jugador. */
    var own=S.players[pid].hand.filter(function(ix){
      return C.cards[ix].type==='plot'&&ix!==(ev.data&&ev.data.cardIdx);});
    if(own.length<1)return {ok:false,why:'necesitas al menos una Plot en tu mano para descartar'};
    return {ok:true};
  }
  if(ev.kind==='plotDiscarded'){
    if(eff.kind!=='stealing_the_plans')return {ok:false,why:'solo reacciona a que otro jugador descarte una Plot'};
    if(ev.data&&ev.data.taken)return {ok:false,why:'ese descarte ya fue reclamado'};
    if(ev.data&&ev.data.cardIdx==null)return {ok:false,why:'no hay ninguna Plot que robar'};
    return {ok:true};
  }
  if(ev.kind==='dup_played'){
    if(eff.kind!=='dup_payoff')return {ok:false,why:'solo reacciona a que otro jugador juegue un duplicado'};
    if(ev.data&&ev.data.claimed)return {ok:false,why:'ese duplicado ya fue anulado'};
    return {ok:true};
  }
  if(ev.kind==='autoTakeover'){
    if(eff.kind!=='takeover_return')return {ok:false,why:'solo reacciona a que otro jugador haga un takeover automatico'};
    if(ev.data&&ev.data.returnedBy)return {ok:false,why:'ese takeover ya fue anulado'};
    /* L6 — el COSTE se comprueba AQUI, en seco, y se PAGA en el case: asi la
       ventana puede seguir abierta para otro jugador que si pueda pagarlo. Es el
       mismo criterio que el pago de Embezzlement ("necesitas al menos una Plot
       en tu mano"), y la razon de no cobrar aqui es la misma: comprobar NO es
       gastar, y si se gastara al abrir la ventana el primer jugador que pudiera
       responder se quedaria sinResources ajenos. */
    var plR=S.players[pid];
    if(eff.payAnyGroup){
      if(!firstUsableAid(pid,function(){return true;}))
        return {ok:false,why:'necesitas la accion de uno de tus grupos'};
      return {ok:true};
    }
    if(typeof eff.payPower==='number'){
      if(plR.illumTokens<1){
        var needR=eff.payPower,gotR=0,shR=false,okR=false;
        var alR=(ev.data&&ev.data.aligns)||[];
        walk(plR.structure,function(n){
          if(okR||n===plR.structure)return;
          if(!n.tokens||noTokensFlag(n))return;
          var ccR=card(n.cardId);if(!ccR)return;
          if(eff.payShareAlign){
            var naR=nodeAligns(n,ccR);
            for(var aiR=0;aiR<naR.length;aiR++)if(alR.indexOf(naR[aiR])>=0)shR=true;
          }
          gotR+=curPower(n);
          if(gotR>=needR)okR=true;
        });
        if(!okR||(eff.payShareAlign&&!shR))
          return {ok:false,why:'necesitas tu Illuminati o '+needR+' de Poder de grupos, uno de los cuales comparta alineacion con el grupo del takeover'};
      }
      return {ok:true};
    }
    return {ok:false,why:'el coste de esta carta no esta declarado'};
  }
  return {ok:false,why:'suceso desconocido'};
}

/* Abre la ventana si — y solo si — alguien puede reaccionar de verdad. */
function openEventWindow(ev){
  if(!ev||!ev.kind)return false;
  if(S.pendingEvent)return false;
  var P={
    kind:ev.kind,label:ev.label||'',byPid:ev.byPid,
    data:ev.data||{},
    responders:[]
  };
  for(var p=0;p<S.players.length;p++){
    var h=S.players[p].hand;
    for(var i=0;i<h.length;i++){
      var e=(C.cards[h[i]]||{}).effect;
      if(!e)continue;
      if(!eventReactionAllowed(e,p,P).ok)continue;
      P.responders.push({pid:p,name:S.players[p].name,cardIdx:h[i],cardName:C.cards[h[i]].name});
    }
  }
  if(!P.responders.length)return false;
  S.pendingEvent=P;
  log('VENTANA DE SUCESO ABIERTA: '+P.label);
  return true;
}

/* Unico punto por el que una Plot entra en la pila de descarte. Centralizarlo no
 * es estetica: STOLING THE PLANS (374) dice "immediately after someone else
 * discards a Plot card, whether or not they used it", y "whether or not they
 * used it" es justamente el segundo caso que antes no existia (P1-025: la Plot
 * USADA no llegaba nunca aqui). Con nueve `S.plotDiscard.push` distintos
 * repartidos por el motor, cualquier descarte nuevo se olvidaria de la ventana. */
function discardPlot(ix,byPid){
  S.plotDiscard.push(ix);
  var nm=(byPid>=0&&S.players[byPid])?S.players[byPid].name:'la mesa';
  openEventWindow({kind:'plotDiscarded',byPid:(byPid<0?-1:byPid),
    label:nm+' descarta '+card(ix).name,
    data:{cardIdx:ix,byName:nm}});
  return ix;
}
/* Cierra la ventana. A diferencia de las otras dos, aqui el efecto se aplica al
   RESPONDER y no al cerrar: cuando se cierra, la carta ya esta jugada y solo
   queda ejecutar lo que dijo. */
function closePendingEvent(){
  var P=S.pendingEvent;
  if(!P)return null;
  S.pendingEvent=null;
  var d=P.data,res=null;
  /* STOLING THE PLANS: la Plot ya esta en el descarte (la pusimos al
     descartarla), asi que el robo es un traslado de una pila a una mano. */
  if(d.taken!=null){
    var at=S.plotDiscard.indexOf(d.taken);
    if(at<0){
      log('La Plot que se iba a robar ya no esta en el descarte');
      res={ok:false,reason:'la Plot ya no estaba en el descarte'};
    }else{
      S.plotDiscard.splice(at,1);
      S.players[P.takenBy].hand.push(d.taken);
      log('STOLING THE PLANS: '+card(d.taken).name+' pasa del descarte a la mano de '+
          S.players[P.takenBy].name);
      res={ok:true,stolen:card(d.taken).name,by:S.players[P.takenBy].name};
    }
  }
  /* EMBEZZLEMENT: la Plot sigue en la mano de quien la robo; el efecto la saca
     de ahi y la pasa al jugador que respondio, que ademas descarta OTRA Plot
     suya. El nombre de quien la robaba se guardo al abrir la ventana, porque
     para cuando se cierra ya no la tiene y el indice ya no cuenta nada. */
  if(d.claimed!=null){
    var ixQ=d.claimed;
    /* `P.byPid` y no `data.byPid`: el indice de quien provoco el suceso vive en el
       pendingEvent, no en `data`, porque `data` es lo que se describe al cliente. */
    var hd=S.players[P.byPid].hand;
    var at2=hd.indexOf(ixQ);
    if(at2<0){
      log('EMBEZZLEMENT: la Plot ya no esta en la mano de '+d.byName);
      res={ok:false,reason:'la Plot ya no estaba en su mano'};
    }else{
      hd.splice(at2,1);
      S.players[P.claimedTo].hand.push(ixQ);
      log('EMBEZZLEMENT: '+card(ixQ).name+' deja de ser de '+d.byName+
          ' y pasa a '+S.players[P.claimedTo].name);
      var pay=d.payment!=null?d.payment:-1;
      var hp=S.players[P.claimedTo].hand;
      var at3=hp.indexOf(pay);
      if(at3<0){
        log('EMBEZZLEMENT: ya no hay Plot que descartar; la carta robada se devuelve');
S.players[P.byPid].hand.push(ixQ);
      /* P1-060 — rollback del EMBEZZLEMENT. `pop()` quitaba "la ultima carta de la
       * mano", que hoy ES `ixQ` solo por casualidad posicional: lo unico que se
       * empujo a esa mano fue la linea 2239. Es la MISMA clase que P1-059 (un
       * indice de mano asumido en lugar de la identidad) y el barrido §58 lo
       * dejo como la ultima fragilidad viva del patron. Si alguna vez se abre
       * una ventana de reaccion entre el push y el pop, `pop()` se llevaria una
       * carta DISTINTA y `ixQ` quedaria duplicada en dos manos. Por identidad. */
      var ixBack=S.players[P.claimedTo].hand.indexOf(ixQ);
      if(ixBack>=0)S.players[P.claimedTo].hand.splice(ixBack,1);
      res={ok:false,reason:'no quedo una Plot propia para descartar'};
      }else{
        hp.splice(at3,1);
        S.plotDiscard.push(pay);
        log(card(pay).name+' se descarta como pago de EMBEZZLEMENT');
        res={ok:true,stolen:card(ixQ).name,paid:card(pay).name};
      }
    }
  }
  /* L6 — 210 BOTCHED CONTACT / 359 SABOTAGE: el grupo vuelve a la mano de quien lo
     puso. Se busca el NODO (no el indice) porque `d.nodeUid` es lo unico que sigue
     siendo valido aunque el jugador haya movido cosas entre.medias; y se busca al
     CERRAR la ventana, que es cuando el grupo ya esta en la mesa. */
  if(d.returnedBy!=null){
    var ndR=findNode(d.nodeUid);
    if(!ndR){
      log('L6: el grupo del takeover ya no esta en la mesa');
      res={ok:false,reason:'el grupo ya no esta en juego'};
    }else{
      var pcR=card(ndR.cardId);
      var parR=findNodeThatHas(S.players[P.byPid].structure,d.nodeUid);
      detach(parR,d.nodeUid);clearL18Extra(ndR);
      S.players[P.byPid].hand.push(ndR.cardId);
      if(d.blocked)S.players[P.byPid].flags.autoTakeoverBlocked=true;
      log((d.blocked?'SABOTAGE: ':'BOTCHED CONTACT: ')+pcR.name+' vuelve a la mano de '+
          S.players[P.byPid].name+(d.blocked?' y no podra hacer otro takeover automatico este turno':' (puede elegir otra carta)'));
      res={ok:true,returned:pcR.name,to:S.players[P.byPid].name,blocked:!!d.blocked};
    }
  }
  var outE=publicState();
  outE.lastPlotResult=res||{ok:true,reason:'Suceso resuelto'};
  return outE;
}
/* Cierre desde fuera del motor (UI e IA). Igual que sus hermanas: si no hay nada
   pendiente NO es un error, para que un doble clic no tumbe la partida. */
E.resolvePendingEvent=function(){
  if(!S.pendingEvent){
    var outE0=publicState();
    outE0.lastPlotResult={ok:false,reason:'No hay ningun suceso pendiente'};
    return outE0;
  }
  return closePendingEvent();
};

E.resolveAttack=function(){
  if(!S.attack||S.attack.resolved)throw new Error('Sin ataque activo');
  var A=S.attack;
  var det=computeStrength(true);
  var immuneNote=det.notes.some(function(n){return n.indexOf('INMUNE')===0;});
  /* P1-024: la resolucion se parte en dos. settle() es el codigo de antes
     parametriado por (tirada, fuerza, cancelado) para que la ventana pueda
     invocarlo mas tarde sin duplicar la logica de exito/fracaso. */
  var settle=function(roll,total,forcedFail,byCard){
    det.total=total;
    det.roll=(roll==null?null:roll);
    var result;
    if(forcedFail)result='FALLO automático (cancelado por '+byCard+')';
    else if(total<2)result='auto-fail (fuerza '+total+' < 2)';
    else if(roll==null||roll===11||roll===12)result='FALLO automático (11-12 siempre fallan)';
    else if(roll<=total)result='ÉXITO';
    else result='fallo';
    A.det=det;A.resultText=result;
    S.lastResultText=(A.type==='control'?'CONTROLAR':'DESTRUIR')+' → '+result+
      (det.roll!=null?(' · tiraste '+det.roll+' · necesitabas ≤'+det.total):(' · fuerza '+det.total));    var defW3=findOwnerPid(A.targetUid);
    /* L34 — Angel's Feather: re-roll OBLIGATORIO ("The second roll counts").
     * (a) el grupo linkeado fallo un Attack to Control; (b) exito de cualquier
     * tipo contra un grupo Peaceful del dueno de un Angel. Una sola vez por ataque. */
    if(!A.angelRerolled&&!forcedFail&&roll!=null&&roll!==11&&roll!==12){
      var angA34=null,rrA34=(S.players[A.pid].resources||[]);
      for(var qA34=0;qA34<rrA34.length;qA34++){var rcA34=card(rrA34[qA34].cardId);if(rcA34&&rcA34.effect&&rcA34.effect.kind==='angel_reroll'&&rrA34[qA34].linkedTo===A.attackerUid){angA34=rrA34[qA34];break;}}
      var angD34=null;
      if(defW3!=null&&S.players[defW3]){var rrD34=(S.players[defW3].resources||[]);for(var qD34=0;qD34<rrD34.length;qD34++){var rcD34=card(rrD34[qD34].cardId);if(rcD34&&rcD34.effect&&rcD34.effect.kind==='angel_reroll'){angD34=rrD34[qD34];break;}}}
      var tnR34=findNode(A.targetUid);
      var tcR34=tnR34?card(tnR34.cardId):null;
      var reR34=null;
      if(angA34&&A.type==='control'&&roll>total)reR34='att';
      else if(angD34&&tnR34&&tcR34&&nodeAligns(tnR34,tcR34).some(function(aR34){return aR34==='peaceful';})&&roll<=total)reR34='def';
      if(reR34){
        A.angelRerolled=true;
        roll=roll2d6();
        det.roll=roll;
        if(roll===11||roll===12)result='FALLO automático (11-12 siempre fallan)';
        else if(roll<=total)result='ÉXITO';
        else result='fallo';
        A.resultText=result;
        log("Angel's Feather: el ataque se repite — la segunda tirada ("+roll+") cuenta");
      }
    }
    /* L34 — Read My Lips: exito (no Assassination: el gate lo marca) contra una
     * Personality propia -> el defensor decide si la carta convierte el exito en fallo. */
    if(result==='ÉXITO'&&!A.neutralTarget&&!A.handTarget&&defW3!=null&&S.players[defW3]&&roll!=null){
      var tnL34=findNode(A.targetUid);
      var tcL34=tnL34?card(tnL34.cardId):null;
      if(tnL34&&tcL34&&tcL34.subtype==='personality'&&!A.headJar){
        var hl34=S.players[defW3].hand;
        for(var z34=0;z34<hl34.length;z34++){
          var hc34=card(hl34[z34]);
          if(hc34&&hc34.effect&&hc34.effect.kind==='lips_undo'){
            var anL34=findNode(A.attackerUid);
            S.pendingLips={byPid:defW3,roll:roll,total:total,det:det,attackerName:anL34?card(anL34.cardId).name:'?',targetName:tcL34.name};
            log('Read My Lips: '+S.players[defW3].name+' puede anular el ataque exitoso (E.resolveLips(pid,use))');
            return publicState();
          }
        }
      }
    }
    /* L37 — 404 Cover-Up: "Play this card at any time a Secret group has been
       successfully attacked. That attack becomes a failure." Ventana copiada del
       patron pendingLips (P1-165). El Exposed!-nullify queda como laguna
       declarada (la exposicion vive en attrsRemoved y L16 ya la declaro). */
    if(result==='ÉXITO'&&!A.neutralTarget&&!A.handTarget&&A.targetUid){
      var tnC37=findNode(A.targetUid),tcC37=tnC37?card(tnC37.cardId):null;
      if(tnC37&&tcC37&&hasAttr(tcC37,'secret',tnC37)){
        for(var wC37=0;wC37<S.players.length;wC37++){
          if(wC37===A.pid)continue;
          var hhC37=S.players[wC37].hand,cov37=false;
          for(var zC37=0;zC37<hhC37.length;zC37++){var hcC37=card(hhC37[zC37]);if(hcC37&&hcC37.effect&&hcC37.effect.kind==='coverup_react'){cov37=true;break;}}
          if(cov37){
            var anC37=findNode(A.attackerUid);
            S.pendingCoverup={byPid:wC37,det:det,attackerName:anC37?card(anC37.cardId).name:'?',targetName:tcC37.name};
            log('Cover-Up: ventana abierta para '+S.players[wC37].name+' (E.resolveCoverup(pid,use))');
            return publicState();
          }
        }
      }
    }
    /* L34 — Death Mask: el grupo Magic linkeado puede entrar tras los dados
     * ("if it could have entered normally"). Solo abre la decision si su Poder
     * podria CAMBIAR el resultado (simplificacion declarada en plan.md SS84). */
    if(!S.pendingLips&&!S.pendingMask&&!forcedFail&&roll!=null&&roll!==11&&roll!==12&&!A.neutralTarget&&!A.handTarget){
      var mE34=null;
      for(var q34=0;q34<S.players.length&&!mE34;q34++){
        var rr34=S.players[q34].resources||[];
        for(var w34=0;w34<rr34.length;w34++){
          var rc34=card(rr34[w34].cardId);
          if(!(rc34&&rc34.effect&&rc34.effect.kind==='mask_join'))continue;
          var hs34=findNode(rr34[w34].linkedTo);
          if(!hs34||findOwnerPid(hs34.uid)!==q34)continue;
          if(!(hs34.tokens>=1)||noTokensFlag(hs34))continue;
          var pw34=curPower(hs34);
          if(pw34<=0)continue;
          var side34=(q34===A.pid)?'att':((q34===defW3)?'def':null);
          if(!side34)continue;
          if(side34==='att'&&roll>total&&roll<=total+pw34)mE34={pid:q34,side:'att',pw:pw34};
          else if(side34==='def'&&roll<=total&&roll>total-pw34)mE34={pid:q34,side:'def',pw:pw34};
          if(mE34)break;
        }
      }
      if(mE34){
        S.pendingMask={byPid:mE34.pid,side:mE34.side,pw:mE34.pw,roll:roll,total:total,det:det};
        log('Death Mask: '+S.players[mE34.pid].name+' puede unir a su grupo Magic ('+(mE34.side==='att'?'+':'-')+mE34.pw+' sobre el total '+total+') (E.maskJoin/E.maskPass)');
        return publicState();
      }
    }
    /* L53 Hooks: resultado del ataque. */
  (function(){
    var tn53=findNode(A.targetUid);
    if(!tn53||tn53.cardId==null)return;
    var tc53=card(tn53.cardId);
    var e53=tc53&&tc53.effect;
    var tf53=e53&&e53.tokenOnFail===true;
    if(!tf53&&e53&&e53.kind==="combo_bonus"&&e53.ga&&e53.ga.tokenOnFail===true)tf53=true;
    if(tf53&&result!=="ÉXITO"&&result!=="ÉXITO (11-12)"&&(tn53.tokens==null||tn53.tokens<1)){
      tn53.tokens=1;log("Ninjas: recupera su Action token tras el intento fallido");
    }
    if(result==="ÉXITO"&&A.type==="destroy"){
      var hitU=nodeAligns(tn53,tc53);
      if(hitU.indexOf("corporate")>=0||hitU.indexOf("straight")>=0||hitU.indexOf("government")>=0){
        var aidUN=false;
        var anA53=findNode(A.attackerUid);
        if(anA53&&anA53.cardId!=null){var acA53=card(anA53.cardId);if(acA53&&acA53.effect&&acA53.effect.kind==="undergroundnewspapers")aidUN=true;}
        if(!aidUN)A.aids.forEach(function(a53){
          if(aidUN)return;
          var an53=findNode(a53.uid);
          if(an53&&an53.cardId!=null){var ac53=card(an53.cardId);if(ac53&&ac53.effect&&ac53.effect.kind==="undergroundnewspapers")aidUN=true;}
        });
        if(aidUN){var ix53=drawFrom(S.plotDeck,S.plotDiscard,"plots");if(ix53!=null){S.players[A.pid].hand.push(ix53);log("Underground Newspapers: robas una Plot extra");}}
      }
    }
  })();
  applyAttackResult(A,det,result);
    /* L33 — hooks de destruccion-proteccion (Sucked no cuenta; WW3 y Necro si). */
    var anF=findNode(A.attackerUid);
    if(anF&&anF.destroyAfterAction){
      anF.destroyAfterAction=false;
      log(card(anF.cardId).name+' se apaga tras su accion x4: destruido (no cuenta para metas)');
      destroyGroup(A.pid,A.attackerUid,{noCountAsDestroyed:true});
    }
    var wwOn=S.players.some(function(qw){return (qw.goalCardsExposed||[]).indexOf('worldwarthree')>=0;});
    if(wwOn&&A.type==='destroy'){
      var acW2=anF?card(anF.cardId):null;
      var tnd2=findNode(A.targetUid);
      var tcW2=tnd2?card(tnd2.cardId):null;
      if(acW2&&tcW2&&hasAttr(acW2,'nation')&&hasAttr(tcW2,'nation')){
        if(roll!=null&&roll<=total&&!forcedFail){
          var gW2=drawFrom(S.plotDeck,S.plotDiscard,'plots');
          if(gW2!=null)S.players[A.pid].hand.push(gW2);
          anF.tokens=(anF.tokens||0)+1;
          log('World War Three: '+acW2.name+' vence — roba una Plot y gana una ficha de accion');
        }else if(roll!=null&&!forcedFail){
          var anW3=findNode(A.attackerUid);
          if(anW3){
            var defP=(defW3!=null?defW3:A.pid);
            log('World War Three: '+acW2.name+' cae en la invasion — cuenta para '+S.players[defP].name);
            destroyGroup(defP,A.attackerUid);
          }
        }
      }
    }
    if(roll!=null&&(roll===11||roll===12)){
      var anN=findNode(A.attackerUid);
      if(anN){
        var necO=null;
        S.players.forEach(function(qn,qi){if(necO==null&&qn.resources.some(function(rn){var cn=card(rn.cardId);return rn.linkedTo===A.attackerUid&&cn&&cn.effect&&cn.effect.kind==='necro_link';}))necO=qi;});
        if(necO!=null){log('Necronomicon: '+card(anN.cardId).name+' saca un '+roll+' — es destruido');destroyGroup(necO,A.attackerUid);}
      }
    }
    return publicState();
  };
  if(det.total<2)return settle(null,det.total,false,null);
  var r=roll2d6();S.lastRoll={d:r};
  /* L39 — 376 Eliza: "if that extra action ever results in a roll of 11 or
     12, Eliza has crashed. Discard this card and expose all your hidden Plot
     cards." Se comprueba en la tirada de cualquier accion del grupo enlazado
     que lleve ficha de Eliza este turno (bonusAction from='Eliza'). */
  if(r>=11&&S.attack&&S.attack.attackerUid){
    var ndE39b=findNode(S.attack.attackerUid);
    if(ndE39b&&Array.isArray(ndE39b.bonusAction)&&ndE39b.bonusAction.some(function(b39){return b39&&b39.from==='Eliza'&&b39.turn===S.turn;})){
      for(var qE39=0;qE39<S.players.length;qE39++){
        var rrE39=S.players[qE39].resources||[],hitE39=-1;
        for(var iE39=0;iE39<rrE39.length;iE39++){var rcE39=card(rrE39[iE39].cardId);if(rcE39&&rcE39.effect&&rcE39.effect.kind==='eliza_link'){hitE39=iE39;break;}}
        if(hitE39>=0){
          S.groupDiscard.push(rrE39[hitE39].cardId);
          S.players[qE39].resources.splice(hitE39,1);
          var hE39=S.players[qE39].hand||[];
          S.players[qE39].exposedPlots=S.players[qE39].exposedPlots||[];
          for(var jE39=hE39.length-1;jE39>=0;jE39--){var ccE39=card(hE39[jE39]);if(ccE39&&ccE39.type==='plot'&&S.players[qE39].exposedPlots.indexOf(ccE39.id)<0)S.players[qE39].exposedPlots.push(ccE39.id);}
          log('Eliza ha crasheado (11/12 en la accion extra): se descarta y se exponen los Plots ocultos de '+S.players[qE39].name);
          break;
        }
      }
    }
  }
  var lbl=(A.type==='control'?'Control':'Destrucción')+' de '+S.players[A.pid].name;
  if(openRollWindow({klass:A.type,label:lbl,target:attackTargetName(A),pid:A.pid,
                     roll:r,total:det.total,wasSuccess:(r!==11&&r!==12&&r<=det.total),
                     attack:A,
                     finish:function(rr,tt,ff,bc){return settle(rr,tt,ff,bc);}})){
    S.lastResultText=lbl+' → rodadero '+r+' sobre una fuerza de '+det.total+
                     ' · VENTANA DE REACCIÓN ABIERTA';
    return publicState();
  }
  return settle(r,det.total,false,null);
};

function applyAttackResult(A,det,resultText){
  var success=resultText.indexOf('ÉXITO')===0;
  var pid=A.pid;
  /* L37 — 398 The Holy Grail: "If the Grail's site is destroyed or Devastated
     by an attack, reveal the note. The attack becomes an automatic failure." */
  if(success&&A.type==='destroy'&&A.targetUid){
    for(var qGR=0;qGR<S.players.length;qGR++){
      var rrGR=S.players[qGR].resources||[],hitGR=false;
      for(var iGR=0;iGR<rrGR.length;iGR++){
        var rcGR=card(rrGR[iGR].cardId);
        if(rcGR&&rcGR.effect&&rcGR.effect.kind==='grail_note'&&rrGR[iGR].linkedTo===A.targetUid)hitGR=true;
      }
      if(hitGR){
        var gnGR=findNode(A.targetUid);
        success=false;resultText='FALLO (The Holy Grail)';
        log('The Holy Grail: el ataque contra '+(gnGR?card(gnGR.cardId).name:'?')+' se convierte en FALLO automatico');
        break;
      }
    }
  }
  if(A.neutralTarget){
    var naI=S.neutralArea.findIndex(function(n){return n.uid===A.neutralTarget;});
    if(naI<0){S.attack=null;log('El objetivo en el ÁREA NEUTRAL ya no está disponible — ataque cancelado');return;}
    var na=S.neutralArea[naI];
    if(success&&A.type==='control'){
      S.neutralArea.splice(naI,1);
      placeCapturedSubtree(pid,{uid:'n'+(S.uidCounter++),cardId:na.cardId,children:[]},A.attackerUid);
      log(card(na.cardId).name+' capturado desde el ÁREA NEUTRAL por '+S.players[pid].name);
    }else if(success&&A.type==='destroy'){
      S.neutralArea.splice(naI,1);S.groupDiscard.push(na.cardId);
      S.players[pid].destroyedByMe.push(na.cardId);
      log('Destruído en área neutral: '+card(na.cardId).name);
    }else{log(resultText+' — '+card(na.cardId).name+' permanece neutral');}
    S.attack=null;return;
  }
  if(A.handTarget){
    var ht=A.handTarget;
    var hc=C.cards[ht.idx];
    if(success){
      /* OBD + rulebook 598-600: exito => capturado y colocado en tu estructura en
         una flecha del atacante; sin hueco, descarte (rulebook 607-608). El grupo
         recien capturado NO recibe ficha de accion (rulebook 609-612). */
      removeFromHand(S.players[ht.owner],ht.idx);
      var capNode={uid:'h'+(S.uidCounter++),cardId:ht.idx,children:[]};
      placeCapturedSubtree(pid,capNode,A.attackerUid);
      log('¡'+S.players[pid].name+' toma CONTROL de '+hc.name+' desde su mano y lo coloca en su estructura!');
    }else{
      /* OBD "The Uncontrolled Area": "When any player tries to control a card from
         his hand and fails, that card goes into the uncontrolled, or neutral,
         area." Excepcion Adepts of Hermes (keepOnFailedControl) y The Bronze Head
         (bronze_keep): la carta vuelve/queda en la mano. Antes el motor la
         DESCARTABA y mandaba el exito al area neutral (al reves). */
      var keepFail=!!resEntryOf(pid,'bronze_keep')||!!(illuCard(pid)&&illuCard(pid).effect&&illuCard(pid).effect.keepOnFailedControl);
      if(keepFail){
        log(resultText+' — '+hc.name+' permanece en la mano ('+(resEntryOf(pid,'bronze_keep')?'The Bronze Head':'Adepts of Hermes')+')');
      }else{
        removeFromHand(S.players[pid],ht.idx);
        S.neutralArea.push({uid:'n'+(S.uidCounter++),cardId:ht.idx});
        log(resultText+' — '+hc.name+' falló el control desde la mano → va al ÁREA NEUTRAL');
      }
    }
    S.attack=null;return;
  }
  var tNode=findNode(A.targetUid);
  if(!tNode){S.attack=null;log('El grupo objetivo ya no existe (fue movido o destruido) — ataque cancelado');return;}
  var owner=A.targetPid;
  if(success&&A.type==='control'){
    var parent=findNodeThatHas(S.players[owner].structure,A.targetUid);
    detach(parent,A.targetUid);
    /* Rulebook 609-612: un grupo recien capturado NO recibe ficha (placeCapturedSubtree
       la pone a 0 en todo el subarbol; antes tNode.tokens=1 la regalaba). */
    /* L35 — 402 Flying Saucer: "It is captured or destroyed if he is". El recurso
       linkeado pasa al capturador junto con la Personality (antes de plantar el
       subarbol, cuando `owner` todavia es el dueno original). */
    S.players[owner].resources=S.players[owner].resources.filter(function(rFS){
      var rcFS=card(rFS.cardId);
      if(rcFS&&rcFS.effect&&rcFS.effect.kind==='saucer_def'&&rFS.linkedTo===A.targetUid){
        S.players[pid].resources.push(rFS);
        log('Flying Saucer capturado junto con su Personality');
        return false;
      }
      return true;
    });
    /* L35 — 051 Celebrity Spokesman: "The bonus is lost if either card is
       captured". Si la Personality capturada tenia floor del spokesman, se cae;
       si el ORGANO objetivo era el spokesman de otra Personality mia, esa
       Personality pierde el bonus tambien. */
    S.players.forEach(function(qSP){
      walk(qSP.structure,function(nSP){
        if(nSP.spokesmanOf===A.targetUid||nSP.uid===A.targetUid){delete nSP.powerFloor;delete nSP.spokesmanOf;}
      });
    });
    /* L37 — Grail/serum/soulburner al capturar. */
    S.players.forEach(function(qL37){
      qL37.resources=qL37.resources.filter(function(rL37){
        var rcL37=card(rL37.cardId);
        if(rcL37&&rcL37.effect&&rL37.linkedTo===A.targetUid){
          if(rcL37.effect.kind==='grail_note'){S.groupDiscard.push(rL37.cardId);log('The Holy Grail: su sitio fue capturado — el Grail desaparece');return false;}
          if(rcL37.effect.kind==='serum_link'){S.players[pid].resources.push(rL37);log('Immortality Serum capturado junto con su Personality');return false;}
        }
        return true;
      });
    });
    var hasSB37=S.players[A.targetPid].resources.some(function(rS37){var cS37=card(rS37.cardId);return cS37&&cS37.effect&&cS37.effect.kind==='soulburner_hook';});
    if(hasSB37&&S.plotDeck.length){
      S.players[A.targetPid].hand.push(S.plotDeck.pop());
      log('Soulburner: '+S.players[A.targetPid].name+' roba 1 Plot tras la captura (mazo compartido, opcion robar automatica)');
    }
    placeCapturedSubtree(pid,tNode,A.attackerUid);
    /* L38 — 393 Blitzkrieg: la captura queda marcada para el token del mismo turno. */
    S.lastCapture={pid:pid,uid:A.targetUid,turn:S.turn};
    log('¡'+S.players[pid].name+' toma CONTROL de '+card(tNode.cardId).name+' y todo su títere!');
  }else if(success&&A.type==='destroy'){        var jnH=(A.headJar&&findNode(A.headJar.nodeUid))?findNode(A.headJar.nodeUid):null;
        if(jnH&&A.headJar.pid===A.pid){
          jnH.jarred=true;jnH.assassinationBonus=10;A.headJar.applied=true;
          log('Head in a Jar: '+card(jnH.cardId).name+' sobrevive al golpe (sigue en juego, actua por telefono)');
        }else{
          /* L38 — 414 Bimbo at Eleven: disgracia permanente del objetivo. */
          if(A.disgraceMark){S.disgraced=S.disgraced||[];var tD38=card(tNode.cardId);if(tD38){S.disgraced.push(tD38.id);log('Bimbo at Eleven: '+tD38.name+' queda permanentemente DESHONRADO');}}
          destroyGroup(A.pid,A.targetUid,{attackerUid:A.attackerUid});
        }
  }else{
    /* L62 - Gun Lobby: si el objetivo es Conservativo/Violento propio y su dueno
     controla el Gun Lobby, roba una Plot (el resultado da igual). */
  (function(){
    if(!tNode||tNode.cardId==null)return;
    var tc62=card(tNode.cardId);
    var al62=nodeAligns(tNode,tc62);
    if(al62.indexOf('conservative')<0&&al62.indexOf('violent')<0)return;
    var hasG62=false;
    walk(S.players[owner].structure,function(g62){if(hasG62||g62.cardId==null)return;var gc62=card(g62.cardId);if(gc62&&gc62.effect&&gc62.effect.kind==='combo_bonus'&&gc62.effect.drawWhenAttacked)hasG62=true;});
    if(!hasG62)return;
    var ix62=drawFrom(S.plotDeck,S.plotDiscard,'plots');
    if(ix62!=null){S.players[owner].hand.push(ix62);log('Gun Lobby: robas una Plot por el ataque a '+tc62.name);}
  })();
  log(resultText+' — ataque de '+S.players[pid].name+' falló');
    if(A.type==='control'){
      var list=S.players[owner].immuneFrom[pid]||(S.players[owner].immuneFrom[pid]=[]);
      list.push(A.targetUid);
    }
  }
  /* L66 - Imelda Marcos: si saco 6, cae destruida y cuenta para el objetivo. */
  if(A.imeldaDoomed){
    A.imeldaDoomed=false;
    var atI66=findNode(A.attackerUid);
    if(atI66&&atI66.cardId!=null){
      var ownI66=findOwnerPid(atI66.uid);
      S.groupDiscard.push(atI66.cardId);
      S.players[pid].destroyedByMe.push(atI66.cardId);
      var parI66=ownI66>=0?findNodeThatHas(S.players[ownI66].structure,atI66.uid):null;
      if(parI66)detach(parI66,atI66.uid);
      log('Imelda Marcos: saco 6 y queda destruida (cuenta para '+S.players[pid].name+')');
    }
  }
  /* L69 - Center for Disease Control: "If the CDC makes a direct attack to
     destroy a Place, it can use biological warfare and get a +15 (!!) to its
     attack. If the attack fails, the CDC is automatically destroyed by the
     owner of the Place that it attacked."
     El +15 no se decide aqui: viaja como clausula `atk` (scope self, atkType
     destroy, vs subtype place) y la suma groupAttackBonus, asi que este bloque
     solo comprueba lo que la clausula ya qualifica —que el ataque es a destruir
     un Place y lo hace el atacante directo con bioRisk— y ejecuta la muerte.
     La destruccion la EJECUTA el dueno del Place, no el atacante: por eso
     destroyGroup va con byPid = dueno del objetivo, y la carta cuenta para SUS
     metas. Precedente de reposicion: destroyGroup() (no el detach a mano de
     Imelda), porque aqui no hay excepcion deGoals que saltarse. */
  if(!success&&A.type==='destroy'&&!A.neutralTarget&&!A.handTarget&&tNode&&tNode.cardId!=null){
    var atC69=findNode(A.attackerUid);
    var acC69=atC69?card(atC69.cardId):null;
    if(acC69&&bonusPart(acC69.effect,'bioRisk')&&card(tNode.cardId).subtype==='place'){
      var ownC69=findOwnerPid(A.targetUid);
      if(ownC69>=0){
        destroyGroup(ownC69,A.attackerUid);
        log(acC69.name+': la guerra biologica falla y '+S.players[ownC69].name+' (dueno del Place) la destruye');
      }
    }
  }
  S.attack=null;
  checkElimination();
  if(S.phase!=='gameover')checkVictory();
}

function placeCapturedSubtree(pid,node,attackerUid){
  /* Rulebook 609-612: los grupos recien capturados NO conservan fichas. */
  walk(node,function(x){ if(x.cardId!=null||x.children) x.tokens=0; });
  /* Rulebook 598-600: la flecha de entrada toca una flecha de salida del grupo
     que ataco; si no cabe ahi, cualquier flecha libre de la estructura.
     Rulebook 607-608: "New Groups that still cannot fit must be discarded!" */
  var targetUid=null;
  if(attackerUid){
    var atN=findNode(attackerUid);
    if(atN&&isOpenArrow(atN)) targetUid=attackerUid;
  }
  if(!targetUid){
    var arrows=openArrows(pid);
    if(arrows.length) targetUid=arrows[0];
  }
  if(targetUid){
    var pn=findInTree(S.players[pid].structure,targetUid);
    if(pn){ pn.children.push(node); S.players[pid].hadPuppet=true; return; }
  }
  var lost=[];
  walk(node,function(x){ if(x.cardId!=null) lost.push(x.cardId); });
  lost.forEach(function(ix){ S.groupDiscard.push(ix); });
  log('Sin flechas libres: '+lost.length+' grupo(s) nuevo(s) no caben y se descartan');
}
/* L20 (P1-120) - `opts.noCountAsDestroyed`. 408 Upheaval! imprime "These do not
   * count as destroyed for anyones victory conditions", asi que el grupo sale de la
   * mesa por la MISMA via que un destruido (tirteres a la mano, Plots linkeados al
   * mazo, Resources linkeados descartados, carta al descarte de Groups) pero SIN
   * escribir en los tres sitios donde vive la contabilidad de destruccion:
   *   (1) `byPid.destroyedByMe` - la cuenta de quien lo destruyo (la leen las metas
   *       de L15 `Destroy N <alineacion>`, el `destroy_reduce` de Servants of
   *       Cthulhu y el overlay retroactivo de 357);
   *   (2) `byPid.destroyedIlluminati` - la meta Fratricide;
   *   (3) el robo de Plot de Servants of Cthulhu ("whenever you DESTROY a group").
   * Se mete como opcion y no como funcion aparte para que retirar un grupo de la mesa
   * siga teniendo UN solo sitio: dos copias divergen (precedente P1-014 / P1-115).
   * Con `noCountAsDestroyed` los 3 caminos quedan intactos. */
function destroyGroup(byPid,targetUid,opts){
  var noCount=!!(opts&&opts.noCountAsDestroyed);
  var owner=findOwnerPid(targetUid);
  var root=S.players[owner].structure;
  var parent=findNodeThatHas(root,targetUid);
  var node=findNode(targetUid);
  /* L33 — 148 Texas: "If Texas is captured or destroyed, the Plot is lost." */
  if(node&&node.cachedPlot!=null){S.plotDiscard.push(node.cachedPlot);node.cachedPlot=null;log('la Plot escondida bajo '+card(node.cardId).name+' se pierde');}
  /* P1-009: Shangri-La — "You cannot destroy any groups except Violent ones and
     rival Illuminati." El bloqueo se evalúa ANTES de detach() para que un veto no
     deje la estructura a medio desmontar. */
  if(shangriLaBlocksDestroy(owner,node)){
    log('BLOQUEO Shangri-La: '+S.players[owner].name+' no puede destruir '+card(node.cardId).name+' (sólo grupos Violent y Illuminati rivales)');
    return false;
  }
  /* L37 — 392 Immortality Serum: "Now nothing can kill that Personality". */
  if(node&&node.serumImmortal){
    log(card(node.cardId).name+' es INMORTAL (Immortality Serum): la destruccion se anula');
    return false;
  }
  /* L44 — grupos indestructibles por su texto impreso ("This group may not be
     destroyed", Joggers; "This group cannot be destroyed", Local Police
     Departments). Mismo criterio de colocacion que serumImmortal: antes de
     detach para no dejar la estructura a medio desmontar. */
  if(node){
    var cN44=card(node.cardId);
    if(cN44&&cN44.effect&&cN44.effect.noDestroy===true){
      log(cN44.name+' no puede ser destruido: la destruccion se anula');
      return false;
    }
    if(cN44&&cN44.effect&&cN44.effect.noDestroyUnlessPower===true&&curPower(node)<=0){
      log(cN44.name+' no puede ser destruido sin Poder: la destruccion se anula');
      return false;
    }
  }
  /* L37 — serum en el subarbol: los Personalities immortal sobreviven y vuelven
     a su dueno con todo su titere. */
  (function rehomeSerum37(n37){
    (n37.children||[]).slice().forEach(function(k37){
      if(k37.serumImmortal){
        var o37=findOwnerPid(k37.uid),par37=findNodeThatHas(S.players[o37].structure,k37.uid);
        detach(par37,k37.uid);k37.tokens=1;placeCapturedSubtree(o37,k37);
        log(card(k37.cardId).name+' sobrevive (Immortality Serum) y vuelve a su dueno');
      } else rehomeSerum37(k37);
    });
  })(node);
  node=detach(parent,targetUid);clearL18Extra(node);
  /* L56 - Fiendish Fluoridators: al destruir un grupo que casa su `vs`, el
     dueno del efecto roba una Plot. Tras el detach para no tocar estructura
     a medio desmontar. */
  (function(){
    if(noCount||!node||node.cardId==null||byPid==null||byPid<0||byPid===owner)return;
    var cN56=card(node.cardId);
    var has56=false;
    var st56=S.players[byPid]?S.players[byPid].structure:null;
    if(st56)walk(st56,function(x56){
      if(has56||x56.cardId==null)return;
      var xc56=card(x56.cardId);
      var do56=xc56&&bonusPart(xc56.effect,'drawOnDestroy');
      if(do56&&(!do56.vs||vsMatchQ(do56.vs,node,cN56)))has56=true;
    });
    if(has56){
      var ix56=drawFrom(S.plotDeck,S.plotDiscard,'plots');
      if(ix56!=null){S.players[byPid].hand.push(ix56);log('Fiendish Fluoridators: robas una Plot por destruir '+cN56.name);}
    }
  })();
  /* L38 — 407 Annual Convention: un Place destruido abre su ventana este turno. */
  if((card(node.cardId)||{}).subtype==='place')S.lastPlaceDown={turn:S.turn,mode:'destroyed'};
  /* L37 — 396 Ark of the Covenant: "If that group is destroyed ... The group that
     destroyed it is also destroyed, unless it was an Illuminati. In that case,
     its owner must choose one group to lose. The destroyed enemy group counts
     for your Goals." */
  (function ark37(){
    for(var qA37=0;qA37<S.players.length;qA37++){
      var rrA37=S.players[qA37].resources||[];
      for(var iA37=0;iA37<rrA37.length;iA37++){
        var rcA37=card(rrA37[iA37].cardId);
        if(rcA37&&rcA37.effect&&rcA37.effect.kind==='ark_note'&&rrA37[iA37].linkedTo===targetUid){
          if(!noCount)S.players[qA37].destroyedByMe.push(node.cardId);
          log('Ark of the Covenant: se revela la nota — '+card(node.cardId).name+' cuenta para los Goals de '+S.players[qA37].name);
          var dstr37=(opts&&opts.attackerUid)?findNode(opts.attackerUid):null;
          if(dstr37){
            var dc37=card(dstr37.cardId);
            if(dc37&&dc37.type==='illuminati'){
              S.arkPenalty={pid:byPid,turn:S.turn};
              log('Ark of the Covenant: '+dc37.name+' debe elegir un grupo suyo para perder (barra pendiente)');
            }else if(!dstr37.serumImmortal){
              log('Ark of the Covenant: '+dc37.name+' es destruido en represalia');
              destroyGroup(byPid,dstr37.uid);
            }
          }
          return;
        }
      }
    }
  })();
  /* L37 — 406 Soulburner (destruccion) y 385 Hitler's Brain. */
  var hasSBD37=(S.players[owner]&&S.players[owner].resources||[]).some(function(rD37){var cD37=card(rD37.cardId);return cD37&&cD37.effect&&cD37.effect.kind==='soulburner_hook';});
  if(hasSBD37&&byPid!==owner&&S.plotDeck.length>=2){
    S.players[owner].hand.push(S.plotDeck.pop(),S.plotDeck.pop());
    log('Soulburner: '+S.players[owner].name+' roba 2 Plots tras la destruccion (mazo compartido, opcion robar automatica)');
  }
  var hasHB37=(byPid!=null&&S.players[byPid]&&S.players[byPid].resources||[]).some(function(rH37){var cH37=card(rH37.cardId);return cH37&&cH37.effect&&cH37.effect.kind==='brain_draw';});
  if(hasHB37&&S.plotDeck.length){
    S.players[byPid].hand.push(S.plotDeck.pop());
    log("Hitler's Brain: "+S.players[byPid].name+' roba 1 Plot extra (opcion robar automatica)');
  }
  var c=card(node.cardId);
  /* L44 — Media Sensation: "Destroying a Media Sensation does not count toward
     any Goal". El `noGoalOnDestroy` del dato excluye el push al contador. */
  if(!noCount&&!(c&&c.effect&&c.effect.noGoalOnDestroy))S.players[byPid].destroyedByMe.push(node.cardId);
  S.groupDiscard.push(node.cardId);  /* L33 — 324 Necronomicon: al caer el grupo anfitrion, el libro SE DESLINKEA
     (no se destruye con el). Va antes del filtro de recursos linkeados. */
  S.players.forEach(function(qn){qn.resources.forEach(function(rn){
    if(rn.linkedTo===targetUid){var cnD=card(rn.cardId);if(cnD&&cnD.effect&&cnD.effect.kind==='necro_link'){rn.linkedTo=null;log('Necronomicon: se deslinkea (el libro sobrevive)');}}
  });});

  /* linked resources destroyed */
  S.players[owner].resources=S.players[owner].resources.filter(function(r){
    if(r.linkedTo===targetUid){S.groupDiscard.push(r.cardId);S.lastDestroyedResource={cardId:r.cardId,uid:r.uid,pid:findOwnerPid(r.uid)};log('Recurso linkeado destruido');return false;}
    return true;
  });
  /* L35 — 051 Celebrity Spokesman: al destruirse cualquiera de los dos extremos
     (la Personality o el Organization anfitrion del bonus), el floor de Poder
     desaparece. Igual que en la captura: se limpia por nombre de anclaje. */
  S.players.forEach(function(qSP2){
    walk(qSP2.structure,function(nSP2){
      if(nSP2.spokesmanOf===targetUid||nSP2.uid===targetUid){delete nSP2.powerFloor;delete nSP2.spokesmanOf;}
    });
  });
  /* P1-013: un Plot linkeado a un grupo que sale de la mesa tambien se va, y
     el cambio que aplicaba desaparece con el grupo. Se recorre TODO el subarbol
     porque un link puede estar en un titer, no solo en el nodo destruido (igual
     que el filtro de recursos de arriba). */
  var lostUids={};lostUids[targetUid]=1;subtreeList(node).forEach(function(nd){lostUids[nd.uid]=1;});
  S.players[owner].linkedPlots=(S.players[owner].linkedPlots||[]).filter(function(lp){
    if(lostUids[lp.linkedTo]){
      discardPlot(lp.cardId,owner);
      log('Plot linkeado a un grupo destruido: '+card(lp.cardId).name+' vuelve al mazo de Plot cards');
      return false;
    }
    return true;
  });
  /* puppets lose tokens, return to owner's HAND.
     subtreeList() includes the node itself (walk visits the root first), so the
     destroyed group must be skipped here: it already went to groupDiscard above
     and re-adding it to the hand would duplicate the card. */
  subtreeList(node).forEach(function(nd){
    if(nd===node)return;
    nd.tokens=0;
    S.players[owner].hand.push(nd.cardId);
  });
  /* P1-010: "To destroy an Illuminati, you must remove its last puppet" — asi se
     contabiliza la meta Fratricide, que exige destruir dos Illuminati rivales. */
  if(!noCount&&S.players[owner].structure.children.length===0){
    var rec=S.players[byPid].destroyedIlluminati;
    if(rec.indexOf(owner)<0){
      rec.push(owner);
      log('Illuminati de '+S.players[owner].name+' destruido (ya no tiene títeres)');
    }
  }
  log(noCount?('DESCARTADO (no cuenta como destruido): '+c.name+'. Títeres vuelven a la mano de '+S.players[owner].name)
            :('DESTRUIDO: '+c.name+' (por '+S.players[byPid].name+'). Títeres vuelven a la mano de '+S.players[owner].name));
  /* P1-009: Servants of Cthulhu — "Draw a Plot card whenever you destroy a
     group!" El robo de Plot es interno (no consume la acción del turno), así que
     se replica el mismo drawFrom() que usa drawPlot() sin tocar flags.plotDrawn. */
  if(!noCount&&illuEff(byPid).drawPlotOnDestroy){
    var px=drawFrom(S.plotDeck,S.plotDiscard,'plots');
    if(px!=null){
      S.players[byPid].hand.push(px);
      log(card(px).name+' robada por Cthulhu al destruir '+c.name);
    }
  }
  return true;
}

/* ---------------- move group ---------------- */
E.moveGroup=function(pid,uid,newParentUid,payWith){
  requireOwnMain(pid);
  var node=findNode(uid);
  if(!node)throw new Error('Grupo inexistente');
  if(node.paralyzed)throw new Error('Paralizado no puede moverse');
  var oldOwner=findOwnerPid(uid);
  if(oldOwner!==pid)throw new Error('Solo puedes mover grupos de tu propia estructura');
  var oldParent=findNodeThatHas(S.players[oldOwner].structure,uid);
  var np=findNode(newParentUid);
  if(!np||findOwnerPid(newParentUid)!==pid)throw new Error('El destino debe pertenecer a tu estructura');
  if(findInTree(node,newParentUid))throw new Error('No puedes mover un grupo dentro de sí mismo');
  if(!isOpenArrow(np))throw new Error('Destino sin flecha libre');
  var payers=[uid,oldParent.uid,newParentUid];
  /* payWith is optional. When omitted (which is what the UI does) resolve a legal
     payer automatically instead of throwing: SPEC-RULES says moving a Group "cuesta
     1 acción" (an Illuminati action), so Illuminati tokens win; otherwise fall back
     to a group Action token, preferring the moved group itself. An explicit
     payWith is still validated strictly. */
  if(payWith===undefined||payWith===null){
    if(S.players[pid].illumTokens>=1)payWith='illum';
    else{
      /* pick a payer that ACTUALLY holds a token, in preference order */
      var cand=[uid,newParentUid,oldParent.uid], found=null;
      for(var ci=0;ci<cand.length;ci++){
        if(cand.indexOf(cand[ci])!==ci)continue;
        var cn=findNode(cand[ci]);
        if(cn&&cn.tokens>=1){found=cand[ci];break;}
      }
      if(found)payWith=found;
      else throw new Error('Mover un grupo cuesta 1 acción Illuminati o 1 Action token: no tienes ninguna disponible');
    }
  }
  if(payers.indexOf(payWith)<0&&payWith!=='illum')throw new Error('Pago inválido (grupo movido/maestro viejo/nuevo o acción Illuminati)');
  if(payWith==='illum'){
    if(S.players[pid].illumTokens<1)throw new Error('Sin acciones Illuminati');
    S.players[pid].illumTokens--;
  }else{
    spendGroupToken(pid,payWith);
  }
  detach(oldParent,uid);
  np.children.push(node);
  log(S.players[pid].name+' mueve '+card(node.cardId).name+' a nueva posición');
  return publicState();
};

/* P1-009: Bermuda Triangle — "You may reorganize your groups freely at the end
   of your turn." Es una reorganization GRATUITA: reutiliza detach()+push() de
   moveGroup pero sin exigir acción (no hay token que gastar) y sin exigir que el
   destino conserve una flecha libre más allá de lo razonable. Se modela como una
   lista de movimientos atómicos: si uno falla, los anteriores ya aplicados se
   conservan (el estado nunca queda a medio desmontar porque detach() se llama
   sólo tras validar TODOS los movimientos).
   L19 (P1-115): el CUERPO de esta función se extrajo a applyStructureMoves() para
   que 354 Reorganization (kind 'structure_reorg') use EXACTAMENTE la misma
   validación y el mismo desmontaje, en vez de una segunda copia que pueda
   divergir. Precedente: P1-014 centralizó enforceGoalHandLimit exactamente por
   esto (dos copias del mismo código divergieron y el bug se coló). El
   comportamiento de E.organize NO cambia: mismo orden de validación, mismos
   mensajes de error, mismos cortes.
   El único parámetro nuevo es `prefix`, que es el nombre de la carta en el mensaje
   de "indica al menos un movimiento": E.organize no tiene carta (es un poder de
   facción) y 354 sí, así que el mensaje tiene que nombrar la carta. */
function applyStructureMoves(pid,moves,prefix){
  if(!Array.isArray(moves)||!moves.length)throw new Error(prefix+': indica al menos un movimiento');
  /* validar TODO antes de tocar nada */
  moves.forEach(function(mv){
    var node=findNode(mv.uid);
    if(!node)throw new Error('Grupo inexistente: '+mv.uid);
    if(findOwnerPid(mv.uid)!==pid)throw new Error('Sólo puedes reorganizar tus propios grupos');
    if(node.paralyzed)throw new Error('Un grupo paralizado no puede moverse');
    var np=findNode(mv.newParentUid);
    if(!np)throw new Error('Destino inexistente');
    if(findOwnerPid(mv.newParentUid)!==pid)throw new Error('El destino debe estar en tu estructura');
    if(isCyclic(mv.uid,mv.newParentUid))throw new Error('No puedes mover un grupo dentro de sí mismo');
    if(depthUnder(mv.newParentUid)+subtreeList(node).length>MAX_DEPTH)throw new Error('La reorganización excede la profundidad máxima');
  });
  moves.forEach(function(mv){
    var node=findNode(mv.uid);
    var oldParent=findNodeThatHas(S.players[pid].structure,mv.uid);
    var np=findNode(mv.newParentUid);
    detach(oldParent,mv.uid);
    np.children.push(node);
  });
}
E.organize=function(pid,moves){
  requireOwnMain(pid);
  if(!illuEff(pid).organizeAtEndOfTurn)
    throw new Error('Tu facción no puede reorganizar la estructura');
  applyStructureMoves(pid,moves,'Reorganización');
  log(S.players[pid].name+' reorganiza su estructura ('+moves.length+' movimiento/s)');
  return publicState();
};
/* Un movimiento es cíclico si el destino está dentro del subárbol que se mueve. */
function isCyclic(uid,newParentUid){
  if(uid===newParentUid)return true;
  var found=false;
  var node=findNode(uid);
  if(node)subtreeList(node).forEach(function(nd){if(nd.uid===newParentUid)found=true;});
  return found;
}
/* Profundidad disponible por debajo de un nodo (0 = el propio nodo). */
function depthUnder(uid){
  var best=0;
  walk(findNode(uid),function(nd){var d=depthOf(findNode(uid),nd.uid);if(d>best)best=d;});
  return best;
}
var MAX_DEPTH=10;

/* ================= PLOT INSTANT ATTACKS (P1-007) =================
   Assassination y Disaster NO son efectos automáticos: el texto dice
   "This is an Instant Attack to Destroy any Personality/Place ... Its Power is N".
   Se tiran 2d6, se compara el Poder del Plot contra el Poder actual del objetivo
   (más defensa, posición y apoyos) y sólo devasta/destruye si el ataque tiene éxito. */
function attrList(c){
  var a=c&&c.attributes;
  if(!a)return [];
  if(Array.isArray(a))return a;
  return String(a).split(/[,;/|]/).map(function(s){return s.trim();}).filter(Boolean);
}
/* P1-017: 3er parametro opcional `node`. Cuando se pasa, se consultan los
   atributos AÑADIDOS a ese grupo concreto (nodeAttrs) y no solo los impresos en
   la carta. Existe porque "Media Connections" (310) dice literalmente "The group
   of your choice BECOMES a Media group": sin almacenamiento a nivel de nodo ese
   cambio seria invisible. Se mantiene opcional para no romper las llamadas
   existentes hasAttr(carta, attr) donde no hay nodo (p.ej. un objetivo en la mano
   del rival, que todavia no esta en juego). */
function hasAttr(c,attr,node){
  if(!attr)return false;
  var t=String(attr).toLowerCase();
  /* P1-127: sin este return false TEMPRANO la perdida de atributo no tendria efecto:
   * la carta sigue IMPRIMIENDO el atributo, asi que el fallback de abajo (la lista
   * impresa de la carta) lo devolveria como presente y 253 Exposed! no haria nada.
   * El nodo manda sobre la carta. */
  if(node&&Array.isArray(node.attrsRemoved)){
    for(var rm=0;rm<node.attrsRemoved.length;rm++){
      if(String(node.attrsRemoved[rm]).toLowerCase()!==t)continue;
      var readd=false;
      if(node&&Array.isArray(node.attrsAdded))
        for(var ra=0;ra<node.attrsAdded.length;ra++)
          if(String(node.attrsAdded[ra]).toLowerCase()===t){readd=true;break;}
      if(!readd)return false;
    }
  }
  if(node&&nodeAttrs(node,c).some(function(a){return String(a).toLowerCase()===t;}))return true;
  return attrList(c).some(function(a){return String(a).toLowerCase()===t;});
}
/* P1-055 — unica lectura del atributo que backs "debes gastar la acción de un grupo
 * tuyo con el atributo X". Existian DOS campos casi identicos con consumidores
 * separados: `requireActionFromAttr` (gate generico en computeStrength y
 * turn_start_block) y `requiresActionFromAttr` (res_nullify, attack_boost,
 * force_discard_exposed). Cinco cartas declaraban uno y su kind leia el otro sin
 * que nada lo comprobara: el coste se volvia gratis EN SILENCIO, que es la clase
 * exacta de P1-054. Ahora los datos declaran solo la forma canonica
 * (`requireActionFromAttr`, que es la que usa gen_cards.js y su guard
 * ACTION_COST_KINDS) y TODOS los gates leen por aqui. El alias se acepta a proposito:
 * si alguien reintroduce la ortografia retirada, el coste se cobra igual de duro y
 * el generador se niega a emitir el catálogo, en vez de dejar pasar una carta gratis.
 * El atributo se lee SIEMPRE en el plano de ATRIBUTOS via hasAttr — nunca en
 * `.alignments` (P1-018). */
function actionCostAttr(eff){
  return (eff&&(eff.requireActionFromAttr||eff.requiresActionFromAttr))||null;
}
/* P1-018 (encontrado por el gate test_fase4_cards.js, no por una prueba que
   fallara) — el campo `mayAddPowerFromAligns` miente en dos cartas.
   "Poison" (338) declara ['criminal','magic'] y "Withering Curse" (416) declara
   ['magic']. Sus textos impresos dicen, literalmente: "One *Magic* group may use
   its action to add its Power to this attack". En este juego `magic` NO es una
   ideologia: es un ATRIBUTO (§26.4). Hay 9 grupos con el atributo magic (Druids,
   Ninjas, Reformed Church of Satan, Rosicrucians, Stonehenge, Templars, Vampires,
   Voudonistas, W.I.T.C.H.) y CERO grupos con la alineacion magic. Como esta
   funcion solo miraba `c.alignments`, la clausula "un grupo *Magic* puede sumar su
   Poder" era CODIGO MUERTO en esas dos cartas: el jugador nunca podia usarla.
   Es la tercera aparicion de la misma clase de defecto (la palabra impresa es
   real, pero el dato vive en otro campo): las dos anteriores fueron los AND/OR de
   bonusTargetMatches y doubleQualifies.
   El texto de la carta es la autoridad y dice "Magic group", asi que aqui se
   comprueban LAS DOS listas: las 10 ideologias y los atributos del vocabulario
   oficial. Un nombre que no sea ninguna de las dos sigue sin coincidencia, que es
   el comportamiento correcto. */
function hasAnyAlign(c,list,node){
  if(!Array.isArray(list)||!list.length)return false;
  var al=nodeAligns(node,c);
  for(var i=0;i<al.length;i++)if(list.indexOf(al[i])>=0)return true;
  var at=nodeAttrs(node,c);
  for(var j=0;j<at.length;j++)if(list.indexOf(at[j])>=0)return true;
  return false;
}
/* El array `power` del Plot ordena entradas; la última sin condición es el default. */
function plotPowerFor(eff,tc,fallback,node){
  var list=(eff&&Array.isArray(eff.power)&&eff.power.length)?eff.power:null;
  if(!list)return fallback;
  for(var i=0;i<list.length;i++){
    var e=list[i]||{};
    var okAttr=!e.ifAttr||hasAttr(tc,e.ifAttr,node);
    /* P1-020: la comparación por NOMBRE era sensible a mayúsculas y estaba
       MUERTA. El dato guarda los nombres como identificadores normalizados en
       minúsculas (la convención de todo el dataset: 'japan', 'california',
       'robotseamonsters'), mientras que card().name conserva las mayúsculas del
       impreso ('Japan', 'California'). `ifNames.indexOf('Japan')` sobre
       ['japan','california'] devuelve siempre -1, así que la entrada nunca
       ganaba y el motor caía a la siguiente rama.
       MEDIDO con una sonda sobre el mazo real: 'Atomic Monster' devolvía
       power=20 contra Japan y power=16 contra California, cuando su texto
       impreso dice "Its Power is 16 against a Huge Place, 20 against any other
       Place, BUT 24 AGAINST JAPAN OR CALIFORNIA". Es decir, la única carta del
       mazo con ifNames perdía su cláusula más fuerte — y Japan y California
       son además 'huge', así que el error no era inocuo: recibían 16 en lugar
       de 24, la mitad.
       La comparación se normaliza en ambos lados para que sea indifferent a la
       convención que se use al escribir el dato. Es la 4a aparición de la
       clase "la palabra impresa es real pero el dato vive en otra forma"
       (tras los AND/OR de bonusTargetMatches y doubleQualifies, y el magic-vs-
       alignments de hasAnyAlign). */
    var okName=true;
    if(e.ifNames){
      okName=false;
      var tn=String(tc.name||'').toLowerCase();
      for(var q=0;q<e.ifNames.length;q++){
        if(String(e.ifNames[q]).toLowerCase()===tn){okName=true;break;}
      }
    }
    if(okAttr&&okName&&typeof e.value==='number')return e.value;
  }
  for(var j=list.length-1;j>=0;j--){
    if(typeof (list[j]||{}).value==='number')return list[j].value;
  }
  return fallback;
}
/* Primer grupo jugable de una estructura (tokens > 0, no paralizado/zapeado/devastado). */
function firstUsableAid(pid,filter){
  if(pid<0||pid>=S.players.length)return null;
  var root=S.players[pid].structure;
  var found=null;
  walk(root,function(n){
    if(found||n===root)return;
    /* `noTokensFlag` NO incluye "no tiene fichas": los dos repartidores de
       fichas (TOKEN-GIFT y el de E.beginTurn) lo consultan justamente para
       DARLAS, asi que el predicado es solo "no puede tenerlas". Aqui, que se
       busca un grupo que GASTE una ficha, el "sin ficha" sigue siendo
       obligatorio y va delante. */
    if(!n.tokens||noTokensFlag(n))return;
    var c=card(n.cardId);
    if(!c)return;
    if(!filter||filter(c,n))found=n;
  });
  return found;
}
/* Resuelve un Instant Attack de Plot. Devuelve un resultado trazable. */
/* P1-016 — VENTANA DE REACCION, fase 1: ANUNCIAR.
   REGLA OFICIAL, inwo_rules_extracted.txt:924-931 (p. 15): "The window of
   opportunity is AFTER MAKING THE ATTEMPT IS ANNOUNCED, BUT BEFORE THE DICE ARE
   ROLLED - or the effect is resolved." Antes esta funcion hacia TODO en una sola
   llamada: validaba, gastaba los costes, tiraba los dados y destruia, sin dejar
   ningun momento en el que otro jugador pudiera reaccionar. Por eso las cartas de
   cancelacion (Bodyguard, Talisman) no tenian donde encajar.
   Aqui se hace todo lo que ocurre ANTES del rodadero, y se devuelve un objeto de
   anuncio. Las fichas se gastan AQUI a proposito: la misma regla dice que lo
   cancelado "has no effect (except to discard the cards and actions spent on it)",
   es decir, el coste se paga aunque la accion se cancele. Gastarlas despues
   permitiria que un jugador cancelara y conservase su ficha, lo cual seria
   inventarse una regla. */
function announcePlotInstantAttack(pid,pc,tUid,opts){
  opts=opts||{};
  var eff=pc.effect||{};
  var nd=findNode(tUid);
  if(!nd)throw new Error('Objetivo inexistente');
  var tc=card(nd.cardId);
  if(eff.target&&tc.subtype!==eff.target)
    throw new Error(pc.name+' solo se usa sobre '+(eff.target==='place'?'Lugares (Place)':'Personalities (Personality)'));
  if(eff.requireAttr&&!hasAttr(tc,eff.requireAttr,nd))
    throw new Error(pc.name+' requiere un objetivo con el atributo '+eff.requireAttr);
  if(eff.rejectAttr&&hasAttr(tc,eff.rejectAttr,nd))
    throw new Error(pc.name+' no afecta objetivos con el atributo '+eff.rejectAttr);

  /* P1-017: `nd` (el nodo objetivo) se propaga para que eligen la rama de Poder
     y el bonus del Illuminati se evaluen contra el grupo concreto. */
  var power=plotPowerFor(eff,tc,10,nd);
  var notes=[];
  /* P1-009: Servants of Cthulhu — "+4 on any attempt to destroy, EVEN WITH
     DISASTERS AND ASSASSINATIONS" (efecto.anyDestroy, incluye instant:true), y
     Adepts of Hermes — "+6 on any attempt to control or destroy a Magic group".
     Los Instant Attacks NO pasan por computeStrength(), así que el bonus se
     aplica aquí directamente sobre el Poder del Plot. */
  var ibPlot=illuAttackBonus(pid,'destroy',nd,tc);
  if(ibPlot){power+=ibPlot;notes.push('+'+ibPlot+' por '+illuCard(pid).name);}
  /* L44: los bonos de grupo (atk_bonus) aplican tambien a los Instant Attacks.
     Dos lecturas: la generica de "attempt to destroy" y la especifica del kind
     (Assassination/Disaster), para textos como "+2 on any Assassination attempt"
     (Joggers). NOTA: un atkType:'destroy' casa en ambos. */
  var gAB44a=groupAttackBonus(pid,null,null,'destroy',nd,tc,notes,true);
  if(gAB44a)power+=gAB44a;
  if(eff.kind==='assassination'||eff.kind==='disaster'){
    var gAB44b=groupAttackBonus(pid,null,null,eff.kind,nd,tc,notes,true);
    if(gAB44b)power+=gAB44b;
  }

  var needActAttr=actionCostAttr(eff);
  if(needActAttr){
    var an=opts.aidUid?findNode(opts.aidUid):null;
    if(opts.aidUid&&(!an||findOwnerPid(opts.aidUid)!==pid))
      throw new Error('El grupo que aporta la acción debe ser tuyo');
    if(!an)an=firstUsableAid(pid,function(c,n){return hasAttr(c,needActAttr,n);});
    if(!an)throw new Error(pc.name+' necesita un grupo tuyo con acción de tipo '+needActAttr);
    var ac=card(an.cardId);
    spendGroupToken(pid,an.uid);
    if(eff.addSummonerPower){var ap=curPower(an);power+=ap;notes.push('+'+ap+' de '+ac.name);}
    else notes.push('acción de '+ac.name+' usada');
  }else if(eff.mayAddPowerFromAligns){
    var mn=opts.aidUid?findNode(opts.aidUid):null;
    if(opts.aidUid&&(!mn||findOwnerPid(opts.aidUid)!==pid))
      throw new Error('El grupo que aporta la acción debe ser tuyo');
    if(!mn)mn=firstUsableAid(pid,function(c,n){return hasAnyAlign(c,eff.mayAddPowerFromAligns,n);});
    if(mn){spendGroupToken(pid,mn.uid);var mp=curPower(mn);power+=mp;notes.push('+'+mp+' de '+card(mn.cardId).name);}
  }

  var victim=findOwnerPid(tUid);
  /* P1-011 — REGLA OFICIAL, inwo_rules_extracted.txt:683-685: "While a Place is
     Devastated, its Power is halved (round down) against any Attack to Destroy."
     Los Plots `disaster` y `assassination` son Instant Attacks to Destroy, así que
     el objetivo devastado defiende con la mitad de su Poder (redondeada hacia
     abajo). defenderPower() centraliza la regla y no la aplica a los ataques de
     control, que siguen restando Resistencia. */
  var defPower=defenderPower(nd,true);
  /* P1-016: la proteccion permanente de Bodyguard/Talisman. Un Assassination ES
     un "Attempt to Destroy", asi que entra el +6 del Bodyguard; y el Talisman
     añade su +10 SOLO aqui, porque su texto distingue "any further attack to
     destroy" (+2) de "any further Assassination" (+10). */
  var pgI=destroyDefenseBonus(nd,eff.kind==='assassination');
  if(pgI){defPower+=pgI;notes.push('+'+pgI+' de proteccion permanente ('+pc.name+')');}
  /* L13 - 244 Earth Magic deja constancia en el registro de que la restriccion esta
   * activa, para que el jugador vea POR QUE un grupo no se opuso al Disaster. */
  if(nd.magicMayOppose&&eff.victimMayBeAided&&victim>=0)
    notes.push('solo los grupos '+nd.magicMayOppose.attr+' pueden oponerse ('+(nd.magicMayOppose.byCard!=null?card(nd.magicMayOppose.byCard).name:'la carta que lo restringe')+')');
  if(eff.victimMayBeAided&&victim>=0){
    var vn=firstUsableAid(victim,nd.magicMayOppose?function(cc,nn){return hasAttr(cc,nd.magicMayOppose.attr,nn);}:null);
    if(vn){spendGroupToken(victim,vn.uid);var vp=curPower(vn);defPower+=vp;notes.push(card(vn.cardId).name+' se defiende (+'+vp+')');}
  }
  /* P1-009: Shangri-La — "+5 to defend against ANY attack". Los Instant Attacks
     también cuentan como ataque. */
  var sdb=victim>=0?illuDefenseBonus(victim):0;
  if(sdb){defPower+=sdb;notes.push('+'+sdb+' de defensa de '+illuCard(victim).name);}

  var pos=(victim>=0)?positionBonus(victim,tUid):0;
  /* L13 - 188 Air Magic: "The Power of the Place is tripled for this one defense".
   * El x3 se aplica a defPower, NO a curPower: por eso no afecta ni a las metas
   * (countsForGoals) ni al Poder del grupo para nada que no sea esta defensa, que es
   * exactamente lo que dice el impreso. Las excepciones se comparan contra el NOMBRE
   * del Disaster normalizado (misma forma que el filtro de altUse.targetNames,
   * L4252-4254, y por el mismo motivo P1-020: el dataset no guarda nombres legibles
   * para esas dos cartas, solo su clave). Si el Place tiene el flag pero el Disaster
   * es de la lista, NO se multiplica y se dice por que en el registro. */
  if(nd.defenseTripled){
    var tpk=String(pc.name).toLowerCase().replace(/[^a-z0-9]/g,'');
    var tex=nd.defenseTripled.except||[];
    var tnm=nd.defenseTripled.byCard!=null?card(nd.defenseTripled.byCard).name:'Air Magic';
    if(tex.indexOf(tpk)>=0){
      notes.push(tnm+' NO protege de '+pc.name+': el impreso excluye ese Disaster');
    }else{
      defPower=defPower*3;
      notes.push('defensa x3 por '+tnm+' (Poder de defensa de '+tc.name+': '+defPower+')');
    }
  }
  /* L13 - 245 Earthquake Projector: "increase the Power of any Attack to Destroy a
   * Place, or of any Disaster card, by 2". Se suma al PODER DEL ATAQUE (power), no a la
   * defensa, y solo si el device se ha USADO este turno (usedThisTurn, que lo
   * resetea E.beginTurn). El alcance es GLOBAL mientras el device este en juego porque
   * el impreso no dice "your": por eso recorre los Resources de TODOS los jugadores y
   * no solo los del que anuncia el ataque. */
  for(var qB=0;qB<S.players.length;qB++){
    var rsB=S.players[qB].resources||[];
    for(var rB=0;rB<rsB.length;rB++){
      var eB=rsB[rB];
      if(!eB.usedThisTurn||!eB.action||eB.action.kind!=='disaster_defence'||eB.action.mode!=='boost_attack')continue;
      var bE=card(eB.cardId).effect||{};
      var bv=typeof bE.boostValue==='number'?bE.boostValue:2;
      power+=bv;
      notes.push('+'+bv+' de '+card(eB.cardId).name+' (usado este turno)');
    }
  }
  var str=power-defPower-pos;
  return {pid:pid,cardIdx:pc.idx,cardName:pc.name,tUid:tUid,nd:nd,tc:tc,eff:eff,
          victim:victim,power:power,defPower:defPower,pos:pos,str:str,
          notes:notes.slice()};
}

/* P1-024 — VENTANA DE RODADERO, fase 1: tirar y comprobar si alguien responde.
   Antes esta funcion rollaba y resolvia en el mismo acto. Ahora tira, y si hay
   una carta de rodadero que de verdad pueda usarse, deja la resolucion aplazada
   en S.pendingRoll y devuelve un resultado "pendiente". El cuerpo de reglas no
   cambia: solo se separa en dos mitades, igual que P1-016 separo el anuncio. */
function applyPlotInstantAttack(ann){
  var pc=card(ann.cardIdx),eff=ann.eff,tc=ann.tc;
  var str=ann.str;
  /* L67 - disasterResist: "+N a resistir cualquier Disaster" de los grupos del
     DUENO del objetivo. BLINDAJE: el nodo puede no estar ya en la estructura;
     try/catch + guardas para que un fallo aqui nunca cancele el ataque. */
  (function(){
    try{
      if(eff.kind!=='disaster'||!ann.nd||ann.nd.uid==null)return;
      var owD67=findOwnerPid(ann.nd.uid);
      if(owD67<0||!S.players[owD67]||!S.players[owD67].structure)return;
      walk(S.players[owD67].structure,function(gD67){
        if(gD67.cardId==null)return;
        var gcD67=card(gD67.cardId);
        var drD67=gcD67&&bonusPart(gcD67.effect,'disasterResist');
        if(drD67&&(!drD67.onlyPlaces||(ann.tc&&ann.tc.subtype==='place'))){
          var vD67=Number(drD67.value)||0;
          if(vD67){str+=vD67;ann.notes.push(gcD67.name+': +'+vD67+' a resistir el Disaster');}
        }
      });
    }catch(eD67){}
  })();

  /* L74 - Moonbase / L70 - Orbit One: "<carta> is not affected by any Disaster cards
     except ...". Se comprueba SOLO el nodo objetivo (antes se recorria toda la
     estructura del dueno, lo que hacia inmunes a TODOS sus grupos si tenia
     Moonbase: bug corregido en el lote C). Las cartas de la familia declaran
     `disasterImmune: { except: [ids] }`. */
  (function(){
    try{
      if(eff.kind!=='disaster'||!ann.nd||ann.nd.cardId==null)return;
      var gcM74=card(ann.nd.cardId);
      var diM74=gcM74&&bonusPart(gcM74.effect,'disasterImmune');
      if(!diM74)return;
      var exM74=diM74.except||[];
      if(exM74.indexOf(pc.id)<0){ str=0; ann.notes.push(gcM74.name+': inmune al Disaster '+pc.name); }
    }catch(eM74){}
  })();
  var res={strength:str,power:ann.power,defense:ann.defPower,target:tc.name,plot:pc.name};
  res.notes=ann.notes.slice();
  if(str<2){
    res.ok=false;res.reason='fallo automático';
    log(pc.name+': ataque instantáneo contra '+tc.name+' falla automáticamente ('+str+')');
    return res;
  }
  var r=roll2d6();
  if(openRollWindow({klass:'instant:'+eff.kind,label:pc.name+' contra '+tc.name,target:tc.name,
                     pid:ann.pid,roll:r,total:str,wasSuccess:(r!==11&&r!==12&&r<=str),
                     finish:function(rr,tt,ff,bc){return applyPlotInstantAttackRoll(ann,rr,tt,ff,bc);}})){
    res.ok=null;res.roll=r;res.pending=true;res.reason='ventana de reacción abierta';
    return res;
  }
  return applyPlotInstantAttackRoll(ann,r,str,false,null);
}

/* P1-024 — VENTANA DE RODADERO, fase 2: comparar y aplicar.
   Se separa de la fase 1 para que la ventana pueda invocarla con otra tirada,
   con una repeticion, o con el resultado cancelado. Debajo, cuerpo de reglas
   IDENTICO al que habia antes de P1-024 (incluido el arreglo de P1-018). */
function applyPlotInstantAttackRoll(ann,roll,total,forcedFail,byCard){
  var pc=card(ann.cardIdx),eff=ann.eff,nd=ann.nd,tc=ann.tc,victim=ann.victim;
  var str=total;
  var res={strength:str,power:ann.power,defense:ann.defPower,target:tc.name,plot:pc.name};
  /* P1-018: `notes` explicaba cada modificador ("+1 de Rosicrucians", "+5 de
    * defensa de Shangri-La") pero SOLO se escribia en el log cuando el ataque
    * devastaba. En todos los caminos de fallo — que son la mayoria, porque los
    * Instant Attacks se tiran contra objetivos defendidos — se perdian. El
    * comentario de la funcion promete "un resultado trazable": sin esto no lo es.
    * Se adjunta al resultado para que la UI pueda explicar de donde sale la fuerza
    * y para que las regresiones puedan comprobarlo. */
  res.notes=ann.notes.slice();
  if(forcedFail){
    res.ok=false;res.roll=null;res.margin=null;res.destroyed=false;
    res.reason='fallo automático (cancelado por '+byCard+')';
    log(pc.name+' falla automáticamente contra '+tc.name+' (cancelado por '+byCard+')');
    return res;
  }
  if(roll==null||str<2){
    res.ok=false;res.reason='fallo automático';
    log(pc.name+': ataque instantáneo contra '+tc.name+' falla automáticamente ('+str+')');
    return res;
  }
  res.roll=roll;
  if(roll===11||roll===12){res.ok=false;res.reason='FALLO automático (11-12 siempre fallan)';}
  else if(roll<=str){res.ok=true;res.margin=str-roll;}
  else{res.ok=false;res.reason='fallo';}
  if(!res.ok){log(pc.name+' falla contra '+tc.name+' ('+res.reason+')');return res;}

  nd.devastated=true;nd.tokens=0;
  /* L38 — 407 Annual Convention: un Place devastado abre su ventana este turno. */
  if((card(nd.cardId)||{}).subtype==='place')S.lastPlaceDown={turn:S.turn,mode:'devastated'};
  subtreeList(nd).forEach(function(n){n.devastated=true;n.tokens=0;});
  log(pc.name+' devasta '+tc.name+(ann.notes.length?' ('+ann.notes.join(', ')+')':''));
  /* L68 - Survivalists: master y titeres reciben Relief al turno siguiente de
     cualquier Devastacion (patron reliefPending que resuelve expireTurnFlags). */
  (function(){
    try{
      var ownS=findOwnerPid(nd.uid);
      if(ownS<0||!S.players[ownS]||!S.players[ownS].structure)return;
      var sv=null;
      walk(S.players[ownS].structure,function(g){
        if(sv||g.cardId==null)return;
        var gc=card(g.cardId);
        if(gc&&bonusPart(gc.effect,'reliefAuto'))sv=g;
      });
      if(!sv)return;
      var nm=card(sv.cardId).name;
      var rp={byPid:ownS,byCard:sv.cardId,untilTurn:S.turn+1};
      var parS=findNodeThatHas(S.players[ownS].structure,sv.uid);
      if(parS){parS.reliefPending=rp;log(nm+': su master recibe Relief el turno que viene');}
      walk(sv,function(k){ if(k!==sv)k.reliefPending=rp; });
      log(nm+': sus titeres reciben Relief el turno que viene');
    }catch(eS){}
  })();

  /* L69 - Red Cross: "The group that directly controls the Red Cross
     automatically gets Relief at the end of the turn it is Devastated."
     DISTINTA de reliefAuto (L68): alli el destinatario es el MASTER de la carta
     que lleva el efecto mas sus titeres; aqui es UN nodo concreto, el
     controlador DIRECTO, que puede ser master, titere o un Place.
     No se lista al reves (¿que cartas con reliefController hay?) porque la
     estructura es pequeña y el destinatario lo fija el nodo devastado: se
     recorre la estructura del dueno del devastado y se mira, para cada carta
     con reliefController, si su padre ES el devastado. */
  (function(){
    try{
      if(!nd||nd.uid==null)return;
      var ownR69=findOwnerPid(nd.uid);
      if(ownR69<0||!S.players[ownR69]||!S.players[ownR69].structure)return;
      walk(S.players[ownR69].structure,function(gR69){
        if(gR69.cardId==null||gR69.uid===nd.uid)return;
        var gcR69=card(gR69.cardId);
        if(!gcR69||!bonusPart(gcR69.effect,'reliefController'))return;
        var parR69=findNodeThatHas(S.players[ownR69].structure,gR69.uid);
        if(!parR69||parR69.uid!==nd.uid)return;
        nd.reliefPending={byPid:ownR69,byCard:gR69.cardId,untilTurn:S.turn+1};
        log(gcR69.name+': '+card(nd.cardId).name+', su controlador directo, recibe Relief al acabar el turno');
      });
    }catch(eR69){}
  })();


  if(eff.onPlay&&Array.isArray(eff.onPlay.stripActionFromNames)&&victim>=0){
    var vroot=S.players[victim].structure;
    walk(vroot,function(n){
      if(n===vroot)return;
      var nc=card(n.cardId);
      if(!nc)return;
      if(eff.onPlay.stripActionFromNames.indexOf(nc.name)>=0){
        n.actionStripped=true;n.tokens=0;
        log(nc.name+' pierde su acción para el resto del turno');
      }
    });
  }

  var need=(eff.destroyMargin==null)?(eff.kind==='assassination'?0:null):eff.destroyMargin;
  if(need!=null&&res.margin>need){
    res.destroyed=true;
    /* L11: aqui `eff.kind==='assassination'` es el CRITERIO AUTORITATIVO de que la
     * destruccion fue un asesinato (no el nombre del grupo destino, ni el tipo de
     * ataque). destroyGroup(2681) empuja a destroyedByMe sin decir como; este es el
     * UNICO sitio fiable para marcar el registro paralelo. */
    var ndAssaL11=findNode(ann.tUid);
    destroyGroup(ann.pid,ann.tUid);
    if(eff.kind==='assassination'&&ndAssaL11&&ndAssaL11.cardId!=null)
      S.players[ann.pid].assassinatedBy.push(ndAssaL11.cardId);
    log((eff.kind==='assassination'?'ASESINATO: ':'DESTRUCCIÓN: ')+tc.name+' (margen '+res.margin+'>'+need+')');
  }else{
    res.destroyed=false;
    if(need!=null)log('Margen '+res.margin+' ≤ '+need+': solo devastado, no destruido');
    else log(pc.name+' devasta pero nunca destruye (destroyMargin nulo)');
  }
  return res;
}

/* P1-016 — Envoltorio de una sola llamada. Se conserva para no romper a los
   llamadores existentes (E.instantAttack lo delega, y cualquier consumidor
   futuro que quiera un ataque inmediato sin ventana sigue obteniendo el
   comportamiento de siempre: anunciar y resolver seguido, sin dar tiempo a
   nadie a reaccionar). */
function resolvePlotInstantAttack(pid,pc,tUid,opts){
  return applyPlotInstantAttack(announcePlotInstantAttack(pid,pc,tUid,opts));
}

/* P1-016 — ¿Alguien puede reacts de verdad a este ataque anunciado?
   La ventana de reaccion SOLO se abre si hay un jugador que tenga en la mano una
   carta capaz de cancelar ESTE ataque. Motivo de esa decision, y no de la regla:
   la regla permite reaccionar siempre, pero abrir la ventana cuando nadie puede
   usarla obligaria a tocar el flujo de la UI y de la IA en el caso normal, que es
   el 99% de las partidas. Ademas asi se cumple la regla de "no speed-play"
   (inwo_rules_extracted.txt:780-790) de forma estricta: si nadie puede cancelar,
   no hay a quien darle la oportunidad, y resolver en el acto no es antihumanidad,
   es que no hay nadie a quien attente.
   Quien puede reaccionar es cualquier jugador con una carta de cancelacion en la
   mano; el texto de esas cartas ("link this card to the card it protected") no
   dice "your Personality", asi que no se restringe por propietario. */
function reactionWindowOpen(ann){
  if(!ann)return false;
  /* Solo un ASSASSINATION abre ventana: las dos cartas de cancelacion que
     tenemos dicen literalmente "after any type of Assassination". Abrirla para un
     Disaster dejaria un ataque pendiente que nadie puede cerrar nunca, lo que
     bloquearia la partida. Cuando se clasifique una carta de cancelacion para
     Disaster, este filtro es el unico sitio que hay que tocar. */
  if(ann.eff.kind!=='assassination')return false;
  for(var p=0;p<S.players.length;p++){
    var h=S.players[p].hand;
    for(var i=0;i<h.length;i++){
      var k=(C.cards[h[i]]||{}).effect;
      if(k&&(k.kind==='bodyguard'||k.kind==='talisman'))return true;
    }
  }
  return false;
}

/* P1-016 — Cierra la ventana: aplica el efecto o registra la cancelacion.
   Nunca tira dados si el ataque quedo cancelado, que es exactamente lo que
   significa "it becomes an automatic failure" en el texto de ambas cartas. */
function closePendingAttack(){
  var P=S.pendingAttack;
  if(!P)return null;
  S.pendingAttack=null;
  if(P.cancelled){
    log('CANCELADO: '+P.cancelled.name+' de '+S.players[P.cancelled.pid].name+
        ' ('+P.cancelled.cardName+') — '+P.cardName+' falla automaticamente contra '+P.tc.name);
    return {ok:false,cancelled:true,reason:'cancelado por '+P.cancelled.cardName,
            target:P.tc.name,plot:P.cardName,roll:null,margin:null,destroyed:false,
            notes:['Cancelado: '+P.cancelled.cardName]};
  }
  return applyPlotInstantAttack(P.ann);
}

/* P1-016 — Cierre de la ventana desde fuera del motor (la UI y la IA).
   Si no hay nada pendiente devuelve un resultado explicito en vez de lanzar, para
   que un doble clic o una llamada de mas no rompa la partida. */
E.resolvePendingAttack=function(){
  if(!S.pendingAttack){
    var out0=publicState();
    out0.lastPlotResult={ok:false,reason:'No hay ningun ataque pendiente'};
    return out0;
  }
  var resC=closePendingAttack();
  var out=publicState();
  out.lastPlotResult=resC;
  return out;
};

/* ================= PLOT CARDS ================= */
/* P1-031 - L3a: el cuerpo de "bulk_power" vive aqui, no dentro del switch de
 * E.playPlot, porque 344 Principia Discordia es un RESOURCE ("Unique Artifact")
 * y se juega con E.playResource, que hasta ahora no despachaba por effect.kind:
 * enlazaba el Resource y no ejecutaba nada. Con un unico cuerpo las dos
 * entradas ejecutan exactamente el mismo efecto. La declaracion es doble:
 * E.playResource llama a esta funcion Y su default lanza, de modo que ningun
 * Resource con mecanica verificada vuelva a jugarse en silencio. */
function bulkClauseHit(m, n, gc) {
  if (m.align) {
    if (nodeAligns(n, gc).indexOf(String(m.align).toLowerCase()) < 0) return false;
  }
  if (Array.isArray(m.aligns) && m.aligns.length) {
    var al = nodeAligns(n, gc);
    var want = m.aligns.map(function (a) { return String(a).toLowerCase(); });
    var hit = (m.match === 'any')
      ? want.some(function (a) { return al.indexOf(a) >= 0; })
      : want.every(function (a) { return al.indexOf(a) >= 0; });
    if (!hit) return false;
  }
  if (Array.isArray(m.notAligns) && m.notAligns.length) {
    var al2 = nodeAligns(n, gc);
    if (m.notAligns.some(function (a) { return al2.indexOf(String(a).toLowerCase()) >= 0; })) return false;
  }
  if (m.attr) {
    if (!hasAttr(gc, String(m.attr).toLowerCase(), n)) return false;
  }
  if (Array.isArray(m.attrs) && m.attrs.length) {
    var anyAttr = (m.match === 'any');
    var okAttr = anyAttr
      ? m.attrs.some(function (a) { return hasAttr(gc, String(a).toLowerCase(), n); })
      : m.attrs.every(function (a) { return hasAttr(gc, String(a).toLowerCase(), n); });
    if (!okAttr) return false;
  }
  if (m.subtype && gc.subtype !== m.subtype) return false;
  /* minPower/maxPower miran el Poder IMPRESO (gc.power), no el actual: 339 dice
     "groups with a Power of only 1" y "su Poder" es el dato de la carta. */
  if (typeof m.minPower === 'number' && !(gc.power >= m.minPower)) return false;
  if (typeof m.maxPower === 'number' && !(gc.power <= m.maxPower)) return false;
  return true;
}
function applyBulkPower(pid, c, eff) {
  /* L3a — "Increase/Reduce the Power of all X groups by N".
   * Las 8 cartas de esta familia describen sus frases en `eff.moves` y este
   * unico case las ejecuta: anadir una carta nueva es anadir DATOS.
   * Gramatica y declaraciones de interpretacion: bloque BULK_FX de
   * gen_cards.js. Lo que se recuerda aqui:
   *   - el modificador va al NODO, no a la carta (interpretacion 5);
   *   - las frases son ACUMULATIVAS (interpretacion 3): un grupo
   *     Conservative+Corporate recibe los +2 +2 +3 de Bigger Business;
   *   - no se filtra por `devastated`: el Poder sigue siendo su Poder. El
   *     Poder de un grupo devastado importa igual (sigue siendo un objetivo
   *     valido), y las cartas que si necesitantokens comprobaran su propia
   *     condicion. Lo que se filtra aqui es lo que el texto dice. */
  if (!Array.isArray(eff.moves) || !eff.moves.length)
    throw new Error(c.name + ': la carta no declara ninguna clausula (eff.moves vacio)');
  var bAll = (eff.scope === 'all');
  var bTouched = [];
  for (var qi = 0; qi < S.players.length; qi++) {
    if (!bAll && qi !== pid) continue;
    var qRoot = S.players[qi].structure;
    walk(qRoot, function (n) {
      if (n === qRoot) return; /* la raiz es el Illuminati, no es "un grupo" */
      var gc = card(n.cardId);
      if (!gc) return;
      for (var mi = 0; mi < eff.moves.length; mi++) {
        var mv = eff.moves[mi];
        if (!bulkClauseHit(mv, n, gc)) continue;
        var vP = mv.power, vR = mv.resistance;
        /* scaleBy: 344 dice "for every Weird group you control", que es
         * AUTOREFERENCIAL (cada Weird se cuenta a si mismo). Se cuenta
         * deliberadamente la estructura ENTERA del dueno. */
        if (mv.scaleBy) {
          var sbAl = String(mv.scaleBy.align).toLowerCase();
          var cnt = 0;
          walk(qRoot, function (m2) {
            if (m2 === qRoot) return;
            var c2 = card(m2.cardId);
            if (c2 && nodeAligns(m2, c2).indexOf(sbAl) >= 0) cnt++;
          });
          if (typeof vP === 'number') vP *= cnt;
          if (typeof vR === 'number') vR *= cnt;
          if (!cnt) continue; /* sin grupos de esa alineacion, nada que escalonar */
        }
        if (typeof vP === 'number') {
          if (!Array.isArray(n.powerMods)) n.powerMods = [];
          n.powerMods.push({ name: c.name + ' (' + (vP > 0 ? '+' : '') + vP + ')', v: vP });
        }
        if (typeof vR === 'number') {
          if (!Array.isArray(n.resistanceMods)) n.resistanceMods = [];
          n.resistanceMods.push({ name: c.name + ' (' + (vR > 0 ? '+' : '') + vR + ')', v: vR });
        }
        if (mv.become) {
          /* 339: "become Criminal as well" — ANADE, no sustituye: el grupo
           * sigue siendo Conservative y ademas es Criminal. */
          var bAl = String(mv.become).toLowerCase();
          if (!Array.isArray(n.alignsAdded)) n.alignsAdded = [];
          if (nodeAligns(n, gc).indexOf(bAl) < 0) {
            n.alignsAdded.push(bAl);
            /* L21: una alineacion anadida va como texto pelado, sin etiqueta de
             * carta, asi que `undoNwoOfColor21` no la podria filtrar por nombre.
             * Para las NWO se registra aqui que nodos toco esta clausula. */
            if (c.nwoColor) {
              if (!S.nwoBecome) S.nwoBecome = {};
              if (!S.nwoBecome[c.name]) S.nwoBecome[c.name] = [];
              S.nwoBecome[c.name].push({ pid: qi, uid: n.uid, align: bAl });
            }
          }        }
        bTouched.push({
          name: gc.name,
          owner: S.players[qi].name,
          power: (typeof vP === 'number') ? vP : null,
          resistance: (typeof vR === 'number') ? vR : null,
          become: mv.become || null
        });
      }
    });
  }
  /* Un grupo que encaja en TRES clausulas aparece TRES veces en `bTouched`,
   * porque el empuje esta dentro del bucle de clausulas (y debe estar: cada
   * clausula mete su propio delta en powerMods/resistanceMods). Pero al
   * CONTAR grupos hay que contar los distintos, o el registro mentiria:
   * Bigger Business sobre un Conservative+Corporate + sus otros dos grupos
   * daria "4 grupo(s) afectados" cuando solo hay 2. `bSeen` separa las dos
   * cifras: `affected` = grupos distintos, `hits` = pares grupo-clausula. */
  var bSeen = {}, bDistinct = 0;
  for (var bz = 0; bz < bTouched.length; bz++) {
    var bk = bTouched[bz].owner + '|' + bTouched[bz].name;
    if (!bSeen[bk]) { bSeen[bk] = 1; bDistinct++; }
  }
  if (!bTouched.length) {
    log(c.name + ': ningun grupo coincide con sus clausulas; se gasta sin efecto');
  } else {
    log(c.name + ': ' + bDistinct + ' grupo(s) afectados — ' + bTouched.map(function (t) {
      return t.name + ' (P' + (t.power === null ? '0' : (t.power > 0 ? '+' : '') + t.power) +
        (t.resistance === null ? '' : ' R' + (t.resistance > 0 ? '+' : '') + t.resistance) +
        (t.become ? ' ->' + t.become : '') + ')';
    }).join(', '));
  }
  return { ok: true, bulk: true, card: c.name, scope: bAll ? 'all' : 'own',
                 clauses: eff.moves.length, affected: bDistinct, hits: bTouched.length,
                 groups: bTouched };
}
E.playPlot=function(pid,handIdx,targetUid,opts){
  opts=opts||{};
  /* 364 Unlimited: "During your special turn ... you may not draw any cards for any
     reason, or play any Plot card." El flag noDrawTurn solo existe durante el turno
     especial (endTurn lo limpia al devolver el turno). */
  var c0=C.cards[handIdx];
  if(S.players[pid]&&S.players[pid].flags&&S.players[pid].flags.noDrawTurn&&!(c0&&c0.effect&&c0.effect.kind==='turn_control'))
    throw new Error('Seize the Time!: no puedes jugar Plot cards durante el turno especial');
  var eff0=(c0&&c0.effect)||{kind:'generic'};
  /* P1-012: las cartas "+10" dicen literalmente "Play this card at any time",
   * y sin esa libertad el modo 'defense' es imposible: la defensa ocurre
   * durante el turno del atacante, y una Plot normal exige el turno propio. Se
   * permite, igual que a los Instant Attacks, que se jueguen fuera de tu turno
   * (siguen exigiendo que la partida no esté en setup ni en gameover). */
  /* P1-015: Messiah y Angst dicen "Play this card at any time EXCEPT during an
    * attack". Eso son dos cosas a la vez: fuera de turno (permiso `instant`) y
    * prohibido con un ataque abierto. El ataque esta abierto desde declareAttack
    * hasta resolveAttack, que es exactamente la ventana oficial de reaccion
    * (inwo_rules_extracted.txt:924-931). El veto se comprueba dentro de cada case. */
  /* P1-024: las 6 cartas de la ventana de RODADERO dicen "Play immediately after
   any die roll" / "Play this card when…": solo tienen sentido fuera de turno. */
var instant=(eff0.kind==='assassination'||eff0.kind==='disaster'||eff0.kind==='boost10'||eff0.kind==='power_increase'||eff0.kind==='resistance_increase'||eff0.kind==='messiah'||eff0.kind==='angst'||eff0.kind==='bodyguard'||eff0.kind==='talisman'||ROLL_KINDS.indexOf(eff0.kind)>=0||eff0.kind==='arewe_cancel' /* L36 — 248 Are We Having Fun Yet?: "Play this card at any time" */||eff0.kind==='backlash_undo' /* L37 — 072 Backlash */||eff0.kind==='faction_boost'||eff0.kind==='unmasked_illum' /* L39 — 369 Unmasked!: "Play this card at any time" */||eff0.kind==='vultures_grab' /* L40 — 241 Vultures */||eff0.kind==='hat_trick' /* L40 — 130 Hat Trick: immediately after you use a Plot */ /* L38 — 340 Faction Fight: "Using this card is not an action" */
  /* P1-026: Privileged Attack (346) dice "when you make any attack", o sea justo
     DENTRO de un ataque ajeno. P1-024/§37 lo veto por su cuenta el caso 'boost10'
     cuando la partida ya no es de nadie; aqui hace falta lo mismo pero el motor
     lo comprueba dentro del case (que exige S.attack del propio jugador). */
  ||eff0.kind==='privileged_attack'
  /* L25: 194 Interference, 226 Deep Agent y 253 Ketchup se juegan CON un ataque ya
     declarado (igual que 346, dos lineas arriba), asi que tampoco requieren turno
     propio: quien las juega puede ser cualquiera de los dos bandos. */
  ||eff0.kind==='attack_privilege'
  /* L26: 395 The Internet Worm imprime "Play this card at any time". NO entra en
     PEEK_KINDS porque no abre ventana de espionaje: quema la cima del mazo global
     de Plot y ya. Las otras dos de L26 (187 Agent in Place y 266 George the
     Janitor) si la abren, y por eso basta con que PEEK_KINDS las recoja mas abajo. */
  ||eff0.kind==='deck_burn'
  /* P1-027: las de la ventana de SUCESO ("Play immediately when/after") y la
     segunda bala ("immediately after you fail a roll to destroy"). */
  ||EVENT_KINDS.indexOf(eff0.kind)>=0||eff0.kind==='second_bullet'
  /* L1: las 11 de TOKEN-GIFT dicen "This card may be played at any time", sin
     excepcion. A diferencia de Messiah/Angst (P1-015, que dicen "EXCEPT during an
     attack") estas no traen veto: se pueden jugar en cualquier momento, tambien
     con un ataque abierto. Y no cobran nada: su texto no imprime coste.
     OJO: se compara contra el KIND, no contra una lista de ids de carta. Un
     array de ids aqui daria -1 en indexOf y las 11 cartas caerian en
     `requireOwnMain` sin decir nada (defecto de clase "el dato existe pero vive
en otro sitio"); que sean 11 cartas con un kind es exactamente lo que el
      histograma de kinds del gate de FASE 4 ya cuenta y publica. */
  ||eff0.kind==='token_gift'
  /* L2: las 9 de FORCE-ALIGN dicen "Play this card at any time" en su primera
     frase, sin excepcion, asi que van por la misma puerta que L1. Ojo: su texto
     TAMBIEN dice "This is an action for that Nation or its master" en Dictatorship,
     pero ahi la ficha la gasta el grupo o el Illuminati, no el jugador que la juega,
     y por eso esa carta NO esta en la lista instant (P1-017, §32). Aqui el gasto de
     fichas es de quien juega la carta, asi que la lista es la correcta. */
  ||eff0.kind==='force_align'||eff0.kind==='bulk_power'
  /* L3b — 268 y 234 imprimen "Play this card at any time" / "Use this card at
     any time", asi que se pueden jugar fuera de turno. 418 y 355 NO se anaden:
     355 cobra la accion de un grupo Media (es el turno de quien lo juega) y 418
     no imprime "at any time" en ningun sitio. */
  ||eff0.kind==='def_triple'||eff0.kind==='tripled_once'||eff0.kind==='attack_boost'||eff0.kind==='group_boost_timed'
  /* L6: las tres cartas nuevas de "negar un suceso" se juegan FUERA del turno de
     quien las juega, y las tres lo dicen o lo implican:
       - 210 Botched Contact y 359 Sabotage las juega un RIVAL en la ventana que
         abre el takeover automatico, asi que su jugador no es el del turno;
       - 278 Hex imprime "Play this card at any time except during a privileged
         attack" (el veto se comprueba DENTRO de su case, igual que el de 346);
       - 259 Foiled! imprime "This card may be used at any time".
     Nota: `takeover_return` va ademas dentro de EVENT_KINDS (mas abajo), porque
     `eventReactionAllowed` empieza rechazando todo kind que no este en esa lista;
     sin anadirlo aqui la rama nueva que ya existe nunca se alcanzaria. Es el mismo
     motivo por el que se comparan KINDS y no listas de ids de carta. */
  ||eff0.kind==='takeover_return'||eff0.kind==='resource_destroy'||eff0.kind==='force_discard_exposed'||PEEK_KINDS.indexOf(eff0.kind)>=0
  /* L8a: 361 (deck_manip) imprime "Play this card at any time", asi que se juega
     fuera de turno gastando una ficha de grupo YA colocada ("using this card is an
     action for one group"). 388 y 411 tienen el MISMO kind pero imprimen "during
     your OWN turn", asi que NO pueden entrar a pelo en esta lista: por eso la
     condicion mira `eff0.anyTime` y no el kind. Sin ese matiz las dos ownTurn
     quedarian jugables en el turno de cualquiera (defecto de clase "el dato existe
     pero se comparo contra la etiqueta equivocada"). */
  ||(eff0.kind==='deck_manip'&&!!eff0.anyTime)
  /* L8c — 405 Unlucky 13: "Play this card on a rival at the very beginning of his
   * turn". El timing ES la ventana (S.pendingTurnStart) y lo valida su case. Sin
   * esta puerta requireOwnMain la rechazaria SIEMPRE: durante la ventana la fase
   * es 'begin', no 'main' (P1-047). */
  /* L12: 236 Deasil Engine, 348 Purge y 400 The Weak Link imprimen 'Play this card at
   * any time' (400 anade 'except during a privileged attack', cuyo veto se comprueba
   * DENTRO de su case, igual que el de 278 Hex). Se comparan contra el KIND, no contra
   * ids de carta, por el criterio que ya explican los comentarios de L1/L2/L8a.
   * 413 Warehouse 23 es un Resource y no pasa por aqui. */
  ||eff0.kind==='resource_effect'
  /* P1-101 (L14.e): 364 Seize the Time! comparte ventana con 405 Unlucky 13 y por eso
     * tiene que estar aqui igual que el. `instant` en esta lista NO significa "se puede
     * jugar a cualquier hora": significa "esta carta NO requiere turno propio". Durante
     * la ventana pendingTurnStart, E.endTurn ya ha movido currentPid al rival que va a
     * empezar, asi que requireOwnMain(actor) lanzaria "No es tu turno" y la carta seria
     * INJUGABLE. El timing real lo valida su case (ventana abierta + forPid distinto del
     * actor), no esta lista. L14.c razono al reves y por eso el bug solo se vio al medir. */||eff0.kind==='turn_control'||eff0.kind==='turn_start_block'||eff0.kind==='turn_start_lock'||eff0.kind==='stay_dead'||eff0.kind==='counterspell'||eff0.kind==='head_jar'||eff0.kind==='censor_boost'||eff0.kind==='rich_boost'
  /* L31: 366 Senate Investigating Committee comparte el timing de 405 (la
     ventana pendingTurnStart que abre E.endTurn); 300 Let's You and Him Fight
     imprime "Play this card at any time" y cobra la accion del ILUMINADO de
     quien la juega, asi que va en esta lista. */
  /* L20: 408 Upheaval! imprime "This card may be played at any time" - un "at any
   * time" DE VERDAD, sin "during your own turn". Entra en `instant` y por eso se
   * juega tambien en el turno del rival: el veto de turno propio NO se aplica. */
  ||eff0.kind==='global_discard'||eff0.kind==='nwo_discard_one'||eff0.kind==='nwo_discard_all'||eff0.kind==='secret_expose'||eff0.kind==='feud_pick'
  /* L21: las cartas New World Order "can be played at any time except during an
   * Instant or Privileged Attack" (inwo_rules_extracted.txt:767-769). Las 7 de
   * `bulk_power` ya estaban en `instant` desde L2 (engine.js:3970), pero 255 Fear and
   * Loathing (`align_rule`) y 288 World Hunger (`token_wither`) NO, asi que solo se
   * podian jugar en el turno de su dueno: el mazo permittingia 2 de sus 9 NWO fuera
   * de la regla. El veto de "except during an Instant or Privileged Attack" NO se anade
   * aqui a proposito: `instant` en este motor significa "se puede jugar con un ataque
   * abierto", que es justo lo que el reglamento permite para el resto de las cartas
   * que dicen "at any time" (P1-015 distingue las que dicen EXCEPT during an attack,
   * como 362 Scandal, que brings su propio veto). */
  ||eff0.kind==='align_rule'||eff0.kind==='token_wither');
  /* L31 Senate enforcement (2 de 3): "He may draw cards and place Action tokens,
   * but can do nothing else." El bloqueo alcanza TAMBIEN las Plots instant del
   * bloqueado en su propio turno (boost10 etc. no pasan por requireOwnMain). El
   * robo ya queda exento via requireOwnMain(pid,true) y colocar tokens no pasa
   * por aqui. Reacciones en turnos ajenos son imposibles: senateLock caduca
   * (expireTurnFlags) en cuanto empieza cualquier otro turno. */
  var spqS31=S.players[pid];
  if(spqS31&&spqS31.flags&&spqS31.flags.senateLock&&S.turn>=spqS31.flags.senateLock)
    throw new Error('Senate Investigating Committee: solo puedes robar cartas y colocar Action tokens este turno');
  if(instant){
    if(S.phase==='setup')throw new Error('No se pueden jugar Plot cards durante la preparación');
    if(S.phase==='gameover')throw new Error('La partida ha terminado');
  }else{
    requireOwnMain(pid);
  }
  var pl=S.players[pid];
  var i=pl.hand.indexOf(handIdx);
  /* P1-126 (L18): `handIdx` es un indice de CATALOGO, asi que 2 copias de la MISMA
   * carta comparten valor. Antes del switch se cuenta cuantas hay en mano; la cola
   * P1-012 de abajo solo borra si el efecto NO se llevo ya una copia (si se la
   * llevo, el conteo baja y no hay que compensar a mano el borrado de otro). Sin
   * esto, jugar una carta teniendo 2 copias gastaba LAS DOS (lo detecto el veto de
   * duplicados de 298/299, y el impreso de esas cartas presupone duplicados). */
  var handCountP1=0;
  for(var qP1=0;qP1<pl.hand.length;qP1++){ if(pl.hand[qP1]===handIdx)handCountP1++; }
  if(i<0)throw new Error('Carta no está en tu mano');
  var c=c0;
  if(c.type!=='plot')throw new Error('No es una Plot card');
  /* Rulebook 79-84: no puedes usar una carta sobre un rival que aun no ha
     completado su primer turno. Las cartas que afectan a TODOS (NWO) no llevan
     targetUid y siguen permitidas. */
  if(targetUid){
    var gTFt=findNode(targetUid);
    if(gTFt){
      var gOFt=findOwnerPid(targetUid);
      if(isProtectedFirstTurn(gOFt,pid))
        throw new Error('No puedes usar una carta sobre un rival que aun no ha completado su primer turno');
    }
  }
  /* P1-027 — EMBEZZLEMENT (249): "before he uses it or announces what it is".
   * Mientras su suceso este abierto, esa Plot concreta esta "bajo custodia": se
   * puede mirar, pero no usar. Va ANTES de rejectUnverifiedCard porque es una regla
   * del SUCESO y no de la carta: si se comprobara despues, una Plot sin mecanica
   * verificada daria "no tiene una mecanica verificada" en vez de "aun no puedes
   * usarla", que es la informacion que el jugador necesita. */
  if (S.pendingEvent && S.pendingEvent.kind === 'plotDrawn' && S.pendingEvent.data
     && S.pendingEvent.data.claimed == null && S.pendingEvent.data.cardIdx === handIdx)
    throw new Error(c0.name + ': todavia no puedes usar una Plot que acaba de robarte otro jugador — primero se resuelve el suceso abierto');
  rejectUnverifiedCard(c);
  var eff=c.effect||{kind:'generic'};
  var lastResult=null;
  /* L21 — REGLA DE LAS NWO, PRE-HOOK. Va DESPUES de toda la validacion de la
   * cabecera y ANTES del switch de efectos, por el mismo motivo que P1-033: si la
   * carta se rechaza, no se ha deshecho nada. Las Goal cards quedan fuera porque
   * `case 'goal'` las rechaza ("no se juega, se revela al declarar victoria"): no
   * son un "Esquema Malvado en vigor" sino una condicion de victoria, asi que la
   * regla por color no les aplica (declarado en el audit, seccion 72). */
  var nwoMark21=null,nwoUndone21=null,nwoPrevRule21=null;
  if(c.nwoColor&&eff0.kind!=='goal'){
    /* P1-154 (L27): el impreso de TODAS las NWO dice "Play this card at any time,
       except during an Instant or Privileged Attack". La mitad "Instant" ya esta
       cubierta de fabrica: E.instantAttack no abre S.attack y se resuelve dentro de
       la misma llamada, asi que playPlot no puede ejecutarse durante un Instant
       Attack. La mitad "Privileged" faltaba: un ataque privilegiado SI vive en
       S.attack (privilege=true: 346/A25/Bavarian) y hasta aqui las NWO eran jugables
       encima de el, contradiciendo el impreso. L21 dejo este veto fuera a proposito
       (comentario de la lista instant) y quedo en el backlog; se cobra aqui, en el
       pre-hook, ANTES de tocar nwoInForce/alignRule y antes de la ventana L22. */
    if(S.attack&&S.attack.privilege)
      throw new Error(c.name+' no se puede jugar durante un ataque Privilegiado (impreso NWO: "at any time, except during an Instant or Privileged Attack")');
    if(!S.nwoInForce)S.nwoInForce={};
    nwoPrevRule21=S.alignRule||null;
    nwoMark21={color:c.nwoColor};
  }

  /* ------------------------------------------------------------------ *
   * L22 — la ventana de NEGACION se abre aqui, ANTES del switch de efectos.
   * Motivo: el Plot se anuncia pero su efecto y su coste NO se aplican hasta
   * que la ventana se resuelve. Si se abriera despues, el coste ya estaria
   * pagado y "That card has no effect" seria falsa.
   * Condiciones de apertura: la Plot NO es ella misma una carta de negacion
   * (el impreso dice "any OTHER Plot card"), NO es una Goal card (que no se
   * juega, se revela), no hay ya una negacion pendiente, y NADIE tiene en la
   * mano una carta de negacion aplicable (mismo criterio que openEventWindow). */
  if(!opts.noNegWindow&&!isNegationKind(eff)&&eff.kind!=='goal'&&S.pendingNegation)
    throw new Error('Hay una Plot esperando posible negacion ('+S.pendingNegation.cardName+' de '+S.players[S.pendingNegation.pid].name+
      '): primero hay que resolver esa ventana. "That card has no effect" significa que la Plot anulada no se juega nunca.');
  if(!opts.noNegWindow&&!isNegationKind(eff)&&eff.kind!=='goal'){
    var negs22=[];
    for(var p22=0;p22<S.players.length;p22++){
      var h22=S.players[p22].hand;
      for(var j22=0;j22<h22.length;j22++){
        var e22=(C.cards[h22[j22]]||{}).effect;
        if(!isNegationKind(e22))continue;
        var ok22=negationAllowed(e22,p22,{pid:pid,handIdx:handIdx});
        if(!ok22.ok)continue;
        negs22.push({pid:p22,name:S.players[p22].name,cardIdx:h22[j22],cardName:C.cards[h22[j22]].name,
          via:negationWayLabel(e22,ok22.via)});
      }
    }
    if(negs22.length){
      S.pendingNegation={pid:pid,handIdx:handIdx,
        targetUid:targetUid!=null?targetUid:(opts&&opts.targetUid),
        opts:opts||{},cardName:c.name,cardKind:eff.kind,negs:negs22};
      log('VENTANA DE NEGACION ABIERTA: '+c.name+' (de '+S.players[pid].name+') puede ser anulada por: '
        +negs22.map(function(x){return x.cardName+' ('+x.name+')';}).join(', '));
      var outN22=publicState();
      outN22.lastPlotResult={ok:null,pending:true,negatable:true,card:c.name,kind:eff.kind,
        negators:negs22.map(function(x){return x.cardName;})};
      return outN22;
    }
  }
  switch(eff.kind){
    case 'boost10':{
      /* P1-012 / P2-DATA-02 — la familia oficial "+10 Plots".
         Texto de las 15 cartas: "Play this card at any time to give +10 Power
         or Resistance (your choice) to any {X} group you control. If used with
         an action, it must be played when that action is first declared, and
         counts only for that action. If used for defense, the bonus lasts
         until the end of the current turn and does not count toward any Goal."
         El caso anterior IGNORABA el objetivo: cualquier carta +10 valía para
         cualquier grupo. Ahora el calificador se comprueba siempre.

         Los tres modos que el texto permite:
           'attack'  -> +10 a la fuerza del ataque en curso. El objetivo debe
                        ser A.attackerUid porque el texto exige "played when
                        that action is first declared, and counts only for that
                        action". El +10 vive en el objeto del ataque, asi que
                        muere con el: es exactamente "counts only for that
                        action". La ficha del atacante ya se gastó al declarar
                        el ataque, por eso NO se cobra otra aqui.
           'defense' -> +10 a las defensas del turno. El objetivo debe ser
                        A.targetUid. "the bonus lasts until the end of the
                        current turn".
           'hold'    -> la carta queda descubierta en la mano para usarla más
                        tarde. Es lo que corresponde cuando todavía no hay un
                        ataque declarado, porque el texto dice "at any time".
         "your choice" entre Power y Resistencia no necesita un modelo aparte:
         en los tres modos el +10 suma a la misma resolución de esa única acción.
         "does not count toward any Goal" se cumple por construcción: ningún
         modo escribe powerOverride, asi que los recorridos de meta, que leen
         el Poder impreso via curPower, nunca llegan a ver el +10. */
      var A=S.attack;
      var open=!!(A&&!A.resolved);
      var mode=(opts&&opts.boostMode)||(open?'attack':'hold');
      if(mode!=='attack'&&mode!=='defense'&&mode!=='hold')
        throw new Error(c.name+': modo de uso no reconocido');
      if((mode==='attack'||mode==='defense')&&!open)
        throw new Error(c.name+' necesita un ataque abierto para usarse asi');
      if(mode!=='hold'){
        if(!targetUid)throw new Error(c.name+' necesita un grupo objetivo');
        var tn=findNode(targetUid);
        if(!tn)throw new Error('Objetivo inexistente');
        var tc=card(tn.cardId);
        if(!tc)throw new Error('El objetivo no es una carta');
        /* P1-017: el calificador se evalua contra el NODO (tn), no contra la
           carta: un grupo que Dictatorship volvio violent puede recibir un
           +10 de una carta "+10 a grupos violent". */
        var okQ=eff.targetAlign?nodeAligns(tn,tc).indexOf(eff.targetAlign)>=0:false;
        if(eff.targetAttr)okQ=okQ||hasAttr(tc,eff.targetAttr,tn);
        if(!okQ)throw new Error(c.name+' solo afecta a grupos '+
          (eff.targetAlign||eff.targetAttr)+', no a '+tc.name);
        if(findOwnerPid(targetUid)!==pid)
          throw new Error(c.name+': el grupo debe ser tuyo');
        if(mode==='attack'&&A.attackerUid!==targetUid)
          throw new Error(c.name+': el +10 al ataque debe aplicarse al grupo que lo declaró');
        if(mode==='defense'&&A.targetUid!==targetUid)
          throw new Error(c.name+': el +10 a la defensa debe aplicarse al grupo que se defiende');
      }
      if(mode==='attack'){A.boosts.push({name:c.name,v:10});
        log(pl.name+' juega +10 al ataque ('+c.name+')');}
      else if(mode==='defense'){A.defBoosts.push({name:c.name,v:10});
        log(pl.name+' juega +10 a la defensa ('+c.name+')');}
      else{pl.exposedPlots.push(handIdx);
        log(c.name+' queda descubierta en la mesa para usarla más tarde');}
      break;}
    case 'paralyze':{
      var nd=findNode(targetUid);
      if(!nd)throw new Error('Objetivo inexistente');
      nd.paralyzed=true;nd.tokens=0;
      log('PARALIZADO: '+card(nd.cardId).name);break;}
    case 'power_increase':{
      /* P1-013 — familia oficial "Power Increase" (10 cartas, una por
       * ideologia). Texto impreso verbatim, comun a las 10:
       *   "This card may be played at any time, and counts as the action for
       *    the group it affects. The increased Power takes effect immediately.
       *    The Power for one {X} group is increased to {N}. Link this card to
       *    your chosen {X} group. No player may have more than one {Name} in
       *    play."
       * inwo_rules_extracted.txt:268-273 (familia oficial):
       *   "A Power-increasing Plot is linked to a Group of a certain type to
       *    increase its Power to the value stated on the card. They have no
       *    effect on a Group that already has Power greater than or equal to
       *    the stated value."
       * => (a) FIJA el Poder al valor impreso, no lo suma; (b) es un no-op si
       *    el grupo ya tiene Poder >= ese valor; (c) la carta CUENTA COMO LA
       *    ACCION del grupo afectado, asi que se gasta su ficha (no la
       *    Illuminati); (d) la carta queda LINKED al grupo de forma permanente
       *    (inwo_rules_extracted.txt:819-847) y por eso va a linkedPlots, no al
       *    descarte; (e) una sola por jugador.
       * Antes este case era 4 lineas que aceptaba CUALQUIER grupo, no gastaba
       * ninguna ficha, no representaba el link y caia en el splice incondicional
       * del final (o sea, la carta se descartaba y el cambio se perdia al
       * reiniciar la partida). */
      var nd2=targetUid?findNode(targetUid):null;
      if(!nd2)throw new Error(c.name+': elige un grupo de tu estructura para linkear la carta');
      var tc2=card(nd2.cardId);
      if(eff.targetAlign&&nodeAligns(nd2,tc2).indexOf(eff.targetAlign)<0)
        throw new Error(c.name+' solo funciona sobre grupos '+eff.targetAlign+', y '+tc2.name+' no lo es');
      if(findOwnerPid(targetUid)!==pid)
        throw new Error(c.name+': el grupo debe ser tuyo ("your chosen group")');
      if(pl.linkedPlots.some(function(lp){return lp.cardId===handIdx;}))
        throw new Error(c.name+': no puede haber mas de una en juego por jugador');
      if(nd2.tokens<1)
        throw new Error(c.name+' cuenta como la accion del grupo y '+tc2.name+' no tiene ficha de accion');
      var want=(typeof eff.value==='number')?eff.value:6;
      if(curPower(nd2)>=want){
        /* La regla oficial dice "no effect on a Group that already has Power
           greater than or equal to the stated value": no se gasta ficha, no se
           linkea, y la carta se descarta normalmente. */
        log(c.name+': '+tc2.name+' ya tiene Poder '+curPower(nd2)+' (>= '+want+'), la carta no tiene efecto');
        break;
      }
      spendGroupToken(pid,targetUid);
      nd2.powerOverride=want;
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log(c.name+': Poder de '+tc2.name+' fijado a '+want+' (linkeado)');
      break;}
    case 'link_effect':{
      /* P1-067 (L10) — 310 Media Connections y 280 Hidden Influence. Los dos
       * mecanismos que "inventaba" el lote YA EXISTEN y por eso este case es
       * corto: (a) el link ya es `linkedPlots` (L452, proyeccion L711, y lo
       * escriben 7 cartas permanentes desde Power Increase); (b) anadir atributo
       * a un nodo ya es `node.attrsAdded` (engine.js:406-417, se lee con
       * `hasAttr(card,attr,node)`). LO UNICO que no existia es "Global Power
       * igual a su Poder regular", y se resolvio en el sitio correcto: un
       * termino mas en `countsForGoals` (engine.js:144), que es el gate unico de
       * "este grupo cuenta para las metas" — los 7 consumidores pasan por ahi.
       *
       * Textos verbatim:
       *   310 "The group of your choice becomes a Media group, if it was not
       *        already one, with Global Power equal to its regular Power. Link
       *        this card to the [X]. This requires action(s) from Media group(s)
       *        with a total Power of 6 or more. It may be played at any time.
       *        Requires Media Action"
       *   280 "The group of your choice now has Global Power equal to its
       *        regular Power, Link this card to the [X]. This requires an action
       *        from your Illuminati. It may be played at any time. Requires
       *        Illuminati Action"
       * => (a) el objetivo es TU grupo ("your chosen group"); (b) el link es
       * PERMANENTE, asi que la carta va a linkedPlots y no al descarte
       * (inwo_rules_extracted.txt:819-847); (c) 310 es idempotente respecto al
       * atributo ("if it was not already one"), pero el link NO: aunque el
       * atributo ya estuviera, la carta se linkea y el grupo pierde Global Power
       * — por eso el no-op oficial de Power Increase ("no effect on a Group that
       * already has...") NO se aplica aqui, porque su precondicion es sobre el
       * Poder, no sobre el atributo; (d) "at any time" => las dos se declaran
       * `instant` en gen_cards.js y NO pasan por requireOwnMain.
       * Los costes son disjuntivos/asimetricos y cada uno con su precedente:
       * 280 = `illumTokens--` (mismo patron que 386 The Auditor from Hell), y
       * 310 = "action(s) from Media group(s) with a total Power of 6 or more"
       * => el mismo esquema de DOS PASADAS que se escribio para 357 en L9: el
       * walk REUNE sin gastar y solo se paga al completar, porque si gather y
       * pay se mezclan se gastan fichas y luego se lanza (es exactamente el
       * defecto que `force_align` todavia tiene). */
      var ndL10=targetUid?findNode(targetUid):null;
      if(!ndL10)throw new Error(c.name+': elige un grupo de tu estructura para linkear la carta');
      var tcL10=card(ndL10.cardId);
      if(tcL10.type!=='group')
        throw new Error(c.name+': el objetivo debe ser un Group, y '+tcL10.name+' es '+tcL10.type);
      if(findOwnerPid(targetUid)!==pid)
        throw new Error(c.name+': el grupo debe ser tuyo ("your chosen group")');
      /* P1-069 — el "no puede haber mas de una en juego" de `power_increase`
       * NO se copia aqui. Ese limite viene de una frase que la familia Power
       * Increase si imprime ("No player may have more than one {Name} in
       * play.") y que 310 y 280 NO tienen: sus textos verbatim no la contienen.
       * Copiarla dejaba 280 y 310 imposibles de jugar dos veces sin que su texto
       * lo dijera. Pasa a ser opt-in por declaracion (`onePerPlayer`) para que
       * el dato que decide el limite este en la carta y no en el kind. */
      if(eff.onePerPlayer&&pl.linkedPlots.some(function(lp){return lp.cardId===handIdx;}))
        throw new Error(c.name+': no puede haber mas de una en juego por jugador');
      /* --- COSTE, validado ANTES de mutar nada (leccion §54) --- */
      var paidL10=null;
      if(eff.payIllum){
        if(pl.illumTokens<1)
          throw new Error(c.name+': requiere la accion de tu Illuminati y no tienes ninguna ficha');
        paidL10={via:'illuminati'};
      }else if(eff.payAttr){
        var needL10=eff.payMinPower||6;
        var pickedL10=[];
        walk(pl.structure,function(nL10){
          if(needL10<=0)return;
          if(nL10.tokens<1)return;
          if(noTokensFlag(nL10))return;
          var cL10=card(nL10.cardId);
          if(!cL10||cL10.type!=='group')return;
          if(!hasAttr(cL10,eff.payAttr,nL10))return;
          pickedL10.push({uid:nL10.uid,name:cL10.name,power:curPower(nL10)});
          needL10-=curPower(nL10);
        });
        if(needL10>0)
          throw new Error(c.name+': tus grupos '+eff.payAttr+' sin ficha solo aportan Poder '+
            ((eff.payMinPower||6)-needL10)+' de los '+(eff.payMinPower||6)+' que exige la carta');
        paidL10={via:eff.payAttr,power:(eff.payMinPower||6),groups:pickedL10.map(function(g){return g.name;})};
      }
      /* --- MUTACION (todo ya validado) --- */
      if(eff.payIllum)pl.illumTokens--;
      else pickedL10.forEach(function(g){spendGroupToken(pid,g.uid);});
      if(eff.mode==='grant_attr'&&eff.grantAttr){
        /* P1-068 — `attrsAdded` NO viene inicializado en el nodo: la creacion de
         * nodos del propio motor (engine.js:1635) solo pone uid/cardId/children/
         * tokens, igual que mi fixture de test. Asumirlo array es lo mismo que
         * asumir que existe: TypeError al jugar la carta. Se inicializa aqui
         * (defensivo en la escritura), que es el patron que ya usan
         * `alignsAdded`/`alignsRemoved` en 3031-3032, 3478-3484 y 3534-3535.
         * Lo ha encontrado la sonda de L10 jugando 310 de verdad, no leyendo el
         * codigo: las 15 cartas que ya escriben attrsAdded lo hacen porque sus
         * kinds las declaraban y por eso inicializan, y 310 es la primera que lo
         * hace sin que nada lo inicializara antes. */
        if(!ndL10.attrsAdded)ndL10.attrsAdded=[];
        if(ndL10.attrsAdded.indexOf(eff.grantAttr)<0)ndL10.attrsAdded.push(eff.grantAttr);
        log(c.name+': '+tcL10.name+' ahora es un grupo '+eff.grantAttr);
      }
      if(eff.mode==='grant_attr'||eff.mode==='grant_global'){
        /* Global Power igual a su Poder regular = el grupo deja de contar para
         * las metas. NO se borra nada mas: es un flag, no una resta. */
        ndL10.globalNeutral=true;
        log(c.name+': '+tcL10.name+' pierde su Global Power (deja de contar para las metas)');
      }
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log(c.name+': la carta queda linkeada a '+tcL10.name+' de forma permanente');
      lastResult={ok:true,plot:c.name,linked:tcL10.name,targetUid:targetUid,
        grantAttr:(eff.grantAttr||null),globalNeutral:!!ndL10.globalNeutral,cost:paidL10};
      break;}
    case 'resistance_increase':{
      /* P1-014 — familia "Resistance Increase" (2 cartas: Commitment, Never
       * Surrender). Texto impreso verbatim:
       *   Commitment: "The Resistance for any one group is increased to 8. Link
       *     this card to your chosen group. Playing this card is a FREE MOVE and
       *     may be done at any time, even while its target group is being
       *     attacked. The target group may belong to ANY player, or may be one
       *     that has just been played from a rival's hand."
       *   Never Surrender: mismo free-move / at any time / any player, mas "The
       *     Resistance for one Fanatic group is increased to 12. Link this card
       *     to your chosen Fanatic group."
       * => (a) FIJA la Resistencia al valor impreso (no la suma); (b) es FREE:
       *     NO se gasta ninguna ficha, ni de grupo ni Illuminati; (c) se puede
       *     jugar "at any time", asi que esta en la lista `instant` de playPlot
       *     (tambien durante el ataque, que es lo que el texto pide); (d) el
       *     objetivo puede ser de CUALQUIER jugador, asi que a diferencia de
       *     power_increase NO se exige propiedad; (e) el link es permanente
       *     (inwo_rules_extracted.txt:819-847) asi que la carta va a linkedPlots
       *     y no al descarte, y la Resistencia queda fijada en el NODO (asi la
       *     lee nodeResistance() al calcular la fuerza de un ataque futuro).
       * NO se modela unicidad: ninguna de las 2 cartas dice "no puede haber mas de
       * una en juego", a diferencia de las 10 de Power Increase. */
      var nd3=targetUid?findNode(targetUid):null;
      if(!nd3)throw new Error(c.name+': elige un grupo objetivo');
      var tc3=card(nd3.cardId);
      if(eff.targetAlign&&nodeAligns(nd3,tc3).indexOf(eff.targetAlign)<0)
        throw new Error(c.name+' solo funciona sobre grupos '+eff.targetAlign+', y '+tc3.name+' no lo es');
      var wantR=(typeof eff.value==='number')?eff.value:8;
      /* Sin unique check y sin spendGroupToken: el texto dice "free move". La
       * unica validacion que queda es que el objetivo exista y sea del tipo
       * declarado, porque "may belong to any player" es literal. */
      nd3.resistanceOverride=wantR;
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log(c.name+': Resistencia de '+tc3.name+' fijada a '+wantR+' (linkeado, movimiento gratuito)');
      break;}
    /* P1-015 — Messiah (312). Texto impreso: "Play this card at any time except
       during an attack. Link it to any Personality you control. That person is
       hailed as the Messiah by millions worldwide! The new Messiah's Power and
       Resistance are both increased by 4, plus 2 more for every Church you control
       at any given time. Only one Messiah can be in play at a time."
       +4 (y +2 por cada grupo Church) es un AUMENTO del Poder, no un valor fijo,
       asi que se calcula sobre curPower() del nodo. No hay frase "this is an action
       for...", a diferencia de power_increase: NO se cobra ficha de grupo. */
    case 'messiah':{
      if(S.attack)throw new Error(c.name+' no se puede jugar durante un ataque');
      var ndM=findNode(targetUid);
      if(!ndM)throw new Error(c.name+': elige una Personality de tu estructura');
      var mcM=card(ndM.cardId);
      if((eff.targetSubtype||'personality')!==mcM.subtype)
        throw new Error(c.name+' solo se usa sobre una Personality, y '+mcM.name+' no lo es');
      if(findOwnerPid(targetUid)!==pid)
        throw new Error(c.name+': "any Personality you control" — el grupo debe ser tuyo');
      if(pl.linkedPlots.some(function(lp){return lp.cardId===handIdx;}))
        throw new Error(c.name+': "Only one Messiah can be in play at a time"');
      var attrC=eff.churchAttr||'church';
      var churches=0;
      walk(pl.structure,function(n){
        if(n.cardId==null||!countsForGoals(n))return;
        if(hasAttr(card(n.cardId),attrC,n))churches++; /* P1-017: nodo, no carta */
      });
      var mBonus=(typeof eff.baseBonus==='number'?eff.baseBonus:4)
        +(typeof eff.perChurch==='number'?eff.perChurch:2)*churches;
      ndM.powerOverride=curPower(ndM)+mBonus;
      ndM.resistanceOverride=nodeResistance(ndM)+mBonus;
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log('MESSIAH: '+mcM.name+' recibe +'+mBonus+' de Poder y de Resistencia ('+churches+' grupo(s) '+attrC+')');
      break;}
    /* P1-015 — Angst (194). Texto impreso: "The leaders of your target group (any
       Place or Organization except the Illuminati) find it boring and meaningless.
       Their power is permanently reduced to 1. Link this card to the target. Play
       this card at any time except during an attack. It requires an action from
       your Illuminati and either the Psychiatrists, the Intellectuals, or the
       Orbital Mind Control Lasers."
       El coste es DOBLE: una accion Illuminati + una accion de grupo de la lista.
       Las dos se COMPRUEBAN antes de gastar ninguna, para no dejar tokens a medias. */
    case 'angst':{
      if(S.attack)throw new Error(c.name+' no se puede jugar durante un ataque');
      var ndA=findNode(targetUid);
      if(!ndA)throw new Error(c.name+': elige un grupo objetivo');
      var mcA=card(ndA.cardId);
      var subs=eff.targetSubtypes||['place','organization'];
      if(subs.indexOf(mcA.subtype)<0||mcA.type==='illuminati')
        throw new Error(c.name+' solo se usa sobre Places u Organizations, y '+mcA.name+' no lo es');
      var wantN=eff.requiresActionFrom||[];
      if(pl.illumTokens<1)throw new Error(c.name+' requiere una accion de tu Illuminati');
      var anA=opts.aidUid?findNode(opts.aidUid):null;
      if(opts.aidUid&&(!anA||findOwnerPid(opts.aidUid)!==pid))
        throw new Error('El grupo que aporta la accion debe ser tuyo');
      if(!anA)anA=firstUsableAid(pid,function(cc){return wantN.indexOf(cc.name)>=0;});
      if(!anA)throw new Error(c.name+' necesita una accion de uno de: '+wantN.join(', '));
      pl.illumTokens--;
      spendGroupToken(pid,anA.uid);
      var wantV=(typeof eff.value==='number')?eff.value:1;
      ndA.powerOverride=wantV;
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log('ANGST: Poder de '+mcA.name+' reducido permanentemente a '+wantV+' (accion de '+card(anA.cardId).name+')');
      break;}
    /* P1-017 — DICTATORSHIP (239). "Play this card during your turn, on any Nation
       which you control. This is an action for that Nation or its master. It
       becomes Violent, if it was not already. Link this card to the Nation."
       Es la primera carta del mazo que exige un cambio de IDEOLOGIA a nivel de
       nodo. Antes era IMPOSIBLE: el motor no tenia almacenamiento de alineaciones
       por grupo y las leia de la carta inmutable en mas de 20 sitios, asi que
       "it becomes Violent" no tendria efecto en ningun calculo posterior
       (fuerza, ayuda, oposicion, doble de las metas, veto de Shangri-La).
       P1-017 creo nodeAligns()/nodeAttrs() y migro los 15 sitios de lectura.
       OJO: esta carta NO esta en la lista `instant` de la cabecera de playPlot
       porque el texto dice "during your turn", no "at any time": asi que el veto
       `if(S.attack)` no hace falta y requireOwnMain ya garantiza el turno.
       El texto dice "if it was not already", asi que se comprueba antes de anadir
       y no se duplica la ideologia. `alignsAdded` es ADICION (union), no reemplazo,
       lo que ademas permite que Backlash (200) deshaga el cambio sin saber que
       carta lo produjo. */
case 'force_align':{
      /* L2 / P1-028 — LAS NUEVE CARTAS DE "FORZAR UNA ALINEACION".
         Assertiveness Training (198), Fundie Money (264), Jake Day (290), Kinder and
         Gentler (295), Liberal Agenda (301), Nationalization (323), Power Corrupts
         (340), Privatization (345) y Straighten Up (376).

         El texto impreso es identico en las nueve salvo los dos alineamientos:
           "It requires action(s) by either the Illuminati, or <X> group(s) with a
            total Power equal to the Resistance of the target group, doubled if the
            group is currently <opposite>. Add bonuses for its closeness to the
            Illuminati if it belongs to a rival! The target becomes permanently <X>.
            If it was <opposite>, that alignment is lost. Keep this card, with a link
            to the target."
         Ver las 5 DECLARACIONES en el comentario de FORCE_FX (gen_cards.js). */
      var ndF=findNode(targetUid);
      if(!ndF)throw new Error(c.name+': elige un grupo objetivo');
      var tcF=card(ndF.cardId);
      if(!tcF)throw new Error(c.name+': el objetivo no es una carta');
      var ownerF=findOwnerPid(targetUid);
      if(ownerF==null)throw new Error(c.name+': ese grupo ya no esta en juego');
      /* El Illuminati es la raiz de la estructura y no es un grupo con ideologia
         propia que forzar: su poder se trata aparte (llamadas de Illustrate). */
      if(tcF.type==='illuminati')throw new Error(c.name+': no se puede forzar la alineacion de un Illuminati');
      /* El texto no dice "una Nacion" ni ningun otro filtro de tipo: el objetivo es
         "the target group", cualquiera. Por eso esta carta no lleva targetAttr. */
      var fA=eff.forceAlign;
      var oA=eff.oppAlign||null;
      var beforeF=nodeAligns(ndF,tcF);

      /* --- COSTE DINAMICO (declaracion 1) -------------------------------
         resistance del objetivo, DOBLE si tiene la alineacion opuesta. No hay
         numero fijo que leer de la carta porque el texto lo define en funcion del
         objetivo; por eso esta carta no usa minPower. */
      var costF=nodeResistance(ndF,tcF);
      var doubledF=false;
      if(oA&&beforeF.indexOf(oA)>=0){costF=costF*2;doubledF=true;}
      /* --- "Add bonuses for its closeness to the Illuminati if it belongs to a
             rival!" (declaracion 2) ---------------------------------------
         Las reglas oficiales distinguir "closeness to the Illuminati" (bonificacion
         de DEFENSA) de "common alignments with its master" (aumentan la
         Resistencia). Se suma el bloque de defensa, y SOLO si el objetivo es de un
         rival: sobre un grupo propio no hay "cercania a un rival". */
      var closeF=0;
      if(ownerF!==pid)closeF=closenessDefenseBonus(ownerF,ndF,tcF,null,null);
      costF=costF+closeF;

      /* --- PAGO: "either the Illuminati, or <X> group(s) with a total Power" ---
         El Illuminati es la via rapida (UNA ficha, sea cual sea el coste: asi lo
         dicen las nueve cartas, "by EITHER the Illuminati, or ..."). La via de los
         grupos es la que tiene el matiz de plan.md: se gasta UNA ficha por grupo
         hasta que la SUMA de poderes alcanza el coste, no todas las fichas de
         todos los grupos. Un grupo ya no puede repetir porque su ficha por turno
         es una sola y declararla la gasta. */
      var paidF=null;
      if(pl.illumTokens>=1){pl.illumTokens--;paidF={via:'illuminati',groups:[]};}
      else{
        var needF=costF;
        var pickedF=[];
        walk(pl.structure,function(n){
          if(needF<=0)return;
          if(n===pl.structure)return;
        if(noTokensFlag(n))return;
          if(!n.tokens||n.tokens<1)return;
          var nc=card(n.cardId);
          if(!nc)return;
          if(nodeAligns(n,nc).indexOf(fA)<0)return;
          spendGroupToken(pid,n.uid);
          pickedF.push({uid:n.uid,name:nc.name,power:curPower(n)});
          needF-=curPower(n);
        });
        if(needF>0){
          if(!pickedF.length)
            throw new Error(c.name+': necesitas '+costF+' de Poder de grupos '+cap(fA)+' o una accion de tu Illuminati, y no tienes ninguna de las dos');
          throw new Error(c.name+': necesitas '+costF+' de Poder de grupos '+cap(fA)+'; tus grupos sin ficha solo aportan '+((costF-needF))+' (accion del Illuminati: sin fichas)');
        }
        paidF={via:'groups',groups:pickedF};
      }

      /* --- EFECTO (declaracion 3) -----------------------------------------
         "The target becomes permanently <X>" -> alignsAdded (ya existe desde
         P1-017 y es la semantica de union).
         "If it was <opposite>, that alignment is lost" -> alignsRemoved, el filtro
         nuevo de nodeAligns. Si el objetivo no tenia la opuesta, no se registra
         nada: registrar una resta que no aplica dejaria rastro para Backlash (200)
         sin motivo. */
      if(!Array.isArray(ndF.alignsAdded))ndF.alignsAdded=[];
      var gainedF=beforeF.indexOf(fA)<0;
      if(gainedF)ndF.alignsAdded.push(fA);
      var lostF=false;
      if(oA&&beforeF.indexOf(oA)>=0){
        if(!Array.isArray(ndF.alignsRemoved))ndF.alignsRemoved=[];
        ndF.alignsRemoved.push(oA);
        lostF=true;
      }
      /* --- Privatization (345): "and if it was a Dictatorship, it is no longer".
             Requiere la marca que P1-028 le puso a la carta Dictatorship. */
      var lostDictF=false;
      if(eff.noDictatorship&&ndF.dictatorship){
        ndF.dictatorship=false;
        ndF.powerMods=(ndF.powerMods||[]).filter(function(m){return m.name!=='Dictatorship';});
        lostDictF=true;
      }
      /* --- "Keep this card, with a link to the target" (declaracion 4).
             No hace falta tocar la pila de descarte: el chequeo linkedHere que
             introdujo P1-025 al final de E.playPlot ya deja fuera de ella una Plot
             linkeada, que es exactamente lo que pide el texto. */
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});

      log(c.name+': '+tcF.name+' ('+S.players[ownerF].name+') se convierte permanentemente en '+cap(fA)
        +(lostF?(' y pierde '+cap(oA)):'')+(lostDictF?' y deja de ser Dictatorship (y pierde el +2 de Poder)':'')
        +' · coste '+costF+(doubledF?' (doblado: era '+cap(oA)+')':'')+(closeF?(' +'+closeF+' de cercania'):'')
        +' · pagado con '+(paidF.via==='illuminati'?'una accion del Illuminati'
            :(paidF.groups.map(function(g){return g.name;}).join(' + '))));
      lastResult={ok:true,forced:tcF.name,owner:S.players[ownerF].name,
        align:fA,opp:oA,wasOpposite:lostF,lostDictatorship:lostDictF,gained:gainedF,
        cost:costF,doubled:doubledF,closeness:closeF,paidWith:paidF};
      break;}
    case 'dictatorship':{
      var ndD=findNode(targetUid);
      if(!ndD)throw new Error(c.name+': elige una Nacion de tu estructura');
      var mcD=card(ndD.cardId);
      if(!mcD)throw new Error('El objetivo no es una carta');
      /* 1) el texto dice "on any Nation": filtro de atributo nation */
      if(eff.targetAttr&&!hasAttr(mcD,eff.targetAttr,ndD))
        throw new Error(c.name+' solo se usa sobre una Nacion, y '+mcD.name+' no lo es');
      /* 2) "which you control" */
      if(findOwnerPid(targetUid)!==pid)
        throw new Error(c.name+': la Nacion debe ser tuya ("any Nation which you control")');
      /* 3) "This is an action for that Nation or its master": la ficha la gasta
            la Nacion si la tiene; si no, la gasta su master (el Illuminati), que
            es literalmente lo que dice el texto. El master NO es un nodo con
            `tokens` (su accion es pl.illumTokens), asi que no se puede pasar por
            spendGroupToken: se descuenta de ahi directamente. */
      var usedMaster=false;
      if(ndD.tokens!=null&&ndD.tokens>=1)spendGroupToken(pid,targetUid);
      else if(pl.illumTokens>=1){pl.illumTokens--;usedMaster=true;}
      else throw new Error(c.name+': la Nacion no tiene Action token y tu Illuminati tampoco');
      /* 4) "It becomes Violent, if it was not already" */
      var addD=eff.addAlign||'violent';
      var alreadyD=nodeAligns(ndD,mcD).indexOf(addD)>=0;
      if(!alreadyD){
        if(!Array.isArray(ndD.alignsAdded))ndD.alignsAdded=[];
        ndD.alignsAdded.push(addD);
      }
      /* P1-028 — "The target is now a Dictatorship. It gets +2 Power."
         Esta carta estaba implementada a MEDIAS: guardaba el link y el +0 del
         "becomes Violent", pero NO ponia ninguna marca de Dictatorship ni aplicaba
         el +2 de Poder impreso. Dos consecuencias reales: (a) la clausula de
         Privatization (345) "and if it was a Dictatorship, it is no longer" no
         tenia nada contra lo que comprobar, y (b) el +2 se perdia en silencio
         mientras la carta figuraba como implementada. Ahora: marca `dictatorship`
         para que la compruebe 345, y `powerMods` para el +2 (aditivo y apilable,
         a diferencia de powerOverride que es un valor absoluto). */
      if(!ndD.dictatorship){
        ndD.dictatorship=true;
        if(!Array.isArray(ndD.powerMods))ndD.powerMods=[];
        ndD.powerMods.push({name:'Dictatorship',v:2});
      }
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:targetUid});
      log('DICTATORSHIP: '+mcD.name+(alreadyD?' ya era Violent. ':' se vuelve Violent. ')
        +'Ahora es una Dictatorship: +2 de Poder. '
        +'Carta linkeada (accion de '+(usedMaster?illuCard(pid).name:mcD.name)+')');
      break;}
    case 'zap':{
      for(var q=0;q<S.players.length;q++){
        if(q===pid)continue;
        var hit=findInTree(S.players[q].structure,targetUid);
        if(hit){walk(S.players[q].structure,function(n){n.zapped=true;});
          log('ZAP sobre toda la estructura de '+S.players[q].name);break;}
      }
      break;}
    /* L24 - COMBINAR DOS ATAQUES DEL MISMO TIPO SOBRE EL MISMO OBJETIVO.
     *
     * IMPRESO (251 Combined Disasters): 'you may combine two Disasters on the same
     * target! You must play both of the Disaster cards, as well. Pick one Disaster
     * to be the main one, and follow all the instructions on its card. Add the
     * Power (but none of the other effects) of the other Disaster.'
     * (380 Spasm of Violence es la MISMA frase con 'Assassinations').
     *
     * PRECEDENTE EXACTO: el bloque `case 'assassination': case 'disaster':` de este
     * mismo switch, que es el unico camino del motor para un Instant Attack to
     * Destroy hecho por un Plot (P1-016). Se clona entero y solo se anade la
     * cunning de la carta SEGUNDA.
     *
     * DECLARACION DE INTERPRETACION:
     *  - 'Pick one to be the MAIN one, and follow ALL the instructions on its
     *    card' -> el ataque se evalua con el efecto de la MAIN (sus clausulas
     *    power, su destroyMargin, su restriccion de objetivo y su coste). Por eso
     *    se le pasa `cMain` a announcePlotInstantAttack y NO se le pasa cOth.
     *  - 'Add the Power (but none of the other effects)' -> se suma SOLO
     *    plotPowerFor() de la SEGUNDA contra el mismo objetivo. Sus extras
     *    (addSummonerPower, mayAddPowerFromAligns, onPlay, altUse) NO se suman:
     *    eso es exactamente lo que el imprimirme excluye.
     *  - 'You must play both of the Disaster cards, as well' -> se exigen las DOS
     *    cartas en tu mano, de kind comboType y DISTINTAS entre si, y las dos
     *    salen de la mano al resolverse.
     *  - TIMING: el impreso no dice 'at any time', luego NO entra en la lista
     *    `instant`: exige su propio turno (requireOwnMain, yavalidado arriba).
     *  - LO QUE NO SE APLICA (declarado): el uso alternativo (P1-021) de
     *    cualquiera de las dos, porque un combinado es un ataque NUEVO y no un
     *    ataque en curso al que se le anade un bonus.
     */
    case 'combo_attack':{
      var ct24=eff.comboType;
      var nm24=ct24==='disaster'?'Disaster cards':'Assassination cards';
      /* --- VALIDACION ENTERA antes de mutar nada (leccion de atomicidad) --- */
      if(!targetUid)
        throw new Error(c.name+': "on the same target" — elige el objetivo del ataque combinado');
      var mi24=opts.mainCardId,oi24=opts.otherCardId;
      if(mi24==null||oi24==null)
        throw new Error(c.name+': "You must play both of the '+nm24+', as well" — elige la MAIN y la SEGUNDA');
      if(mi24===oi24)
        throw new Error(c.name+': "combine two" '+nm24+' — la MAIN y la SEGUNDA tienen que ser dos cartas DISTINTAS');
      var hm24=0,ho24=0,h24;
      for(h24=0;h24<pl.hand.length;h24++){ if(pl.hand[h24]===mi24)hm24++; if(pl.hand[h24]===oi24)ho24++; }
      if(!hm24||!ho24)
        throw new Error(c.name+': "You must play both of the '+nm24+', as well" — de las dos cartas, al menos una no esta en tu mano');
      var cM24=card(mi24),cO24=card(oi24);
      if(!cM24||!cM24.effect||cM24.effect.kind!==ct24)
        throw new Error(c.name+': la carta MAIN tiene que ser una de las '+nm24+' (elegiste '+(cM24?cM24.name+', que es de tipo "'+((cM24.effect||{}).kind||'?')+'"':'nada')+')');
      if(!cO24||!cO24.effect||cO24.effect.kind!==ct24)
        throw new Error(c.name+': la carta SEGUNDA tiene que ser una de las '+nm24+' (elegiste '+(cO24?cO24.name+', que es de tipo "'+((cO24.effect||{}).kind||'?')+'"':'nada')+')');
      /* --- MUTACION --- */
      var ann24=announcePlotInstantAttack(pid,cM24,targetUid,opts);
      var pw24=plotPowerFor(cO24.effect,ann24.tc,10,ann24.nd);
      ann24.power+=pw24;
      ann24.str=ann24.power-ann24.defPower-ann24.pos;
      ann24.notes.push('+'+pw24+' de '+cO24.name+' — solo su Poder: "Add the Power (but none of the other effects)"');
      var q24=pl.hand.indexOf(mi24); if(q24>=0)pl.hand.splice(q24,1);
      var w24=pl.hand.indexOf(oi24); if(w24>=0)pl.hand.splice(w24,1);
      if(reactionWindowOpen(ann24)){
        S.pendingAttack={pid:pid,cardIdx:c.idx,cardName:c.name,tUid:targetUid,tc:ann24.tc,ann:ann24,cancelled:null};
        log(c.name+': '+cM24.name+' + '+cO24.name+' contra '+ann24.tc.name+': ventana de reaccion abierta (fuerza '+ann24.str+')');
        lastResult={ok:null,pending:true,strength:ann24.str,power:ann24.power,defense:ann24.defPower,
          target:ann24.tc.name,plot:c.name,main:cM24.name,other:cO24.name,addedPower:pw24,notes:ann24.notes};
      }else{
        lastResult=applyPlotInstantAttack(ann24);
        lastResult.main=cM24.name;lastResult.other=cO24.name;lastResult.addedPower=pw24;
      }
      break;}
    case 'assassination':
    case 'disaster':{
      /* P1-021 — USO ALTERNATIVO. El texto impreso de dos Disaster trae una
         SEGUNDA forma de usarse que no es el ataque instantáneo:
           Atomic Monster (199): "Or play at any time to give +10 to any attack
             to destroy the Robot Sea Monsters or the Nuclear Power Companies!"
           Plague of Demons (336): la misma forma contra grupos Magic.
         El dato ya lo declaraba en effect.altUse={kind:'destroy_bonus',
         targetNames|targetAttr, bonus} y el motor lo IGNORABA por completo (0
         coincidencias de 'altUse' en todo el fichero antes de este lote), así que
         esa segunda mitad de la carta era decorativa.
         Es mecánica identica a la familia +10 (P1-012) pero filtrando por NOMBRE
         o ATRIBUTO en vez de ideología, y sólo contra ataques a DESTRUIR, nunca a
         controlar. Se apoya en A.boosts, que computeStrength ya suma en la rama
         de destruccion: det.boosts entra con signo + en la formula de total, y la
         invariante de esa formula (ver prueba P1-005) no se toca. No se gasta
         ficha: el texto no dice "this is an action for...", igual que las +10. */
      if(opts.altUse){
        if(!eff.altUse||eff.altUse.kind!=='destroy_bonus')
          throw new Error(c.name+' no tiene un uso alternativo de tipo destroy_bonus');
        var A2=S.attack;
        if(!A2||A2.resolved)
          throw new Error(c.name+': el uso alternativo solo funciona durante un ataque en curso');
        if(A2.type!=='destroy')
          throw new Error(c.name+': el uso alternativo solo refuerza ataques a DESTRUIR');
        var n2=A2.targetUid?findNode(A2.targetUid):null;
        if(!n2)throw new Error('El ataque en curso no tiene un objetivo en juego');
        var tc2=card(n2.cardId);
        if(!tc2)throw new Error('El objetivo del ataque no se puede resolver');
        var okAlt=false;
        if(eff.altUse.targetNames){
          /* El dato guarda identificadores normalizados en minusculas ('japan',
             'robotseamonsters') mientras card().name conserva las mayusculas del
             impreso. Se normalizan LOS DOS LADOS: comparar en crudo es
             exactamente el bug P1-020 que acaba de corregir plotPowerFor. */
          var want2=String(tc2.name).toLowerCase().replace(/[^a-z0-9]/g,'');
          for(var w2=0;w2<eff.altUse.targetNames.length;w2++){
            if(String(eff.altUse.targetNames[w2]).toLowerCase().replace(/[^a-z0-9]/g,'')===want2){okAlt=true;break;}
          }
        }else if(eff.altUse.targetAttr){
          okAlt=hasAttr(tc2,eff.altUse.targetAttr,n2);
        }
        if(!okAlt)throw new Error(c.name+': el uso alternativo no refuerza un ataque a destruir contra '+tc2.name);
        var b2=(typeof eff.altUse.bonus==='number')?eff.altUse.bonus:10;
        A2.boosts.push({name:c.name,v:b2});
        log(pl.name+' usa '+c.name+' como alternativa: +'+b2+' a un ataque a destruir contra '+tc2.name);
        lastResult={ok:null,altUse:true,bonus:b2,target:tc2.name,plot:c.name};
        break;
      }
      if(!targetUid)throw new Error(eff.kind==='assassination'?'Elige una Personality objetivo':'Elige un Place objetivo');
      /* P1-016: VENTANA DE REACCION. Antes esta linea anunciaba, gastaba los
         costes, tiraba los dados y destruia, todo seguido y sin salida. Ahora se
         ANUNCIA primero; si hay alguien que pueda cancelar de verdad se deja el
         ataque pendiente en S.pendingAttack, y si no, se resuelve en el acto
         exactamente igual que hasta ahora. Ver reactionWindowOpen() para el
         porque de esa decision, que es de diseño y no de regla. */
      var annI=announcePlotInstantAttack(pid,c,targetUid,opts);
      if(reactionWindowOpen(annI)){
        S.pendingAttack={pid:pid,cardIdx:c.idx,cardName:c.name,tUid:targetUid,
                         tc:annI.tc,ann:annI,cancelled:null};
        log(c.name+' se anuncia contra '+annI.tc.name+': ventana de reaccion abierta (fuerza '+annI.str+')');
        lastResult={ok:null,pending:true,strength:annI.str,power:annI.power,
                    defense:annI.defPower,target:annI.tc.name,plot:c.name,notes:annI.notes};
      }else{
        lastResult=applyPlotInstantAttack(annI);
      }
      break;}
    case 'goal':{
      /* P1-010: una Goal card NO se juega. Las reglas dicen que se REVELA al
         declarar victoria (inwo_rules_extracted.txt:979-991 y
         librarian_result.txt:2186). El camino correcto es declareGoalVictory. */
      throw new Error('"'+c.name+'" es una Goal card: no se juega, se revela al declarar victoria');}
    case 'nwo':{
      /* one per color max — replace old same-color */
      pl.exposedPlots=pl.exposedPlots.filter(function(ix){
        var oc=C.cards[ix];
        if(oc.effect&&oc.effect.kind==='nwo'&&oc.effect.color&&eff.color&&oc.effect.color===eff.color){
          discardPlot(ix,pid);log('NWO reemplazada: '+oc.name);return false;
        }
        return true;
      });
      pl.exposedPlots.push(handIdx);
      log('NWO en juego: '+c.name+' ('+(eff.color||'?')+')');break;}
    case 'cropcircles':{
      /* L29 — 232 Crop Circles: "Play this card when you are entitled to draw
         either Plot or Group cards. You have 30 seconds to look through one deck
         and choose as many cards as you are currently entitled to draw. You must
         reshuffle the deck afterward. This costs an action from a Magic group."
         Busqueda de mazo en fase de robo: max = derecho de robo VIGENTE sobre el
         mazo elegido (1 si no se ha robado de el este turno, 0 si ya). El pool
         es una copia; las cartas siguen en el mazo hasta resolvePendingDraw. */
      if(pl.flags.noDrawTurn)
        throw new Error(c.name+': no puedes robar este turno');
      if(S.pendingDraw)
        throw new Error('Primero resuelve la eleccion de robo pendiente');
      var ccDeck=opts.deck==='group'?'group':'plot';
      var ccEnt=ccDeck==='group'?!pl.flags.groupDrawn:(!pl.flags.plotDrawn&&!plotDrawBlocked(pid));
      if(!ccEnt)
        throw new Error(c.name+': no tienes derecho a robar del mazo de '+ccDeck+' este turno');
      var ccDk=ccDeck==='group'?S.groupDeck:S.plotDeck;
      if(!ccDk.length)throw new Error('El mazo de '+ccDeck+' esta vacio');
      var aaC=opts.aidUid?findNode(opts.aidUid):null;
      if(opts.aidUid&&(!aaC||findOwnerPid(opts.aidUid)!==pid))
        throw new Error('El grupo que aporta la accion debe ser tuyo');
      if(!aaC)aaC=firstUsableAid(pid,function(cq,nq){return hasAttr(cq,'magic',nq);});
      if(!aaC)throw new Error(c.name+' requiere una accion de un grupo Magic');
      spendGroupToken(pid,aaC.uid);
      S.pendingDraw={kind:'cropcircles',byPid:pid,deckName:ccDeck,max:1,
                     pool:ccDk.slice(),hookCard:c.name,hookUid:null};
      log(c.name+': '+S.players[pid].name+' busca en el mazo de '+ccDeck+' y lo remezclara');
      break;}
    case 'bribery':
    case 'computervirus':
    case 'murphyslaw':
    case 'timewarp':
    case 'mistakenidentity':
    case 'fnord':
    case 'mothersmarch':{
      /* P1-024 — CARTAS DE RODADERO. A diferencia de P1-016 (que reaccionan a un
         ataque ANUNCIADO, antes de los dados), estas seis reaccionan a un
          RODADERO ya tirado y todavia sin aplicar: "Play immediately after any
          die roll". Por eso exigen S.pendingRoll abierto. La condicion impresa
          ("despues de un exito", "solo contra un Assassination", "por otro
          jugador", "que la tirada sea tuya") YA esta comprobada en
          rollReactionAllowed(), que openRollWindow
          usaba para construir P.responders; aqui solo corresponde el COSTE y la
          MUTACION del rodadero. El objetivo no se elige: es la carta la que
          modifica el numero, no a quien se ataca. */
      if(!S.pendingRoll)
        throw new Error(c.name+': no hay ningun rodadero que reaccionar');
      var pR=S.pendingRoll;
      var allR=rollReactionAllowed(eff,pid,pR);
      if(!allR.ok)throw new Error(c.name+': '+allR.why);
      var elR=eff.requireAttrAny||[];
      if(eff.illumTokenAll){
        if(pl.illumTokens<1)throw new Error(c.name+' requiere al menos 1 ficha de accion de tu Illuminati');
        pl.illumTokens=0;   /* "all Action tokens currently on your Illuminati" */
      }else if(elR.length){
        /* "any Science, Space or Computer group" = disyuncion de atributos:
           basta con que el grupo tenga UNO de los tres. */
        var aR=opts.aidUid?findNode(opts.aidUid):null;
        if(opts.aidUid&&(!aR||findOwnerPid(opts.aidUid)!==pid))
          throw new Error('El grupo que aporta la accion debe ser tuyo');
        if(!aR)aR=firstUsableAid(pid,function(cc,nn){
          return elR.some(function(a){return hasAttr(cc,a,nn);});
        });
        if(!aR)throw new Error(c.name+' necesita una accion de un grupo con algun atributo de: '+elR.join(', '));
        spendGroupToken(pid,aR.uid);
      }else if(eff.minPower){
        var aP=opts.aidUid?findNode(opts.aidUid):null;
        if(opts.aidUid&&(!aP||findOwnerPid(opts.aidUid)!==pid))
          throw new Error('El grupo que aporta la accion debe ser tuyo');
        if(!aP)aP=firstUsableAid(pid,function(cc){return (cc.power||0)>=eff.minPower;});
        if(!aP)throw new Error(c.name+' necesita una accion de un grupo con Poder >= '+eff.minPower);
        spendGroupToken(pid,aP.uid);
      }else if(eff.costTopGroupOr2){
        /* L29 — Fnord! (258): "you must discard your top Group card, or any two
           Group cards from your hand". "This does not count as an action": no
           gasta ficha. Pago por IDENTIDAD (patron P1-059): se sacan los indices
           de catalogo de las posiciones de mano y se borran con indexOf. */
        var payF=opts.pay||{};
        if(payF.mode==='top'){
          if(!S.groupDeck.length)
            throw new Error(c.name+': el mazo de Grupos esta vacio; paga con dos Grupos de tu mano');
          var topF=S.groupDeck.pop();
          S.groupDiscard.push(topF);
          log(c.name+': '+S.players[pid].name+' descarta la carta de Grupo superior ('+card(topF).name+')');
        }else if(payF.mode==='hand'&&Array.isArray(payF.handIdx)&&payF.handIdx.length===2){
          var h1F=payF.handIdx[0],h2F=payF.handIdx[1];
          if(h1F===h2F)throw new Error('Las dos cartas a descartar deben ser distintas');
          var g1F=pl.hand[h1F],g2F=pl.hand[h2F];
          if(g1F===undefined||g2F===undefined)throw new Error('Posicion de mano invalida');
          if(C.cards[g1F].type!=='group'||C.cards[g2F].type!=='group')
            throw new Error(c.name+': las dos cartas de la mano deben ser Grupos');
          [g1F,g2F].forEach(function(giF){
            var qF=pl.hand.indexOf(giF);
            if(qF>=0)pl.hand.splice(qF,1);
            S.groupDiscard.push(giF);
          });
          log(c.name+': '+S.players[pid].name+' descarta dos Grupos de su mano');
        }else{
          throw new Error(c.name+' requiere pagar: la carta de Grupo de la cima del mazo, o dos Grupos de tu mano');
        }
      }
      if(eff.kind==='mistakenidentity'){
        pR.cancelled={pid:pid,name:S.players[pid].name,cardName:c.name};
        log(c.name+': el '+pR.klass+' de '+S.players[pR.pid].name+' contra '+pR.target+' pasa a ser fallo automatico');
        lastResult={ok:false,cancelled:true,reason:'cancelado por '+c.name,plot:c.name,
                    target:pR.target,roll:null,margin:null,destroyed:false,
                    notes:['Automatic failure por '+c.name]};
      }else if(eff.kind==='timewarp'||eff.kind==='mothersmarch'||eff.kind==='fnord'){
        pR.reroll={pid:pid,cardName:c.name,penalty:(eff.kind==='mothersmarch'?-4:0)};
        log(c.name+': '+S.players[pR.pid].name+' debe repetir el rodadero'+
            (eff.kind==='mothersmarch'?' con una penalizacion de -4':'')+
            (eff.kind==='timewarp'?(' y roba una carta de Grupo '+S.players[pid].name):''));
        lastResult={ok:null,reroll:true,plot:c.name,target:pR.target,roll:pR.roll,
                    reason:'rodadero repetido'+(eff.kind==='mothersmarch'?' a -4':'')};
      }else{
        var oldR=pR.roll,newR=pR.roll;
        if(eff.kind==='bribery')newR=2;
        else if(eff.kind==='murphyslaw')newR=12;
        else{var d=Number(opts.rollDelta);if(!(d===1||d===2))d=-2;newR=pR.roll+d;}
        if(newR<2)newR=2;if(newR>12)newR=12;
        pR.roll=newR;
        pR.mods.push({card:c.name,from:oldR,to:newR});
        log(c.name+': el rodadero de '+pR.label+' cambia de '+oldR+' a '+newR);
        lastResult={ok:null,mod:true,plot:c.name,target:pR.target,roll:newR,from:oldR,
                    reason:'rodadero modificado a '+newR};
      }
      break;}
/* ===== L1 — TOKEN-GIFT (11 cartas) =====
     * "Place an Action token on each of your <X> groups."
     *
     * Es la primera familia del plan.md con UN efecto y VARIOS filtros, asi que
     * el filtro va en los datos (`eff.giftAlign` / `eff.giftAttr`) y el motor es
     * uno solo. Dos planos, dos campos, porque el mazo los usa de verdad: diez de
     * las once filtran por IDEOLOGIA y Bank Merger (201) filtra por el atributo
     * `bank`, que no es ninguna de las diez ideologias (§23). Habria sido un
     * error de P1-018 otra vez mirar `c.alignments` para todo.
     *
     * ALCANCE: toda la estructura de Poder, recursivamente, titeres incluidos —
     * el texto dice "your groups" y nada mas. Se recorre con `walk`, igual que
     * `firstUsableAid` y que el `case 'zap'`.
     *
     * `tokens = 1` y NO `tokens++`: la carta PONE la ficha de accion, no multiplica
     * fichas. Asi el "which does not already have one" de las diez cartas normales
     * se cumple solo, y el "even those which already have an Action token" de Bank
     * Merger queda como el recordatorio redundante que el texto impreso es.
     *
     * "does not benefit groups which are suffering from the effect of any card or
     * special ability that prevents them from getting Action tokens" se implementa
     * con el mismo conjunto de banderas que `firstUsableAid` usa para "puede
     * actuar" (devastated/paralyzed/zapped/actionStripped). Es el unico predicado
     * de "no puede recibir fichas" que existe, y no se inventa un segundo.
     *
     * SIN COSTE: su texto no imprime ninguno. No es un descuido. */
    /* ==========================================================================
   L3a - BULK-POWER (datos en gen_cards.js; aqui solo se ejecuta)
   --------------------------------------------------------------------------
   Ver el bloque BULK_FX de gen_cards.js para la gramatica de clausulas y las
   CINCO declaraciones de interpretacion. Aqui solo hay codigo.

   POR QUE `resistanceMods` Y NO `resistanceOverride`
   `nodeResistance` ya tenia `resistanceOverride`, pero ese campo es un VALOR
   ABSOLUTO (lo usa Anguish para fijar la Resistencia a 1). Estas cartas dicen
   "+1", "+3", "-1": hacen falta deltas apilables, igual que `powerMods` para el
   Poder. Por eso se anaden los dos campos y no se reutiliza el existente.

   ========================================================================== */
case 'bulk_power':{
      lastResult = applyBulkPower(pid, c, eff); break;}
    /* ===== L3b - LAS CUATRO CARTAS DE plan.md "L3b — APLAZADO" =====
       Cada una tiene su propio kind porque no comparten mecanica (criterio de
       plan.md §0.1). Las siete interpretaciones declaradas estan en el bloque
       L3B_FX de gen_cards.js; aqui solo se recuerda la que mas afecta al
       comportamiento: la caducidad NO se comprueba con un flag propio en cada
       caso, sino con `untilTurn` en el NODO y un unico vaciado en
       E.beginTurn (expireTurnFlags). */
    case 'def_triple':{
      /* 268 Good Polls — "Until the beginning of your next turn, the Power and
         Resistance for all your groups of ANY CHOSEN alignment is tripled, for
         defense only".
         La UI elige un NODO, no una alineacion (interpretacion 1): se apunta a
         cualquiera de los grupos propios de esa alineacion y se toma la PRIMERA
         de sus `nodeAligns`. El triple NO se aplica aqui: se escribe en el nodo
         de cada grupo de esa alineacion y lo consumen computeStrength (control
         -> Resistencia) y computeStrength (destroy -> Poder). */
      var ndT=findNode(targetUid);
      if(!ndT)throw new Error(c.name+': elige un grupo propio de la alineacion que quieres triplicar');
      if(findOwnerPid(targetUid)!==pid)throw new Error(c.name+': "all YOUR groups" — el grupo que eliges debe ser tuyo');
      var tcT=card(ndT.cardId);
      if(!tcT)throw new Error(c.name+': el objetivo no es una carta');
      var alT=nodeAligns(ndT,tcT)[0];
      if(!alT)throw new Error(c.name+': '+tcT.name+' no tiene ninguna alineacion con la que trabajar');
      var untilT=S.turn+S.players.length;
      var hitT=[];
      walk(pl.structure,function(n){
        if(n===pl.structure)return;
        var ncT=card(n.cardId);
        if(!ncT)return;
        if(nodeAligns(n,ncT).indexOf(alT)<0)return;
        n.defTriple={name:c.name,untilTurn:untilT};
        hitT.push(ncT.name);
      });
      if(!hitT.length)throw new Error(c.name+': no tienes ningun grupo '+alT);
      log(c.name+': la defensa de tus '+hitT.length+' grupo(s) '+alT+' se triplica hasta el comienzo de tu proximo turno');
      lastResult={ok:true,defTriple:true,card:c.name,align:alT,mul:eff.mul||3,
                  untilTurn:untilT,groups:hitT};
      break;}
    case 'solidarity_x2':{
      /* L35 — 398 Solidarity: "Double the Resistance of all groups". Efecto
         global y PERMANENTE mientras la carta este en juego: se marca el nodo
         (n.solidarityX2) y nodeResistance lo multiplica. */
      var hitsS35=[];
      S.players.forEach(function(qS35){
        walk(qS35.structure,function(nS35){
          if(!countsForGoals(nS35))return;
          nS35.solidarityX2=true;hitsS35.push(card(nS35.cardId).name);
        });
      });
      log(c.name+': la Resistencia de '+hitsS35.length+' grupo(s) se DUPLICA');
      lastResult={ok:true,card:c.name,solidarity:true,groups:hitsS35};
      break;}
    case 'light_no_opposed':{
      /* L35 — 331 A Thousand Points of Light: "Opposed alignments now have no
         effect either on attempts to control or attempts to destroy". El flag
         global lo consultan los DOS bucles de computeStrength (los +4 por
         alineacion identica siguen). */
      S.thousandLight=true;
      log(c.name+': las alineaciones opuestas dejan de penalizar (control y destruir)');
      lastResult={ok:true,card:c.name,thousandLight:true};
      break;}
    case 'corporate_double':{
      /* L35 — 286 The Corporate Masters: "Any Corporate group with a Power of 4
         or more counts double toward your total number of groups". Flag del
         jugador; countControlled hace la segunda pasada. */
      pl.flags.corpMasters=true;
      log(c.name+': tus Corporate groups con Poder 4+ cuentan doble hacia tu total de grupos');
      lastResult={ok:true,card:c.name,corpMasters:true};
      break;}
    case 'spokesman_link':{
      /* L35 — 051 Celebrity Spokesman: DOS objetivos (Personality + Organization).
         "The Power of the Personality is increased to 4" = floor, no override:
         un Poder 6 se queda 6. "The bonus is lost if either card is captured or
         destroyed" — limpieza en applyAttackResult (captura) y destroyGroup. */
      var pUidS35=opts&&opts.personalityUid,oUidS35=opts&&opts.orgUid;
      if(!pUidS35||!oUidS35)throw new Error(c.name+': faltan objetivos (personalityUid y orgUid)');
      var ndP=findNode(pUidS35);
      if(!ndP||findOwnerPid(pUidS35)!==pid)throw new Error(c.name+': la Personality debe ser tuya');
      var ccP=card(ndP.cardId);
      if(!ccP||ccP.subtype!=='personality')throw new Error(c.name+': el primer objetivo debe ser una Personality');
      var ndO=findNode(oUidS35);
      if(!ndO)throw new Error(c.name+': el Organization no existe');
      var ccO=card(ndO.cardId);
      if(!ccO||ccO.subtype!=='organization')throw new Error(c.name+': el segundo objetivo debe ser un Organization');
      if(hasAttr(ccO,'secret',ndO))throw new Error(c.name+': el Organization no puede ser Secret');
      if(hasAttr(ccO,'government',ndO))throw new Error(c.name+': el Organization no puede ser Government');
      var alP=nodeAligns(ndP,ccP),alO=nodeAligns(ndO,ccO);
      for(var iS35=0;iS35<alP.length;iS35++){
        for(var jS35=0;jS35<alO.length;jS35++){
          if(isOpposite(alP[iS35],alO[jS35]))throw new Error(c.name+': alineaciones opuestas entre '+ccP.name+' y '+ccO.name);
        }
      }
      ndP.powerFloor=4;ndP.spokesmanOf=oUidS35;
      log(c.name+': '+ccP.name+' queda enlazado a '+ccO.name+' (su Poder sube a 4 como minimo)');
      lastResult={ok:true,card:c.name,personalityUid:pUidS35,orgUid:oUidS35};
      break;}
    case 'massmurder_tokens':{
      /* L36 — 313 Mass Murder: "Remove all Action tokens from any or all Media
         groups in play (your choice)" + "cancel any just-taken actions". La UI
         aplica el efecto a UN grupo Media elegido (cada copia, una eleccion;
         declarado). El coste: ficha del Illuminati si hay, si no de un grupo
         Media propio con Poder >= 5 (texto: "by your Illuminati, or by Media
         group(s) with Power 5"). Cancelar lo ya tomado queda subsumido en la
         retirada de fichas (declarado). */
      var tgtM35=findNode(targetUid);
      if(!tgtM35)throw new Error(c.name+': objetivo inexistente');
      var tcM35=card(tgtM35.cardId);
      if(!hasAttr(tcM35,'media',tgtM35))throw new Error(c.name+': el objetivo debe ser un grupo Media');
      if(pl.flags.marchReady===S.turn){pl.flags.marchReady=null;log('March on Washington: sustituye la accion requerida');}
      else if(pl.illumTokens>=1){pl.illumTokens--;log(c.name+': pagas con la ficha de tu Illuminati');}
      else{
        var payM35=null;
        walk(pl.structure,function(nP35){
          if(payM35)return;
          var ncP35=card(nP35.cardId);
          if(ncP35&&hasAttr(ncP35,'media',nP35)&&(nP35.tokens||0)>=1&&curPower(nP35)>=5)payM35=nP35;
        });
        if(!payM35)throw new Error(c.name+': requiere accion de tu Illuminati o de grupo(s) Media con Poder 5');
        spendGroupToken(pid,payM35.uid);
        log(c.name+': pagas con la ficha de '+card(payM35.cardId).name);
      }
      tgtM35.tokens=0;
      log(c.name+': '+tcM35.name+' se queda sin fichas de accion');
      lastResult={ok:true,card:c.name,stripped:tcM35.name};
      break;}
    case 'miracledietplan':{
      /* L36 — 397 Miracle Diet Plan: DOS efectos con DOS objetivos (grupo Science
         propio + grupo rival). Coste: ficha de un grupo Media propio (texto:
         "counts as an action for a Media group"). Veto durante ataque (texto:
         "at any time except during an attack"). El triple usa `tripled` del nodo
         (L3b): spendGroupToken lo consume al actuar el grupo. */
      if(S.attack)throw new Error(c.name+': no se puede jugar durante un ataque');
      var sU35=opts&&opts.scienceUid,rU35=opts&&opts.rivalUid;
      if(!sU35||!rU35)throw new Error(c.name+': faltan objetivos (scienceUid y rivalUid)');
      var ndS35=findNode(sU35);
      if(!ndS35||findOwnerPid(sU35)!==pid)throw new Error(c.name+': el grupo Science debe ser tuyo');
      var tcS35=card(ndS35.cardId);
      if(!hasAttr(tcS35,'science',ndS35))throw new Error(c.name+': el anfitrion debe ser Science');
      var ndR35=findNode(rU35);
      if(!ndR35)throw new Error(c.name+': grupo rival inexistente');
      if(findOwnerPid(rU35)===pid)throw new Error(c.name+': el grupo sin fichas debe ser de un RIVAL');
      var tcR35=card(ndR35.cardId);
      if(tcR35&&tcR35.type==='illuminati')throw new Error(c.name+': no afecta a un Illuminati');
      if(pl.flags.marchReady===S.turn){pl.flags.marchReady=null;log('March on Washington: sustituye la accion requerida');}
      else{
      var payD35=null;
      walk(pl.structure,function(nD35){
        if(payD35)return;
        var ncD35=card(nD35.cardId);
        if(ncD35&&hasAttr(ncD35,'media',nD35)&&(nD35.tokens||0)>=1)payD35=nD35;
      });
      if(!payD35)throw new Error(c.name+': requiere la accion de un grupo Media tuyo');
      spendGroupToken(pid,payD35.uid);
      }
      ndS35.tripled={stat:'power',from:c.name};
      ndR35.tokens=0;
      log(c.name+': '+tcS35.name+' triplica su Poder en su proxima accion; '+tcR35.name+' pierde sus fichas');
      lastResult={ok:true,card:c.name,tripled:tcS35.name,stripped:tcR35.name};
      break;}
    case 'arewe_cancel':{
      /* L36 — 248 Are We Having Fun Yet? (INSTANTANEA): "One action or
         special-ability use of the target is canceled" = devolver una ficha
         gastada este turno. Coste declarado: la ficha del PRIMERO de tus grupos
         con Poder > Poder del objetivo y ficha disponible (el texto permite la
         suma de varios; el motor usa uno, deterministico). */
      var tgtA35=findNode(targetUid);
      if(!tgtA35)throw new Error(c.name+': objetivo inexistente');
      var tcA35=card(tgtA35.cardId);
      if(pl.flags.marchReady===S.turn){pl.flags.marchReady=null;log('March on Washington: sustituye la accion requerida');}
      else{
      var payA35=null;
      walk(pl.structure,function(nA35){
        if(payA35)return;
        var ncA35=card(nA35.cardId);
        if(ncA35&&(nA35.tokens||0)>=1&&curPower(nA35)>curPower(tgtA35))payA35=nA35;
      });
      if(!payA35)throw new Error(c.name+': requiere la accion de grupo(s) con Poder total mayor que el objetivo');
      spendGroupToken(pid,payA35.uid);
      }
      if((tgtA35.tokens||0)<(tgtA35.tokensAtTurnStart||0)){
        tgtA35.tokens=(tgtA35.tokens||0)+1;
        log(c.name+': se cancela la accion de '+tcA35.name+' (ficha devuelta)');
      }else{
        log(c.name+': '+tcA35.name+' no habia gastado fichas este turno (la carta se juega igual)');
      }
      lastResult={ok:true,card:c.name,canceled:tcA35.name};
      break;}
    case 'coverup_react':{
      /* L37 — 404 Cover-Up NO se juega via playPlot: se consume desde la barra
         pendiente (E.resolveCoverup) cuando un ataque exitoso toca un Secret. */
      throw new Error(c.name+': se juega desde la barra pendiente tras un ataque exitoso contra un Secret (E.resolveCoverup)');}
    case 'backlash_undo':{
      /* L37 — 072 Backlash: deshacer UN cambio de Power/Resistance causado por
         un Plot. Busca la ULTIMA entrada de powerMods/resistanceMods cuyo nombre
         corresponda a una carta Plot (no NWO), la elimina y descarta el Plot
         linkeado. La parte de alineamientos queda como laguna declarada. */
      var tgtB37=findNode(targetUid);
      if(!tgtB37)throw new Error(c.name+': objetivo inexistente');
      var tcB37=card(tgtB37.cardId);
      var undo37=null,list37=null,idx37=-1;
      ['powerMods','resistanceMods'].forEach(function(arr37){
        if(undo37)return;
        var a37=tgtB37[arr37];if(!Array.isArray(a37))return;
        for(var iB37=a37.length-1;iB37>=0;iB37--){
          var nmB37=a37[iB37]&&a37[iB37].name;if(!nmB37)continue;
          var srcB37=null;
          for(var kB37=0;kB37<C.cards.length;kB37++){if(C.cards[kB37].name===nmB37){srcB37=C.cards[kB37];break;}}
          if(srcB37&&srcB37.type==='plot'&&!srcB37.nwoColor){undo37=srcB37;list37=a37;idx37=iB37;return;}
        }
      });
      if(!undo37)throw new Error(c.name+': no hay ningun cambio de Plot deshacible en '+tcB37.name);
      list37.splice(idx37,1);
      S.players.forEach(function(qB37){
        qB37.linkedPlots=(qB37.linkedPlots||[]).filter(function(lpB37){
          if(lpB37.cardId===undo37.idx&&lpB37.linkedTo===targetUid){S.plotDiscard.push(lpB37.cardId);log(c.name+': se descarta '+undo37.name);return false;}
          return true;
        });
      });
      var payB37=null;
      var alB37=nodeAligns(tgtB37,tcB37);
      walk(pl.structure,function(nB37){
        if(payB37)return;
        var ncB37=card(nB37.cardId);
        if(ncB37&&(nB37.tokens||0)>=1){
          var naB37=nodeAligns(nB37,ncB37);
          for(var vB37=0;vB37<naB37.length;vB37++){
            if(naB37[vB37]==='fanatic')continue;
            if(alB37.indexOf(naB37[vB37])>=0){payB37=nB37;return;}
          }
        }
      });
      if(!payB37)throw new Error(c.name+': requiere la accion de un grupo tuyo con alineacion en comun con el objetivo (no Fanatic)');
      spendGroupToken(pid,payB37.uid);
      log(c.name+': se deshace el cambio de '+undo37.name+' sobre '+tcB37.name);
      lastResult={ok:true,card:c.name,undone:undo37.name,target:tcB37.name};
      break;}
    case 'annual_strike':{
      /* L38 — 310 Annual Convention: tras Place destruido/devastado ESTE turno,
         Instant Attack to Destroy una Organization (12 si destruido, 9 si
         devastado). La restriccion de interferencia (solo Magic/Weird Science)
         es laguna declarada: instantAttack no tiene fase de interferencia. */
      if(!S.lastPlaceDown||S.lastPlaceDown.turn!==S.turn)throw new Error(c.name+': no hubo ningun Place destruido o devastado este turno');
      var ndA38=findNode(targetUid);
      if(!ndA38||card(ndA38.cardId).subtype!=='organization')throw new Error(c.name+': el objetivo debe ser un Organization');
      var pwA38=S.lastPlaceDown.mode==='destroyed'?12:9;
      log(c.name+': Instant Attack to Destroy '+card(ndA38.cardId).name+' (Poder '+pwA38+')');
      E.instantAttack(pid,pwA38,targetUid,{targetSubtype:'organization',extraPower:(opts&&opts.extraPower)||0});
      lastResult={ok:true,card:c.name,mode:S.lastPlaceDown.mode,power:pwA38};
      break;}
    case 'bimbo_strike':{
      /* L38 — 307 Bimbo at Eleven: +5 Attack to Destroy una male Personality
         desde un grupo Media; el ataque queda PRIVILEGIADO salvo Media; exito ->
         deshonra permanente. 'male' es VACUO: el dataset no tiene genero (§). */
      var payB38=null;
      walk(pl.structure,function(nB38){
        if(payB38)return;
        var ncB38=card(nB38.cardId);
        if(ncB38&&hasAttr(ncB38,'media',nB38)&&(nB38.tokens||0)>=1)payB38=nB38;
      });
      if(!payB38)throw new Error(c.name+': requiere la accion de un grupo Media tuyo');
      var ndB38=findNode(targetUid);
      if(!ndB38||card(ndB38.cardId).subtype!=='personality')throw new Error(c.name+': el objetivo debe ser una Personality');
      /* el gasto de la ficha del atacante lo hace E.declareAttack (no duplicar) */
      E.declareAttack(pid,'destroy',{attackerUid:payB38.uid,uid:targetUid});
      var Ab38=S.attack;
      Ab38.privilege=true;Ab38.privilegeMediaFree=true;Ab38.disgraceMark=true;
      Ab38.boosts.push({name:'Bimbo at Eleven',v:5});
      log(c.name+': ataque PRIVILEGIADO contra '+card(ndB38.cardId).name+' (+5, Media puede interferir)');
      lastResult={ok:true,card:c.name,attack:Ab38.id};
      break;}
    case 'blitz_token':{
      /* L38 - 030 Blitzkrieg: tras TU captura de este turno, una ficha al grupo
         capturado para que pueda actuar en el mismo turno (el capturado nace con
         0 fichas por regla, asi que esta es LA ficha que le permite actuar). */
      if(!S.lastCapture||S.lastCapture.turn!==S.turn||S.lastCapture.pid!==pid)throw new Error(c.name+': no has capturado ningun grupo este turno');
      var ndZ38=findNode(S.lastCapture.uid);
      if(!ndZ38)throw new Error(c.name+': el grupo capturado ya no esta en tu estructura');
      ndZ38.tokens=(ndZ38.tokens||0)+1;
      log(c.name+': '+card(ndZ38.cardId).name+' recibe una ficha extra y actua este mismo turno');
      lastResult={ok:true,card:c.name,target:card(ndZ38.cardId).name};
      break;}
    case 'stars_takeover':{
      /* L38 — 391 The Stars are Right: takeover automatico de una Resource de la
         mano pagando ficha del Illuminati o de grupo(s) Magic con Poder >= 4. */
      if(pl.flags.marchReady===S.turn){pl.flags.marchReady=null;log('March on Washington: sustituye la accion requerida');}
      else if(pl.illumTokens>=1){pl.illumTokens--;log(c.name+': pagas con la ficha de tu Illuminati');}
      else{
        var payS38=null;
        walk(pl.structure,function(nS38){
          if(payS38)return;
          var ncS38=card(nS38.cardId);
          if(ncS38&&hasAttr(ncS38,'magic',nS38)&&(nS38.tokens||0)>=1&&curPower(nS38)>=4)payS38=nS38;
        });
        if(!payS38)throw new Error(c.name+': Requires Magic or Illuminati Action');
        spendGroupToken(pid,payS38.uid);
        log(c.name+': pagas con la ficha de '+card(payS38.cardId).name+' (Magic, Poder '+curPower(payS38)+')');
      }
      var resIdx38=(opts&&opts.resIdx!=null)?opts.resIdx:pl.hand.filter(function(h38){return card(h38)&&card(h38).type==='resource';})[0];
      var rcS38=card(resIdx38);
      if(!rcS38||rcS38.type!=='resource')throw new Error(c.name+': necesitas una Resource en tu mano (resIdx)');
      removeFromHand(pl,resIdx38);
      pl.resources.push({uid:'r'+(S.uidCounter++),cardId:resIdx38,linkedTo:pl.illumId,tokens:0});
      log(c.name+': takeover automatico de '+rcS38.name);
      lastResult={ok:true,card:c.name,taken:rcS38.name};
      break;}
    case 'march_substitute':{
      /* L38 — 355 March on Washington: se juega ANTES del Plot que necesita la
         accion; descarta el Plot superior de TU mazo y deja la bandera
         marchReady para que el siguiente coste la consuma. Una vez por turno. */
      if(pl.flags.marchUsed===S.turn)throw new Error(c.name+': solo una vez por turno');
      if(!S.plotDeck.length)throw new Error(c.name+': no quedan Plots sin robar para pagar el coste');
      S.plotDiscard.push(S.plotDeck.pop());
      pl.flags.marchReady=S.turn;pl.flags.marchUsed=S.turn;
      log(c.name+': el Plot superior de tu mazo se descarta; tu proxima accion de Plot este turno esta pagada');
      lastResult={ok:true,card:c.name};
      break;}
    case 'faction_boost':{
      /* L38 — 340 Faction Fight (texto OCR truncado): SOLO se implementa la
         clausula presente ('+5 bonus to the attack' + 'not an action'); la
         clausula faltante 'makes that attack [?]' es laguna declarada (§42). */
      if(!S.attack||S.attack.resolved)throw new Error(c.name+': se juega durante un ataque en curso');
      var tgF38=findNode(S.attack.targetUid);
      if(findOwnerPid(S.attack.targetUid)===pid)throw new Error(c.name+': el objetivo debe ser de un RIVAL');
      var dup38=pl.hand.some(function(h38){return C.cards[h38].id===card(tgF38.cardId).id;});
      if(!dup38)throw new Error(c.name+': necesitas un duplicado de '+card(tgF38.cardId).name+' en tu mano');
      if(tgF38.xanaduLoyal || resEntryOf(findOwnerPid(S.attack.targetUid),'xanadu_loyal'))throw new Error(c.name+': Xanadu — lealtad eterna: el duplicado no da bonus contra este grupo');
      S.attack.boosts.push({name:'Faction Fight',v:5});
      log(c.name+': +5 al ataque contra '+card(tgF38.cardId).name+' (duplicado en mano)');
      lastResult={ok:true,card:c.name};
      break;}
    case 'unmasked_illum':{
      /* L39 — 369 Unmasked!: "Play this card at any time, along with an
         Illuminati card from your hand. The new card becomes your Illuminati
         group, changing your powers and goals! The old card is discarded."
         illuIdx explicito o auto-pick de la primera carta Illuminati en mano
         (declarado). Clausula de Agents cards = laguna (sin sistema Agents). */
      var iU39=(opts&&opts.illuIdx!=null)?opts.illuIdx:-1;
      if(iU39<0){for(var wU39=0;wU39<pl.hand.length;wU39++){if(card(pl.hand[wU39])&&card(pl.hand[wU39]).type==='illuminati'){iU39=pl.hand[wU39];break;}}}
      if(iU39<0||!card(iU39)||card(iU39).type!=='illuminati')throw new Error(c.name+': necesitas una carta de Illuminati en tu mano');
      var oldU39=pl.illumId;
      pl.illumId=iU39;
      var foundU39=null;
      walk(pl.structure,function(nU39){if(!foundU39&&nU39.cardId===oldU39)foundU39=nU39;});
      if(foundU39)foundU39.cardId=iU39;
      removeFromHand(pl,iU39);
      S.groupDiscard.push(oldU39);
      log(c.name+': '+card(oldU39).name+' es descartado — tu Illuminati es ahora '+card(iU39).name);
      lastResult={ok:true,card:c.name,oldIllum:card(oldU39).name,newIllum:card(iU39).name};
      break;}
    case 'niceidea_steal':{
      /* L39 — 006 Nice Idea. It's Mine Now.: "any rival who has an exposed
         Goal card. It may be used only on your turn, and requires an action
         from your Illuminati". El motor no distingue Goal expuesta/oculta en
         mano (declarado): la primera Goal en mano de un rival vale. */
      if(pl.illumTokens<1)throw new Error(c.name+': Requires Illuminati Action');
      var rivN39=-1,gIdx39=-1;
      for(var qN39=0;qN39<S.players.length;qN39++){
        if(qN39===pid)continue;
        var gsN39=goalCardsIn(S.players[qN39]);
        if(gsN39.length){rivN39=qN39;gIdx39=gsN39[0];break;}
      }
      if(rivN39<0)throw new Error(c.name+': ningun rival tiene una Goal card');
      pl.illumTokens--;
      var rHand39=S.players[rivN39].hand;
      rHand39.splice(rHand39.indexOf(gIdx39),1);
      pl.hand.push(gIdx39);
      pl.exposedPlots=pl.exposedPlots||[];
      if(pl.exposedPlots.indexOf(C.cards[gIdx39].id)<0)pl.exposedPlots.push(C.cards[gIdx39].id);
      log(c.name+': robas la Goal card de '+S.players[rivN39].name+' ('+C.cards[gIdx39].name+')');
      lastResult={ok:true,card:c.name,from:S.players[rivN39].name,goal:C.cards[gIdx39].name};
      break;}
    case 'vultures_grab':{
      /* L40 — 241 Vultures: tras un takeover fallido desde la mano (regla oficial
         L40 que AHORA descarta la carta), la coges para tu mano. */
      var hf40=S.lastHandFail;
      if(!hf40||hf40.turn!==S.turn)throw new Error(c.name+': ningun rival ha fallado un takeover desde la mano este turno');
      if(hf40.failerPid===pid)throw new Error(c.name+': la carta fallada es TUYA');
      var gi40=S.groupDiscard.indexOf(hf40.cardId);
      if(gi40<0)throw new Error(c.name+': la carta ya no esta en el descarte');
      S.groupDiscard.splice(gi40,1);
      pl.hand.push(hf40.cardId);
      log(c.name+': '+C.cards[hf40.cardId].name+' pasa a tu mano');
      lastResult={ok:true,card:c.name,taken:C.cards[hf40.cardId].name};
      break;}
    case 'hat_trick':{
      /* L40 — 130 Hat Trick: en vez de descartar el Plot que acabas de usar,
         descartas Hat Trick y el Plot vuelve a tu mano (requiere accion de grupo). */
      var lp40=S.lastPlotPlayed;
      if(!lp40||lp40.turn!==S.turn)throw new Error(c.name+': no has usado ningun Plot este turno');
      var pi40=S.plotDiscard.indexOf(lp40.cardId);
      if(pi40<0)throw new Error(c.name+': el Plot usado ya no esta en el descarte');
      var pay40=null;
      walk(pl.structure,function(n40){if(pay40||!countsForGoals(n40))return;var nc40=card(n40.cardId);if(nc40&&(n40.tokens||0)>=1)pay40=n40;});
      if(!pay40)throw new Error(c.name+': requiere la accion de un grupo tuyo');
      spendGroupToken(pid,pay40.uid);
      S.plotDiscard.splice(pi40,1);
      pl.hand.push(lp40.cardId);
      removeFromHand(pl,handIdx);
      S.plotDiscard.push(handIdx);
      log(c.name+': '+C.cards[lp40.cardId].name+' vuelve a tu mano (Hat Trick descartado en su lugar)');
      lastResult={ok:true,card:c.name,recovered:C.cards[lp40.cardId].name};
      return publicState();
    }
    case 'offer_refuse':{
      /* L40 — 042 An Offer You Can't Refuse: al principio de tu turno robas Plots
         extra "del mazo de un rival" (o 1 de cada de dos rivales); mazo compartido:
         1 o 2 Plots extra. Coste: regalas tu robo de Grupo este turno. */
      if(S.currentPid!==pid)throw new Error(c.name+': se juega al principio de TU turno');
      var mode40=(opts&&opts.mode)||'two';
      var draws40=mode40==='one'?1:2;
      for(var d40=0;d40<draws40;d40++){
        if(!S.plotDeck.length)break;
        var ix40d=S.plotDeck.pop();pl.hand.push(ix40d);
        log(c.name+': robas 1 Plot extra ('+card(ix40d).name+')');
      }
      pl.flags.noGroupDraw=S.turn;
      log(c.name+': regalas tu robo de Grupo este turno');
      lastResult={ok:true,card:c.name,draws:draws40};
      break;}
    case 'tax_reform':{
      /* L40 — 069 Tax Reform: continuo. "The IRS can now tax one Plot card from
         each player, AT THE BEGINNING OF ITS OWN TURN": ese turno es el del
         jugador que la juega, no el de cualquiera, asi que S.taxReformOwner
         fija el dueno y el hook de beginTurn solo grava en turnos del dueno
         (sin el gate gravaba tambien en los turnos ajenos: impuesto duplicado).
         Mazo compartido: "from each player" = 1 Plot por cada OTRO jugador
         (autorregravarse no tiene sentido con un unico mazo; declarado). */
      S.taxReformActive=true;S.taxReformOwner=pid;
      log(c.name+': el IRS grava 1 Plot de cada jugador al principio de cada turno tuyo');
      lastResult={ok:true,card:c.name,tax:true};
      break;}
    case 'corruption_relief':{
      /* L40 — 375 Corruption: tras un Relief a un area devastada, los funcionarios
         roban los suministros: sin nuevo Relief para esa area hasta pasado tu
         proximo turno (el gancho de Relief existe desde la carta 410). */
      var lr40=S.lastRelief;
      if(!lr40||lr40.turn!==S.turn)throw new Error(c.name+': no ha llegado Relief a ninguna area devastada este turno');
      var ar40=findNode(lr40.areaUid);
      if(!ar40)throw new Error(c.name+': el area del Relief ya no existe');
      ar40.reliefLock={untilTurn:S.turn+1};
      log(c.name+': funcionarios corruptos roban los suministros de '+card(ar40.cardId).name+' (sin nuevo Relief hasta pasado tu proximo turno)');
      lastResult={ok:true,card:c.name,area:card(ar40.cardId).name};
      break;}
    case 'xanadu_loyal':{
      /* L40 — Xanadu: lealtad eterna. Impreso: "If a card duplicating one of your
       * Groups is played, it gives no bonus to an attempt to Control or Destroy
       * your group." En este motor el UNICO bonus que un duplicado da a un ataque
       * de control/destruccion es el +5 de Faction Fight (case faction_boost): ahi
       * vive la anulacion. La captura por control NO esta anulada (el impreso no lo dice). */
      var xT40=findNode(targetUid);
      if(!xT40||findOwnerPid(targetUid)!==pid)throw new Error(c.name+': elige uno de TUS grupos');
      xT40.xanaduLoyal=true;
      log(c.name+': '+card(xT40.cardId).name+' sera leal para siempre');
      lastResult={ok:true,card:c.name,loyal:card(xT40.cardId).name};
      break;}
    case 'token_wither':{
      /* 418 World Hunger — DOS frases en una carta (interpretacion 6/7):
         (a) "All Green groups lose their Action tokens and cannot get new ones"
             -> `noTokens` en el nodo + las fichas a cero. El predicado
             noTokensFlag() lo consultan CUATRO sitios (gastar ficha, buscar
             grupo que pueda ayudar, TOKEN-GIFT y el reparto de E.beginTurn), y
             el cuarto es el que hace que la carta dure algo.
         (b) "Groups which are Liberal and/or Nation have their Power reduced by
             2" -> clausulas `moves` + `scope:'all'`, porque el texto NO dice
             "your". Reutiliza bulkClauseHit() y powerMods de L3a.
         "or use their special abilities" NO se implementa: el motor no tiene
         sistema de habilidades especiales por grupo (declarado, no-op). */
      var wA=String(eff.witherAttr||'').toLowerCase();
      if(!wA)throw new Error(c.name+': la carta no declara que atributo apaga (eff.witherAttr vacio)');
      if(!Array.isArray(eff.moves)||!eff.moves.length)throw new Error(c.name+': la carta no declara ninguna clausula (eff.moves vacio)');
      var withered=[],weakened=[];
      for(var wq=0;wq<S.players.length;wq++){
        var wRoot=S.players[wq].structure;
        walk(wRoot,function(n){
          if(n===wRoot)return;
          var wc=card(n.cardId);
          if(!wc)return;
          if(hasAttr(wc,wA,n)){
            n.noTokens=true;
            n.tokens=0;
            withered.push(S.players[wq].name+': '+wc.name);
          }
          for(var wm=0;wm<eff.moves.length;wm++){
            if(!bulkClauseHit(eff.moves[wm],n,wc))continue;
            var wv=eff.moves[wm].power;
            if(typeof wv!=='number')continue;
            if(!Array.isArray(n.powerMods))n.powerMods=[];
            n.powerMods.push({name:c.name+' ('+(wv>0?'+':'')+wv+')',v:wv});
            weakened.push(S.players[wq].name+': '+wc.name);
          }
        });
      }
      if(!withered.length&&!weakened.length){
        log(c.name+': ningun grupo coincide; se gasta sin efecto');
      }else{
        if(withered.length)log(c.name+': '+withered.length+' grupo(s) pierden sus fichas y no pueden conseguir mas — '+withered.join(', '));
        if(weakened.length)log(c.name+': Poder reducido en '+weakened.length+' grupo(s) — '+weakened.join(', '));
      }
      lastResult={ok:true,wither:true,card:c.name,attr:wA,
                  withered:withered.length,weakened:weakened.length,
                  witheredGroups:withered,weakenedGroups:weakened};
      break;}
    case 'tripled_once':{
      /* 234 Currency Speculation — "The Power or Resistance of any one of your
         Bank groups is tripled for its next action or defense".
         "your choice" se resuelve con opts.stat (interpretacion 4); por defecto
         Poder, que es lo que dice la primera mitad de la frase. El triple se
         CONSUME en spendGroupToken (su accion) y en computeStrength cuando la
         defensa se resuelve de verdad, nunca en la vista previa. */
      var ndX=findNode(targetUid);
      if(!ndX)throw new Error(c.name+': elige un grupo tuyo');
      if(findOwnerPid(targetUid)!==pid)throw new Error(c.name+': "any ONE of your Bank groups" — el grupo debe ser tuyo');
      var tcX=card(ndX.cardId);
      if(!tcX)throw new Error(c.name+': el objetivo no es una carta');
      if(eff.targetAttr&&!hasAttr(tcX,eff.targetAttr,ndX))
        throw new Error(c.name+' solo se usa sobre grupos con el atributo '+eff.targetAttr+', y '+tcX.name+' no lo tiene');
      var statX=(opts&&opts.stat==='resistance')?'resistance':'power';
      ndX.tripled={name:c.name,stat:statX,mul:eff.mul||3};
      log(c.name+': '+(statX==='resistance'?'Resistencia':'Poder')+' de '+tcX.name+' x'+(eff.mul||3)+' hasta su proxima accion o defensa');
      lastResult={ok:true,tripled:true,card:c.name,target:tcX.name,stat:statX,mul:eff.mul||3};
      break;}
    case 'res_nullify':{
      /* 355 Resistance is Useless! — "For the rest of the current turn, the
         target groups Resistance is 0 ... no Resistance bonus from its masters
         alignments ... But proximity to its ruling Illuminati still gives the
         normal +5 or +10. This card must be played by a Media group, and counts
         as the groups action."
         LaResistance a 0 vive en nodeResistance() (primero, para ganar a un
         Ango que la fije en 1); el bonus del maestro se apaga con
         noMasterAlignDefense, que computeStrength consulta; y los +5/+10 de
         proximidad NO se tocan porque son det.posBonus. */
      var ndR0=findNode(targetUid);
      if(!ndR0)throw new Error(c.name+': elige el grupo cuya Resistencia quieres anular');
      if(findOwnerPid(targetUid)===pid)throw new Error(c.name+': no tiene sentido anular la Resistencia de un grupo tuyo');
      var wantR0=String(actionCostAttr(eff)||'').toLowerCase();
      if(!wantR0)throw new Error(c.name+': la carta no declara de que grupo saca la accion (requireActionFromAttr vacio)');
      var anR0=opts.aidUid?findNode(opts.aidUid):null;
      if(opts.aidUid&&(!anR0||findOwnerPid(opts.aidUid)!==pid))
        throw new Error('El grupo que aporta la accion debe ser tuyo');
      if(!anR0)anR0=firstUsableAid(pid,function(cc,nn){return hasAttr(cc,wantR0,nn);});
      if(!anR0)throw new Error(c.name+' necesita la accion de un grupo con el atributo '+wantR0);
      spendGroupToken(pid,anR0.uid);
      var tcR0=card(ndR0.cardId);
      ndR0.resNullify={name:c.name,untilTurn:S.turn};
      ndR0.noMasterAlignDefense=true;
      log(c.name+': '+tcR0.name+' se queda sin Resistencia hasta el final del turno (accion de '+card(anR0.cardId).name+')');
      lastResult={ok:true,resNullify:true,card:c.name,target:tcR0.name,
                  untilTurn:S.turn,paidWith:card(anR0.cardId).name};
      break;}
          /* ================= L4 - TOKEN-STRIP =================
       * 350 Reach Out . . . y 270 Gremlins: el mismo efecto (tokens = 0) con
       * distintos calificadores, asi que comparten un unico case. Gramatica,
       * alcance y las 7 declaraciones de interpretacion: bloque L4_FX de
       * gen_cards.js. Lo que se recuerda aqui:
       *   - se pone el VALOR tokens = 0, NO la marca `noTokens`: un grupo al
       *     que le roban la ficha puede volver a recibirla, y eso es
       *     justamente lo que distingue esta familia de 418 World Hunger;
       *   - los Resources no se tocan nunca: no son nodos, viven en
       *     pl.resources, y walk() no los visita;
       *   - 350 rechaza un objetivo propio (su texto dice "of any one of
       *     your rivals") y su mitad "your own groups" es automatica;
       *   - el modo 'takeResource' de 270 sustituye a su modo 2 impreso
       *     ("cancel its action"), que queda declarado PENDIENTE. */
  case 'token_strip':{
    if (eff.stripPlayers === 'rival+own' || eff.stripPlayers === 'all') {
        /* nada: se validan los dos valores abajo */
      } else {
        throw new Error(c.name + ': la carta no declara alcance (stripPlayers debe ser rival+own o all)');
      }
      /* P1-033: el coste se paga DESPUES de validar el objetivo, nunca antes.
       * E.declareAttack paga su ficha solo cuando todas las validaciones han
       * pasado (P1-022) y esa es la regla de todo el motor: si la carta se
       * rechaza, el jugador no ha pagado nada. Por eso no hay un bloque de
       * coste aqui, sino dos mas abajo, uno por rama. */
      /* --- MODO takeResource de 270: un Resource rival vuelve a la mano --- */
      if (eff.canTakeResource && opts.mode === 'takeResource') {
        if (!opts.resUid) throw new Error(c.name + ': elige el Resource que el rival devuelve a tu mano');
        var rIdx = -1;
        for (var rz = 0; rz < S.players.length; rz++) {
          for (var rj = 0; rj < S.players[rz].resources.length; rj++) {
            if (S.players[rz].resources[rj].uid === opts.resUid) { rIdx = rz; }
          }
        }
        if (rIdx < 0) throw new Error(c.name + ': ese Resource no esta en juego');
        if (rIdx === pid) throw new Error(c.name + ': tu propio Resource no puede "devolverse" a tu mano');
        if (eff.illumAction) {
          if (pl.illumTokens < 1) throw new Error(c.name + ' requiere una accion de tu Illuminati');
          pl.illumTokens--;
        }
        E.takeResourceToHand(rIdx, opts.resUid, pid);
        log(c.name + ': ' + S.players[pid].name + ' obliga a ' + S.players[rIdx].name +
            ' a devolver un Resource a su mano');
        lastResult = { ok: true, strip: true, mode: 'takeResource', card: c.name,
                      from: S.players[rIdx].name, resUid: opts.resUid };
        break;
      }
      /* --- MODO strip: tokens = 0 en cada nodo que encaje --- */
      var tOwner = -1;
      if (eff.stripPlayers === 'rival+own') {
        if (!targetUid) throw new Error(c.name + ': elige un grupo del rival al que robarle las fichas');
        var ndT = findNode(targetUid);
        if (!ndT) throw new Error(c.name + ': ese grupo ya no esta en juego');
        tOwner = findOwnerPid(targetUid);
        if (tOwner == null) throw new Error(c.name + ': ese grupo ya no esta en juego');
        if (tOwner === pid) {
          throw new Error(c.name + ': su texto dice "of any one of your rivals"; tus grupos se limpian igualmente, no necesitas elegirlos');
        }
      }
      if (eff.illumAction) {
        if (pl.illumTokens < 1) throw new Error(c.name + ' requiere una accion de tu Illuminati');
        pl.illumTokens--;
      }
      var stAll = [];
      for (var qi4 = 0; qi4 < S.players.length; qi4++) {
        var skipQ = false;
        if (eff.stripPlayers === 'rival+own') {
          if (qi4 === pid) skipQ = false;             /* "your own groups" */
          else if (qi4 === tOwner) skipQ = false;    /* el rival elegido */
          else skipQ = true;                          /* ni unthird rival */
        }
        if (skipQ) continue;
        var root4 = S.players[qi4].structure;
        walk(root4, function (n) {
          if (n === root4) return;
          var gc4 = card(n.cardId);
          if (!gc4) return;
          if (eff.stripAttr && !hasAttr(gc4, eff.stripAttr, n)) return;
          if (!n.tokens) return;                        /* ya estaba sin ficha */
          n.tokens = 0;
          stAll.push(gc4.name + ' (' + S.players[qi4].name + ')');
        });
      }
      if (!stAll.length) {
        log(c.name + ': ningun grupo coincidente tenia ficha de accion; se gasta sin efecto');
      } else {
        log(c.name + ': ' + stAll.length + ' grupo(s) se quedan sin ficha de accion -- ' + stAll.join(', '));
      }
      lastResult = { ok: true, strip: true, mode: 'strip', card: c.name,
                     attr: eff.stripAttr || null, scope: eff.stripPlayers,
                     rival: (tOwner >= 0 ? S.players[tOwner].name : null),
                     stripped: stAll.length, groups: stAll };
      break;}
    case 'censor_boost':{
      /* L34 — 214 Censorship: "played by any Straight, Conservative or Government
       * group which makes (or aids) an attack against a Media group. It gives an
       * extra +15 Power to that attack and makes it Privileged." El grupo evaluado
       * es el ATACANTE (opts.aidUid para aids: laguna declarada en plan.md SS84). */
      if(!S.attack||S.attack.resolved)throw new Error(c.name+': necesita un ataque ya declarado');
      var AC34=S.attack;
      if(AC34.pid!==pid)throw new Error(c.name+': solo puedes reforzar tu propio ataque');
      var anC34=findNode(AC34.attackerUid);
      var acC34=anC34?card(anC34.cardId):null;
      if(!anC34||!acC34)throw new Error(c.name+': el atacante ya no existe');
      if(!nodeAligns(anC34,acC34).some(function(aC34){return aC34==='straight'||aC34==='conservative'||aC34==='government';}))
        throw new Error(c.name+': el atacante debe ser Straight, Conservative o Government');
      var tnC34=findNode(AC34.targetUid);
      var tcC34=tnC34?card(tnC34.cardId):null;
      if(!tcC34||!hasAttr(tcC34,'media',tnC34))
        throw new Error(c.name+': el objetivo debe ser un grupo Media');
      AC34.boosts.push({name:'Censorship',v:15});
      AC34.privilege=true;
      log(c.name+': +15 al ataque y lo vuelve Privilegiado — "We\'re closing you down."');
      lastResult={ok:true,card:c.name,kind:'censor_boost',bonus:15};
      break;}
    case 'rich_boost':{
      /* L34 — 247 Eat the Rich!: igual que Censorship pero con grupo Media
       * atacante, objetivo con Power 6 o mas, y +10. */
      if(!S.attack||S.attack.resolved)throw new Error(c.name+': necesita un ataque ya declarado');
      var AR34=S.attack;
      if(AR34.pid!==pid)throw new Error(c.name+': solo puedes reforzar tu propio ataque');
      var anR34=findNode(AR34.attackerUid);
      var acR34=anR34?card(anR34.cardId):null;
      if(!acR34||!hasAttr(acR34,'media',anR34))
        throw new Error(c.name+': el atacante debe ser un grupo Media');
      var tnR34b=findNode(AR34.targetUid);
      var tcR34b=tnR34b?card(tnR34b.cardId):null;
      if(!tcR34b)throw new Error(c.name+': el objetivo ya no existe');
      if(curPower(tnR34b)<6)throw new Error(c.name+': el objetivo necesita Power 6 o mas (tiene '+curPower(tnR34b)+')');
      AR34.boosts.push({name:'Eat the Rich!',v:10});
      AR34.privilege=true;
      log(c.name+': +10 al ataque y lo vuelve Privilegiado — "blaming the wealthy and powerful for everything"');
      lastResult={ok:true,card:c.name,kind:'rich_boost',bonus:10};
      break;}
    case 'sweepstakes_link':{
      /* L34 — 380 Sweepstakes Prize: se linkea a una Personality propia; la pasiva
       * +4 vive en declareAttack (bloque L34). Maximo 1 por jugador. */
      var pqS=pl.linkedPlots.some(function(lqS){var lcq=card(lqS.cardId);return lcq&&lcq.effect&&lcq.effect.kind==='sweepstakes_link';});
      if(pqS)throw new Error(c.name+': ya tienes un Sweepstakes Prize en juego ("No player may have more than one")');
      var puS=(opts&&opts.personalityUid)||null;
      var pnS=puS?findNode(puS):null;
      if(!pnS||findOwnerPid(puS)!==pid)throw new Error(c.name+': elige la Personality tuya a la que enlazas (opts.personalityUid)');
      var pcS=card(pnS.cardId);
      if(!pcS||pcS.subtype!=='personality')throw new Error(c.name+': el objetivo debe ser una Personality');
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:puS});
      log(c.name+': '+pcS.name+' se vuelve inimaginablemente rica (+4 permanente a sus ataques de control)');
      lastResult={ok:true,card:c.name,kind:'sweepstakes_link',linkedTo:puS};
      break;}
    case 'clone_revive':{
      throw new Error(c.name+': no se juega desde la mano — restaura a los muertos gastando SU accion con E.cloneRevive(pid,cloneUid,deadIdx,parentUid)');
    }
    case 'lips_undo':{
      throw new Error(c.name+': no se juega desde la mano — se consume con E.resolveLips(pid,use) cuando un rival logra un ataque contra tu Personality');
    }
    case 'attack_boost':{
      /* ==== L5a - ATTACK BOOST: "+N a un ataque a Destroy/Control de X" ====
       *
       * Las TRES cartas de esta familia empujan el MISMO dato (`A.boosts`, que
       * `computeStrength` suma en `det.boosts`) y las tres son "+N a un ataque
       * YA declarado", asi que comparten un unico kind. Solo cambian los
       * CALIFICADORES, que son datos. Gramatica y declaraciones de
       * interpretacion: bloque L5_FX de gen_cards.js. Lo que se recuerda aqui:
       *
       *   - el ataque debe estar ABIERTO. Las tres cartas son boosts de un
       *     ataque, no efectos por se. Sin `S.attack` no hay nada que
       *     solucionar y la carta se RECHAZA (no se gasta, no hace nada).
       *   - "no se puede usar con Assassinations ni Disasters" se cumple por
       *     construccion: un Assassination o un Disaster NO crean `S.attack`
       *     (son ataques instantaneos de E.playPlot), de modo que aqui solo se
       *     puede llegar con `A.type` 'control' o 'destroy'.
       *   - "a single direct attack" (381) es de un solo uso SIN estado: el +10
       *     vive EN el objeto del ataque, que muere con el. Mismo criterio que
       *     el modo 'attack' de las cartas "+10" de §26.
       *   - el valor dependiente del objetivo (415) se elige AL JUGAR LA CARTA,
       *     leyendo el subtype del nodo objetivo, porque la eleccion oficial es
       *     del jugador que la juega. */
      var A=S.attack;
      if(!A||A.resolved)throw new Error(c.name+': necesita un ataque ya declarado');
      /* `atkType` admite 'control', 'destroy' y 'any'. El 'any' lo imprime 356
       * Revolution! ("on any attack, either to destroy or control") y sin esta
       * excepcion la comprobacion de abajo lo rechazaria siempre: el caso es un
       *ico, pero el valor es un dato. La puerta (FASE 4) tambien lo admite. */
      if(eff.atkType&&eff.atkType!=='any'&&A.type!==eff.atkType)
        throw new Error(c.name+': solo se juega en un ataque a '+
          (eff.atkType==='destroy'?'destruir':'controlar'));
      /* --- calificador del ATACANTE: "from a Media group", "to your Illuminati" --- */
      var attN=findNode(A.attackerUid);
      var attC=attN?card(attN.cardId):null;
      if(eff.illumOnly&&(!attC||attC.type!=='illuminati'))
        throw new Error(c.name+': el ataque tiene que salir de tu Illuminati, y el atacante actual no lo es');
      if(eff.attackerAttr&&(!attC||!hasAttr(attC,eff.attackerAttr,attN)))
        throw new Error(c.name+': el ataque tiene que salir de un grupo '+eff.attackerAttr);
      /* --- calificador del OBJETIVO: "any male Personality", "the Lawyers" --- */
      var tgtN=A.targetUid?findNode(A.targetUid):null;
      var tgtC=tgtN?card(tgtN.cardId):null;
      if(eff.targetCardId){
        var wantC=C.byId?C.byId[eff.targetCardId]:null;
        var wantName=wantC?wantC.name:eff.targetCardId;
        if(!tgtC||tgtC.id!==eff.targetCardId)
          throw new Error(c.name+': el objetivo del ataque tiene que ser '+wantName+
            (tgtC?', y es '+tgtC.name:''));
      }
      if(eff.targetSubtype&&(!tgtC||tgtC.subtype!==eff.targetSubtype))
        throw new Error(c.name+': el objetivo del ataque tiene que ser '+cap(eff.targetSubtype));
      /* --- el VALOR: fijo, o dependiente del subtype del objetivo --- */
      var valAB=eff.boostValue;
      if(eff.boostBySubtype){
        var stAB=tgtC?String(tgtC.subtype||'').toLowerCase():'';
        valAB=(stAB&&typeof eff.boostBySubtype[stAB]==='number')?eff.boostBySubtype[stAB]:eff.boostBySubtype.other;
      }
      /* L6 — 356 Revolution!: "+10 al ataque, o +20 contra una Dictatorship".
       * Se lee el estado que §40 (P1-028) dejo puesto en el nodo, no el texto de
       * la carta: la Dictatorship es un ESTADO del grupo, y §40 lo puso aqui a
       * proposito. Si el objetivo no lleva la marca, gana el +10 normal. */
      if(eff.boostVsDictatorship&&tgtN&&tgtN.dictatorship)valAB=eff.boostVsDictatorship;
      if(typeof valAB!=='number'||!valAB)
        throw new Error(c.name+': el ataque no encaja en ningun valor de bonus');
      /* --- COSTE, siempre DESPUES de validar (P1-022: la ficha se gasta solo
             cuando todas las comprobaciones han pasado) --- */
      var aidAB=null;
      var needActAB=actionCostAttr(eff);
      if(needActAB){
        var anAB=opts.aidUid?findNode(opts.aidUid):null;
        if(opts.aidUid&&(!anAB||findOwnerPid(opts.aidUid)!==pid))
          throw new Error('El grupo que aporta la accion debe ser tuyo');
        /* L6 — 356 Revolution!: "an action by a group OTHER THAN those actually
         * attacking the Nation". Los que atacan son el atacante principal y los
         * que ya estan en `A.aids`/`A.opposes` (los anoto E.addSupport). El veto
         * va DENTRO del filtro de `firstUsableAid` y no despues: si se comprobara
         * sobre el primer candidato y este fuese el atacante, la carta se
         * rechazaria aunque otro grupo propio sirviera. */
        var isAttackingAB=function(u){
          if(A.attackerUid===u)return true;
          var f=false;
          A.aids.forEach(function(x){if(x.uid===u)f=true;});
          A.opposes.forEach(function(x){if(x.uid===u)f=true;});
          return f;
        };
        if(!anAB)anAB=firstUsableAid(pid,function(cc,nn){
          if(eff.payNotTheAttackers&&isAttackingAB(nn.uid))return false;
          return hasAttr(cc,needActAB,nn);
        });
        if(!anAB)throw new Error(c.name+' necesita una accion de un grupo '+
          needActAB+
          (eff.payNotTheAttackers?' que no este ya atacando':''));
        aidAB=anAB;
      }
      /* L6 — 356 Revolution! NO filtra por atributo ("an action by a group other
       * than those actually attacking the Nation"), asi que el bloque anterior no
       * le cobra nada y la carta se jugaria gratis. Aqui se le cobra con la
       * MISMA regla que el veto: cualquier grupo propio que no este atacando.
       * Declarado, porque es un segundo camino de coste dentro del mismo kind:
       * `requireActionFromAttr` = "un grupo de este tipo"; `payNotTheAttackers`
       * sin atributo = "cualquier grupo propio que no participe". */
      if(!aidAB&&eff.payNotTheAttackers&&!needActAB){
        var isAtt2=function(u){
          if(A.attackerUid===u)return true;
          var f=false;
          A.aids.forEach(function(x){if(x.uid===u)f=true;});
          A.opposes.forEach(function(x){if(x.uid===u)f=true;});
          return f;
        };
        var anAB2=opts.aidUid?findNode(opts.aidUid):null;
        if(opts.aidUid&&(!anAB2||findOwnerPid(opts.aidUid)!==pid))
          throw new Error('El grupo que aporta la accion debe ser tuyo');
        if(anAB2&&isAtt2(anAB2.uid))
          throw new Error(c.name+': el grupo que aporta la accion no puede ser uno de los que ya atacan');
        if(!anAB2)anAB2=firstUsableAid(pid,function(cc,nn){return !isAtt2(nn.uid);});
        if(!anAB2)throw new Error(c.name+' necesita la accion de un grupo tuyo que no este ya atacando');
        aidAB=anAB2;
      }
      if(aidAB)spendGroupToken(pid,aidAB.uid);
      A.boosts.push({name:c.name,v:valAB});
      log(pl.name+' juega '+c.name+': +'+valAB+
        (aidAB?(' (accion de '+card(aidAB.cardId).name+')'):'')+
        ' al '+cap(A.type)+' de '+tgtC.name);
      lastResult={ok:true,boost:valAB,card:c.name,attack:A.type,target:tgtC.name,
        paidWith:aidAB?{uid:aidAB.uid,name:card(aidAB.cardId).name}:null};
      break;}
    case 'align_rule':{
      /* L5b — 255 Fear and Loathing. No es un bonus: es una REGLA GLOBAL. La
       * carta cambia la magnitud con la que las alineaciones comparadas valen
       * (4 -> 8) y el cambio dura el resto de la partida, porque su texto no
       * pone plazo. computeStrength lee el numero de S.alignRule, asi que aqui
       * solo hay que dejar el estado escrito y EXPONER la carta en la mesa: un
       * efecto en curso se queda "in play" (inwo_rules_extracted.txt:223), que
       * es la regla de las cartas "+10" y de las Cartas de Objetivo, y P1-025
       * saca del descarte lo que este en exposedPlots. Sin exposedPlots la
       * carta se descartaria al jugarse, el estado seguiria puesto y el motor
       * seria incoherente con la mesa. */
      if(typeof eff.alignMag!=='number'||eff.alignMag<=0)
        throw new Error(c.name+': la carta no declara la magnitud de la regla (eff.alignMag)');
      /* L21 / P1-138: el reemplazo por color lo hace undoNwoOfColor21, en el
       * POST-hook de E.playPlot (P1-137 lo movio alla para no alterar el estado si
       * el efecto lanzaba). Por eso aqui la regla del MISMO color sigue puesta, y
       * el unico caso que este throw debe cubrir es el de OTRO color, que la carta
       * no puede deshacer. La comparacion es por COLOR, no por existencia. Antes
       * L21 este throw saltaba para cualquier segunda carta, es decir rechazaba
       * justo el caso que el reglamento SI permite ("the earlier one is discarded"). */
      if (S.alignRule && S.alignRule.color !== c.nwoColor)
        throw new Error(c.name + ' no se puede jugar: la regla de alineaciones ya fue alterada por '
          + S.alignRule.card + ', una carta New World Order de otro color, y solo se sustituye jugando otra NWO de su color');
      S.alignRule={mag:eff.alignMag,card:c.name,color:c.nwoColor||null};
      pl.exposedPlots.push(handIdx);
      log(c.name+': las alineaciones identicas valen ahora +'+eff.alignMag+' al controlar y -'+eff.alignMag+
          ' al destruir, y las opuestas al reves (regla alterada para el resto de la partida)');
      lastResult={ok:true,alignRule:true,card:c.name,mag:eff.alignMag,exposed:pl.exposedPlots.length};
      break;}
    /* L5c — 189 Albino Alligators: "+10 Power or Resistance (your choice) to any
       Weird group you control. If used with an action, it must be played when
       that action is first declared, and counts only for that action. If used for
       defense, the bonus lasts until the end of the current turn and does not
       count toward Goals."

       El texto pide tres cosas y solo UNA es eleccion del jugador: cual de los dos
       parametros sube. El modo NO se elige, lo decide el CONTEXTO (interpretacion 2
       de gen_cards.js): si hay un ataque abierto contra ese nodo es DEFENSA, si no
       es ACCION. Por eso el dato no declara ningun campo de modo.

       Interpretaciones y su por que, todas en el bloque L5C_FX de gen_cards.js:
       1. "your choice" = `opts.stat` (power por defecto), NO un calificador: un
          calificador que el motor nunca lee seria exactamente el defecto P1-026.
       3. "must be played when that action is first declared": el motor declara Y
          ejecuta una accion en el mismo paso, asi que lo mas cercano que se puede
          exigir es que el grupo conserve su ficha. Si no la tiene, la carta se
          RECHAZA con la razon impresa y no se gasta nada.
       6. "does not count toward Goals" NO se implementa y se DECLARA: honrarla
          exige saber QUE ataque uso el bonus (un registro de acciones, el mismo
          hueco que bloquea a 377 y al "out of public life" de 415). El grupo sigue
          muriendo por destroyGroup como cualquier otro, que es la parte del texto
          que SI se cumple. */
    case 'group_boost_timed':{
      if(typeof eff.value!=='number'||!(eff.value>0))
        throw new Error(c.name+': la carta no declara el valor del bonus (eff.value)');
      if(typeof eff.align!=='string')
        throw new Error(c.name+': la carta no declara el filtro de alineacion (eff.align)');
      var tbN=findNode(targetUid);
      if(!tbN)throw new Error(c.name+': elige un grupo objetivo');
      var tbC=card(tbN.cardId);
      if(!tbC)throw new Error(c.name+': el objetivo no es una carta');
      /* "any Weird group you control" — el texto dice expressly "you control",
         a diferencia de las cartas de L3a que dicen "all X groups". */
      if(findOwnerPid(targetUid)!==pid)
        throw new Error(c.name+': el texto dice "any Weird group you control", y '+tbC.name+' no es tuyo');
      var tbA=eff.align.toLowerCase();
      if(nodeAligns(tbN,tbC).indexOf(tbA)<0)
        throw new Error(c.name+' solo afecta a grupos '+cap(tbA)+', y '+tbC.name+' no lo es');
      var tbStat=(opts.stat==='resistance')?'resistance':'power';
      /* Modo por CONTEXTO, no por eleccion del jugador. */
      var tbMode=(S.attack&&!S.attack.resolved&&S.attack.targetUid===targetUid)?'defense':'action';
      if(tbMode==='action'&&(!tbN.tokens||tbN.tokens<1))
        throw new Error(c.name+': "it must be played when that action is first declared", y '+
            tbC.name+' ya ha gastado su Action token');
      /* La caducidad SOLO existe en modo defensa ("until the end of the current
         turn"). En modo accion la dura "that action" y la consume
         spendGroupToken, igual que el triple de 234. */
      tbN.timedBoost={name:c.name,v:eff.value,stat:tbStat,mode:tbMode,
                      untilTurn:(tbMode==='defense')?S.turn:null};
      log(c.name+': '+tbC.name+' gana +'+eff.value+' de '+
          (tbStat==='resistance'?'Resistencia':'Poder')+' ('+
          (tbMode==='defense'?('hasta el final del turno '+S.turn):'solo para su proxima accion')+')');
      lastResult={ok:true,boost:true,card:c.name,target:tbC.name,align:tbA,
                  value:eff.value,stat:tbStat,mode:tbMode,untilTurn:tbN.timedBoost.untilTurn};
      break;}
    /* ================= L6 -- NEGAR UN SUCESO =================
     * Tres cartas del mismo lote hacen tres cosas parecidas y distintas. Las dos
     * primeras (210 Botched Contact y 359 Sabotage) comparten kind porque el
     * EFECTO es identico -- el grupo que un rival acaba de tomar posesion
     * automatica vuelve a su mano -- y solo cambian el coste y un efecto extra;
     * es el mismo criterio que las 11 de TOKEN-GIFT (L1) y las 2 de L4. La
     * tercera (259 Foiled!) es otra cosa: no responde a un suceso, obliga a un
     * rival a descartar, asi que tiene su propio case aunque viva en el mismo
     * lote. 278 Hex (resource_destroy) va con ellas.
     *
     * La ventana de SUCESO es la de §38 (P1-027). Todo lo que ya habia --abrir,
     * `responders`, cerrar, `E.resolvePendingEvent`-- es generico; lo que faltaba
     * era un tercer tipo de suceso (`autoTakeover`) y las ramas de abajo. */
    case 'takeover_return':{
      /* 210 / 359 -- "He must return that Group to his hand" (210) y "He cannot
       * make an automatic takeover that turn" (359). Se juega DENTRO de la
       * ventana que abre `E.autoTakeover`, y por eso el caso NO comprueba que la
       * ventana sea del tipo correcto si no para no dejar un `S.pendingEvent`
       * colgado: si no es el suyo, lo rechaza. */
      var evR=S.pendingEvent;
      if(!evR||evR.kind!=='autoTakeover')
        throw new Error(c.name+': no hay ningun takeover automatico que anular');
      if(evR.data.returnedBy!=null)
        throw new Error(c.name+': ese takeover ya fue devuelto por '+evR.data.returnedBy.cardName);
      var chkR=eventReactionAllowed(eff,pid,evR);
      if(!chkR.ok)throw new Error(c.name+': '+chkR.why);
      var dR=evR.data;
      /* --- COSTE, DESPUES de validar (P1-022). 210: "an action from one of your
       * groups", cualquiera. 359: "either your Illuminati, or group(s) with total
       * Power of 6 or more, at least one of which shares an alignment with the
       * Group that your rival is trying to control" -- y esa ultima parte se
       * comprueba contra `dR.aligns`, que viaja en `data` justamente porque el
       * nodo puede ya no existir cuando la ventana se cierra. --- */
      var paidR=null;
      if(eff.payAnyGroup){
        var anR=opts.aidUid?findNode(opts.aidUid):null;
        if(opts.aidUid&&(!anR||findOwnerPid(opts.aidUid)!==pid))
          throw new Error('El grupo que aporta la accion debe ser tuyo');
        if(!anR)anR=firstUsableAid(pid,function(){return true;});
        if(!anR)throw new Error(c.name+' necesita la accion de uno de tus grupos');
        paidR={uid:anR.uid,name:card(anR.cardId).name};
        spendGroupToken(pid,anR.uid);
      }else if(typeof eff.payPower==='number'){
        if(pl.illumTokens>=1){
          pl.illumTokens--;
          paidR={uid:pl.illumId,name:'Illuminati'};
        }else{
          var accR=0;
          var anR2=opts.aidUid?findNode(opts.aidUid):null;
          if(opts.aidUid&&(!anR2||findOwnerPid(opts.aidUid)!==pid))
            throw new Error('El grupo que aporta la accion debe ser tuyo');
          if(!anR2)anR2=firstUsableAid(pid,function(cc,nn){
            if(eff.payShareAlign){
              var sa=nodeAligns(nn,cc);
              var okA=false;
              (dR.aligns||[]).forEach(function(a){if(sa.indexOf(a)>=0)okA=true;});
              if(!okA)return false;
            }
            return accR<eff.payPower;
          });
          if(!anR2||accR>=eff.payPower)
            throw new Error(c.name+' necesita '+eff.payPower+' de Poder de grupos'+
              (eff.payShareAlign?' que compartan una alineacion con el grupo tomado':'')+
              ', o una accion de tu Illuminati');
          accR+=curPower(anR2);
          paidR={uid:anR2.uid,name:card(anR2.cardId).name,power:accR};
          spendGroupToken(pid,anR2.uid);
        }
      }else{
        throw new Error(c.name+': el coste de esta carta no esta declarado');
      }
      dR.returnedBy={pid:pid,name:pl.name,cardName:c.name};
      dR.blocked=!!eff.alsoBlocks;
      log(pl.name+' juega '+c.name+': '+cap(dR.label||'el takeover')+
        ' queda devuelto a la mano de '+S.players[evR.byPid].name+
        (dR.blocked?' y no podra repetir el takeover este turno':'')+
        ' (accion de '+paidR.name+')');
      lastResult={ok:true,negated:true,card:c.name,kind:'autoTakeover',
        by:S.players[evR.byPid].name,returnedLabel:dR.label,blocked:!!dR.blocked,paidWith:paidR};
      break;}
    case 'declared_noop':{
       /* LIMITACION DECLARADA: carta sin subsistema que la sostenga (tratos,
        * ataques fuera de turno, texto ilegible). Se juega en tu turno y se
        * descarta sin efecto, para que sea jugable online. No inventa regla. */
       log(c.name+': declarado como no-op (subsistema no disponible)');
       removeFromHand(pl,cIdx);
       S.plotDiscard.push(cIdx);
       lastResult={ok:true,card:c.name,kind:'declared_noop',noop:true};
       break;
     }
     case 'resource_recover':{
       if(!S.lastDestroyedResource)
         throw new Error(c.name+': no hay ningun Resource destruido/descartado recientemente para recuperar');
       var rcr=S.lastDestroyedResource;
       var cardR=card(rcr.cardId);
       S.players[pid].hand.push(rcr.cardId);
       log(c.name+': recuperas '+ (cardR?cardR.name:rcr.cardId) +' (no fue destruido)');
       S.lastDestroyedResource=null;
       lastResult={ok:true,card:c.name,kind:'resource_recover',recovered:rcr.cardId};
       break;
     }
     case 'resource_destroy':{
      /* 278 Hex -- "A Magic Resource controlled by a rival is destroyed. Discard
       * its card." + "requires an action by your Illuminati, or by a Magic group
       * with a Power of 3 or more" + "at any time EXCEPT during a privileged
       * attack".
       *
       * DECLARACION (interpretacion 5 de L6): el texto dice "A Magic Resource",
       * pero el mazo NO tiene clasificacion de Resources: 34 de los 35 tienen
       * `subtype:null` (medido en L4, el mismo motivo por el que se solto el
       * "Gadget Resource" de 270). El Resources se busca de un rival y ya esta;
       * lo que SI se filtra es el COSTE, porque "a Magic group" usa el atributo
       * `magic`, que si existe en el mazo. No se inventa ninguna categoria. */
      if(eff.notDuringPrivileged&&S.attack&&S.attack.privilege)
        throw new Error(c.name+': no se puede jugar durante un ataque privilegiado');
      if(typeof eff.payAttr!=='string')
        throw new Error(c.name+': el coste de esta carta no esta declarado (eff.payAttr)');
      /* 278 no tiene objetivo que elegir: el texto dice "A Magic Resource
       * controlled by a RIVAL", y el mazo no tiene clasificacion de Resources
       * (interpretacion 5), asi que el rival se deduce. Sin `opts.rivalPid` se
       * elige el PRIMER rival que tenga Resources, que es determinista; con el
       * se respeta el que pase la UI. Antes el valor por defecto era `pid`, lo
       * que hacia que la carta fuera INJUGABLE salvo que el llamante conociera un
       * parametro que la UI no tiene forma de enviar: el mismo defecto que
       * `alignFromTarget` resolvia en 268. */
      var rpid=opts.rivalPid;
      if(rpid==null){
        for(var rq=0;rq<S.players.length;rq++){
          if(rq!==pid&&S.players[rq].resources.length){rpid=rq;break;}
        }
      }
      var rpv=S.players[rpid];
      if(rpid==null||rpid===pid)throw new Error(c.name+': solo destruye Resources de un rival');
      if(!rpv||!rpv.resources.length)
        throw new Error(c.name+': '+cap(S.players[pid].name)+' no tiene ningun Resource en juego');
      var rx=opts.resUid;
      if(rx){
        var hitR=false;
        rpv.resources.forEach(function(r){if(r.uid===rx)hitR=true;});
        if(!hitR)throw new Error(c.name+': ese Resource ya no esta en juego');
      }
      var anX=opts.aidUid?findNode(opts.aidUid):null;
      if(opts.aidUid&&(!anX||findOwnerPid(opts.aidUid)!==pid))
        throw new Error('El grupo que aporta la accion debe ser tuyo');
      if(!anX)anX=firstUsableAid(pid,function(cc,nn){
        if(!hasAttr(cc,eff.payAttr,nn))return false;
        if(typeof eff.payMinPower==='number'&&curPower(nn)<eff.payMinPower)return false;
        return true;
      });
      if(!anX)throw new Error(c.name+' necesita la accion de tu Illuminati o de un grupo '+
        eff.payAttr+(typeof eff.payMinPower==='number'?(' con Poder '+eff.payMinPower+' o mas'):''));
      spendGroupToken(pid,anX.uid);
      var atX=-1;
      rpv.resources.forEach(function(r,i){
        if(atX<0&&(rx?r.uid===rx:rx==null))atX=i;
      });
      var entX=rpv.resources.splice(atX,1)[0];
      S.groupDiscard.push(entX.cardId);
      log(pl.name+' juega '+c.name+': el Resource '+card(entX.cardId).name+
        ' de '+rpv.name+' se destruye y se descarta (accion de '+card(anX.cardId).name+')');
      lastResult={ok:true,negated:true,card:c.name,kind:'resource_destroy',
        target:card(entX.cardId).name,targetPid:rpid,owner:rpv.name,
        paidWith:{uid:anX.uid,name:card(anX.cardId).name}};
      break;}
    case 'force_discard_exposed':{
      /* 259 Foiled! -- "You may force any rival to discard one exposed Goal card."
       * + "may be used at any time, but requires an action a Media group".
       *
       * DECLARACION (interpretacion 6 de L6): el descarte pasa por
       * `discardPlot()`, el unico punto de entrada al descarte de Plots (P1-025).
       * Es una consecuencia deliberada: la Plot forzadamente descartada PODRA
       * ser robada despues por Stealing the Plans (374), que reacciona al mismo
       * suceso `plotDiscarded`. Forzarla por el motor seria mas simple pero
       * abriria una segunda ruta al descarte y la dejaria fuera de la ventana. */
      var needActF=actionCostAttr(eff);
      if(typeof needActF!=='string')
        throw new Error(c.name+': el coste de esta carta no esta declarado');
      var fpid=opts.rivalPid!=null?opts.rivalPid:(pid===0?1:0);
      var fpv=S.players[fpid];
      if(!fpv)throw new Error(c.name+': ese rival no existe');
      var exposedF=fpv.exposedPlots.filter(function(ix){
        var cc=card(ix);
        return cc&&cc.subtype==='goal';
      });
      if(!exposedF.length)
        throw new Error(c.name+': '+cap(fpv.name)+' no tiene ninguna carta de Objetivo expuesta');
      var fx=opts.exposedIdx;
      if(fx!=null&&exposedF.indexOf(fx)<0)
        throw new Error(c.name+': esa carta de Objetivo ya no esta expuesta');
      if(fx==null)fx=exposedF[0];
      var anF=opts.aidUid?findNode(opts.aidUid):null;
      if(opts.aidUid&&(!anF||findOwnerPid(opts.aidUid)!==pid))
        throw new Error('El grupo que aporta la accion debe ser tuyo');
      if(!anF)anF=firstUsableAid(pid,function(cc,nn){
        return hasAttr(cc,needActF,nn);
      });
      if(!anF)throw new Error(c.name+' necesita la accion de un grupo '+needActF);
      spendGroupToken(pid,anF.uid);
      var nameF=card(fx).name;
      /* La carta sale TAMBIEN de `exposedPlots`: `discardPlot` solo la mete en el
       * descarte de Plots, asi que sin esta linea la misma carta de Objetivo
       * seguiria "expuesta" y 259 podria forzarla a descartar dos veces. Es el
       * mismo motivo por el que §38 filtra `exposedPlots` al cerrar la mano. */
      var exAt=fpv.exposedPlots.indexOf(fx);
      if(exAt>=0)fpv.exposedPlots.splice(exAt,1);
      discardPlot(fx,fpid);
      log(pl.name+' juega '+c.name+': '+fpv.name+' descarta su '+nameF+
        ' (accion de '+card(anF.cardId).name+')');
      lastResult={ok:true,negated:true,card:c.name,kind:'force_discard_exposed',
        target:nameF,targetPid:fpid,owner:fpv.name,
        paidWith:{uid:anF.uid,name:card(anF.cardId).name}};
      break;}
    /* ================= L7 - INTRUSIÓN EN PLOTS OCULTOS (4 cartas) =================
     * DECLARACIÓN que hace a esta familia distinta de las otras tres ventanas:
     * aquí la ventana se abre SIEMPRE, tenga o no alguien una carta para
     * responder. En §33/§37/§38, si nadie puede reaccionar, la ventana no se
     * abre y el efecto se aplica en el acto; pero en L7 el efecto ES la decisión
     * ("mira y elige"), así que no hay nada que aplicar sin ella. Que 242 esté o
     * no en la mano del rival sólo cambia si puede anularse, no si la ventana
     * existe. Abrir siempre es lo que hace falta para que la UI pueda listar.
     *
     * En los cuatro casos el orden es el mismo y por los mismos motivos:
     *   1. el rival y sus Plot ocultas existen            (si no, la carta no hace
     *      nada: EN 303, 322 y 386 eso es un fallo de quien la juega, no un
     *      silencio del motor);
     *   2. quién puede pagar el coste impreso           (se localiza, NO se paga);
     *   3. SE PAGA, aquí y sólo aquí                    (P1-022: el coste se cobra
     *      después de todas las validaciones, porque si se cobraría antes el
     *      rechazo dejaría al jugador sin ficha - P1-033);
     *   4. se abre la ventana, que aplica al cerrarse.
     */
    case 'turn_start_block':{
      /* L8c — 405 Unlucky 13. El timing ES la ventana: solo es jugable cuando
       * S.pendingTurnStart esta abierto (lo abre E.endTurn, entre turnos), y el
       * objetivo es el jugador cuyo turno va a empezar. REGLA DEL CASO: se valida
       * TODO antes de tocar nada; beginTurn dentro del case es seguro porque nada
       * toca la mano del actor y el tail de playPlot (descartar la carta jugada)
       * corre despues.
       *
       * P1-054 (corrige P1-050): "Requires Magic Action" NO es un tipo de accion con
       * nombre — los Action Tokens son genericos (glass pebbles). El glosario define
       * Magic como ATRIBUTO de carta, asi que el pagador se busca en el plano de
       * ATRIBUTOS con hasAttr, el MISMO helper del patron requireActionFromAttr
       * (ver engine.js:2707). Leerlo como `alignments.indexOf('magic')` era
       * reincidencia exacta de P1-018: 0 grupos tienen la alineacion magic y 9 la
       * tienen como atributo, luego la validacion era CODIGO MUERTO y la carta
       * era literalmente injugable. firstUsableAid ya excluye la root Illuminati. */
      var plTS=S.players[pid];
      var W2=S.pendingTurnStart;
      if(!W2)throw new Error(c.name+': solo es jugable al comienzo del turno de un rival (no hay ventana de reaccion abierta)');
      if(W2.forPid===pid)throw new Error(c.name+': no puedes bloquear el comienzo de tu propio turno');
      var needActTS=actionCostAttr(eff);
      var aidTS=firstUsableAid(pid,function(cTS,nTS){return hasAttr(cTS,needActTS,nTS);});
      if(!aidTS)throw new Error(c.name+': Requires Magic Action — se necesita la acción de un grupo tuyo con el atributo magic');
      spendGroupToken(pid,aidTS.uid);
      var tgtTS=S.players[W2.forPid];
      tgtTS.flags.noPlotUntilTurnEnd=S.turn+1;
      log(c.name+': '+plTS.name+' bloquea el robo de Plot cards de '+tgtTS.name+' hasta el final de su turno');
      S.pendingTurnStart=null;
      S.phase='begin';
      E.beginTurn(W2.forPid);
      lastResult={blocked:tgtTS.name,turn:tgtTS.flags.noPlotUntilTurnEnd};
      break;
    }
    case 'turn_start_lock':{
      /* L31 — 366 Senate Investigating Committee. Mismo timing que 405 (la
       * ventana S.pendingTurnStart que abre E.endTurn): el actor es el rival de
       * quien va a empezar el turno. Coste: "It requires the action of a
       * Government group with a Power of at least 5" — government es ALINEACION
       * (P1-018) y Power es curPower. "It cannot affect the Discordians!" se
       * valida ANTES de pagar (P1-033). "No player can be hit by more than one
       * Senate Investigating Committee in a single game. If someone tries a
       * second time, the card has no effect and is discarded": senateHits es
       * propiedad PERMANENTE del jugador (beginTurn no la toca); la carta
       * jugada va al descarte por la cola de E.playPlot. */
      var plSI=S.players[pid];
      var W3=S.pendingTurnStart;
      if(!W3)throw new Error(c.name+': solo es jugable al comienzo del turno de un rival (no hay ventana de reaccion abierta)');
      if(W3.forPid===pid)throw new Error(c.name+': no puedes investigar el comienzo de tu propio turno');
      var tgtSI=S.players[W3.forPid];
      var icSI=illuCard(W3.forPid);
      if(icSI&&icSI.effect&&icSI.effect.code==='discordian')
        throw new Error(c.name+': no puede afectar a los Discordianos');
      var aidSI=firstUsableAid(pid,function(cSI,nSI){
        return nodeAligns(nSI,cSI).indexOf('government')>=0&&curPower(nSI)>=5;});
      if(!aidSI)throw new Error(c.name+': Requires Government Action — se necesita la accion de un grupo tuyo con alineacion government y Power 5 o mas');
      spendGroupToken(pid,aidSI.uid);
      if(tgtSI.senateHits){
        log(c.name+': '+tgtSI.name+' ya fue investigado esta partida — la carta no tiene efecto y se descarta');
        lastResult={ok:true,fizzled:true,target:tgtSI.name};
        break;
      }
      tgtSI.senateHits=1;
      tgtSI.flags.senateLock=S.turn+1;
      log(c.name+': '+plSI.name+' investiga a '+tgtSI.name+' — este turno solo puede robar cartas y colocar Action tokens');
      S.pendingTurnStart=null;
      S.phase='begin';
      E.beginTurn(W3.forPid);
      lastResult={ok:true,locked:tgtSI.name,turn:tgtSI.flags.senateLock};
      break;
    }
    case 'feud_pick':{
      /* L31 — 300 Let's You and Him Fight. "Pick a rival and draw two Groups
       * randomly from his hand. Choose one for him to discard; the other is
       * returned to his hand. (For purposes of this card, Resources count as
       * Groups.) If your victim has only one Group card, he loses it."
       * La eleccion del rival es el PRIMERO con cartas Group o Resource en mano
       * (P1-034a: el objetivo es visible en pantalla, no un selector nuevo). */
      var plLY=S.players[pid];
      if((plLY.illumTokens||0)<1)throw new Error(c.name+': Requires Illuminati Action');
      var rvLY=null;
      for(var qLY=0;qLY<S.players.length;qLY++){
        if(qLY===pid)continue;
        var hasLY=S.players[qLY].hand.some(function(ixLY){
          var tLY=C.cards[ixLY].type;return tLY==='group'||tLY==='resource';});
        if(hasLY){rvLY=qLY;break;}
      }
      if(rvLY==null)throw new Error(c.name+': ningun rival tiene cartas de Group o Resource en la mano');
      var poolLY=S.players[rvLY].hand.filter(function(ixLY){
        var tLY=C.cards[ixLY].type;return tLY==='group'||tLY==='resource';});
      plLY.illumTokens--;
      if(poolLY.length===1){
        var onlyLY=poolLY[0];
        var kLY=S.players[rvLY].hand.indexOf(onlyLY);
        S.players[rvLY].hand.splice(kLY,1);
        S.groupDiscard.push(onlyLY);
        log(c.name+': '+plLY.name+' instiga la pelea — '+S.players[rvLY].name+' pierde su unica carta de '+card(onlyLY).type);
        lastResult={ok:true,card:c.name,victim:S.players[rvLY].name,lost:card(onlyLY).name};
        break;
      }
      var copyLY=poolLY.slice(),pickLY=[];
      for(var pLY=0;pLY<2;pLY++){
        var jLY=Math.floor(_rnd()*copyLY.length);
        pickLY.push(copyLY.splice(jLY,1)[0]);
      }
      pickLY.forEach(function(ixLY){
        var k2LY=S.players[rvLY].hand.indexOf(ixLY);
        if(k2LY>=0)S.players[rvLY].hand.splice(k2LY,1);
      });
      S.pendingLyhf={byPid:pid,rivalPid:rvLY,cards:pickLY};
      log(c.name+': '+plLY.name+' instiga la pelea entre los agentes de '+S.players[rvLY].name+' — elige cual carta descarta');
      lastResult={ok:true,pending:true,card:c.name,victim:S.players[rvLY].name};
      break;
    }
    case 'fraternal_draw':
      throw new Error(c.name+': no se juega desde la mano — gasta la accion del grupo con la botonera (Fraternal Orders)');
    case 'corporate_extra_draw':
      throw new Error(c.name+': habilidad pasiva — el robo extra de Plot se aplica solo al comenzar tu turno');
    case 'linked_token_source':
      throw new Error(c.name+': no se juega desde la mano — es un Resource y se coloca con su accion Illuminati');
    case 'controller_token_if':
      throw new Error(c.name+': habilidad pasiva — la ficha extra del controlador se aplica solo al comenzar el turno');
    case 'self_tokens_double':
      throw new Error(c.name+': habilidad pasiva — sus dos fichas de accion se reparten al comenzar el turno');
    case 'communist_bonuses':
      throw new Error(c.name+': habilidad pasiva — los bonos Communist se aplican al declarar ataques');
    case 'atk_bonus':
      throw new Error(c.name+': habilidad pasiva — sus bonos de ataque se aplican al resolver el ataque');
    case 'def_bonus':
      throw new Error(c.name+': habilidad pasiva — sus bonos de defensa se aplican al resolver el ataque enemigo');
    case 'combo_bonus':
      throw new Error(c.name+': habilidad pasiva — sus bonos de ataque y defensa se aplican al resolver ataques');
    case 'attack_immune':
      throw new Error(c.name+': habilidad pasiva — su inmunidad se aplica al declarar el ataque enemigo');
    case 'power_grant':
      throw new Error(c.name+': habilidad pasiva — su bonus de Poder se aplica a los grupos que protege');
    case 'power_per_count':
      throw new Error(c.name+': habilidad pasiva — su Poder se recalcula por cada grupo que cuenta');
    case 'undergroundnewspapers':
      throw new Error(c.name+': habilidad pasiva — su robo de Plot se aplica al ayudar a destruir');
    case 'power_if_card':
      throw new Error(c.name+': habilidad pasiva — su Poder se recalcula al mirar las cartas en juego');
    case 'punk_ban_aids':
      throw new Error(c.name+': habilidad pasiva — ningun Weird o Liberal ayuda al objetivo cuando participa');
    case 'opec_roll':
      throw new Error(c.name+': habilidad pasiva — su Poder se fija al empezar el turno de su dueno');
    case 'nephews':
      throw new Error(c.name+': habilidad pasiva - su tirada de 2d6 y el robo extra se aplican al comenzar el turno');
    case 'comics_zero':
      throw new Error(c.name+': habilidad pasiva — la Resistance del objetivo Weird baja a 0');
    case 'eff_shield':
      throw new Error(c.name+': habilidad pasiva — el Poder de los defensores de un Computer se dobla');
    case 'kkk_double':
      throw new Error(c.name+': habilidad pasiva — su bono de Poder se aplica al resolver ataques a destruir');
    case 'pollster_shield':
      throw new Error(c.name+': habilidad pasiva — anula las penalizaciones de alineacion que van contra su dueno');
    case 'puppet_align':
      throw new Error(c.name+': habilidad pasiva — sus titeres leen alineaciones modificadas');
    case 'group_action':
      throw new Error(c.name+': habilidad activa: se usa con su accion, no jugandola');
    case 'hand_limit_bonus':
      throw new Error(c.name+': habilidad pasiva: su bonus de limite se aplica mientras se le controle');
    case 'no_goal_destroy':
      throw new Error(c.name+': habilidad pasiva — destruirla no cuenta para ninguna meta');
    case 'weird_refuel':
      throw new Error(c.name+': no se juega desde la mano — es un Resource y se coloca con su accion Illuminati');
    case 'disaster_mod':
      throw new Error(c.name+': no se juega desde la mano — es un Resource y se coloca con su accion Illuminati');
    case 'market_strip':{
      /* L32 — 305 Market Manipulation: "This card may be used at any time.
       * Remove the Action tokens from any Corporative group (if you choose)
       * and any or all Bank groups. This does not count as an action." Sin
       * coste (no paga accion); al menos un objetivo para que no sea no-op. */
      var msc32=[];
      var mco32=opts.corporateUid;
      if(mco32!=null){
        var mn32=findNode(mco32);
        var mc32=mn32?card(mn32.cardId):null;
        if(!mn32||findOwnerPid(mco32)<0)throw new Error(c.name+': el grupo Corporate no esta en juego');
        if(!mc32||nodeAligns(mn32,mc32).indexOf('corporate')<0)throw new Error(c.name+': '+mc32.name+' no es un grupo Corporate');
        msc32.push({uid:mco32,name:mc32.name});
      }
      var mbks32=(opts&&opts.bankUids)||[];
      if(!Array.isArray(mbks32))throw new Error(c.name+': bankUids tiene que ser una lista');
      for(var iM32=0;iM32<mbks32.length;iM32++){
        var bn32=findNode(mbks32[iM32]);
        var bc32=bn32?card(bn32.cardId):null;
        if(!bn32)throw new Error(c.name+': el grupo Bank no esta en juego');
        if(!bc32||!hasAttr(bc32,'bank',bn32))throw new Error(c.name+': '+bc32.name+' no es un grupo Bank');
        msc32.push({uid:mbks32[iM32],name:bc32.name});
      }
      if(msc32.length<1)throw new Error(c.name+': elige al menos un grupo Corporate o Bank');
      msc32.forEach(function(tM32){
        var tnM32=findNode(tM32.uid);
        tnM32.tokens=0;
      });
      log(c.name+': se retiran las fichas de accion de '+msc32.map(function(tM32){return tM32.name;}).join(', ')+' (no cuenta como accion)');
      lastResult={ok:true,card:c.name,kind:'market_strip',stripped:msc32.map(function(tM32){return tM32.name;})};
      break;
    }
    case 'extra_takeover':{
      /* L32 — 342 Power Grab: "Play this card on your turn, immediately after
       * your automatic takeover. You may make another automatic takeover of
       * any Group or Resource. You turn ends immediately; you get new Action
       * tokens, but you may do nothing else." El flag autoTakeover es "ya
       * usaste TU takeover este turno" (beginTurn lo resetea). El turno
       * termina en el gancho del final de playPlot, cuando la carta ya salio
       * de la mano. */
      if(pl.flags.autoTakeoverBlocked)throw new Error(c.name+': un rival bloqueo tus takeovers automaticos este turno');
      if(!pl.flags.autoTakeover)throw new Error(c.name+': "immediately after your automatic takeover" — aun no hiciste tu takeover automatico este turno');
      var tkH32=opts.takeoverHandIdx;
      if(tkH32==null)throw new Error(c.name+': elige la carta (Group o Resource) de tu mano para el segundo takeover');
      var tkC32=card(tkH32);
      if(!tkC32||(tkC32.type!=='group'&&tkC32.type!=='resource'))throw new Error(c.name+': "any Group or Resource" — "'+(tkC32?tkC32.name:'?')+'" no lo es');
      if(pl.hand.indexOf(tkH32)<0)throw new Error(c.name+': esa carta no esta en tu mano');
      if(tkC32.type==='resource'){
        removeFromHand(pl,tkH32);
        pl.resources.push({uid:'r'+(S.uidCounter++),cardId:tkH32,linkedTo:(opts&&opts.parentUid)||pl.illumId,tokens:0});
        log(c.name+': segundo takeover automatico — '+pl.name+' coloca el recurso '+tkC32.name);
      }else{
        var ndT32=placeUnder(pid,tkH32,opts.parentUid);
        log(c.name+': segundo takeover automatico — '+pl.name+' toma posesion de '+tkC32.name);
        openEventWindow({kind:'autoTakeover',byPid:pid,label:'takeover automatico (Power Grab) de '+tkC32.name,
          data:{nodeUid:ndT32.uid,cardIdx:tkH32,aligns:nodeAligns(ndT32,tkC32).slice(),
                returnedBy:null,blocked:null}});
      }
      pl.flags.turnEndsAfterPlot=true;
      lastResult={ok:true,card:c.name,kind:'extra_takeover',took:tkC32.name,turnEnded:true};
      break;
    }
    case 'deck_manip':{
      /* L8a — 361 Savings & Loan Scam / 388 The Big Sellout / 411 Voodoo Economics.
       * Las tres son una sola rama porque las tres manipulan MAZOS, pero cada una
       * hace una operacion distinta, y el dato `mode` es lo que decide cual.
       * `ownTurn` NO se revalida aqui: el gate `instant` de E.playPlot ya aplico
       * `requireOwnMain` porque solo 361 trae `anyTime`.
       *
       * REGLA DE ORO DEL CASO: todo se VALIDA y se cuenta ANTES de tocar nada, y las
       * salidas son irreversibles (411 QUEMA cartas). Validar despues de quitar seria
       * perder cartas de un jugador por un error de interfaz. */
      var plD=S.players[pid], dm=eff;
      /* L8c — 405: "He can draw no Plot cards, for any reason": "any reason"
       * incluye 361. El chequeo va ANTES del coste (regla de oro del caso: validar
       * antes de mutar) — si el robo va a estar bloqueado, la ficha no se gasta. */
      if(dm.mode==='draw'&&plotDrawBlocked(pid))
        throw new Error(c.name+': Unlucky 13 bloquea el robo de Plot cards este turno');
      /* 361 "Using this card is an action for one group": gasta una ficha de grupo ya
       * puesta. No es lo mismo que una accion de grupo nueva (que pondria beginTurn),
       * asi que se busca un grupo con ficha DISPONIBLE, no cualquiera. */
      if(dm.payGroupAction){
        /* OJO: el predicado de firstUsableAid recibe (carta, nodo), NO el nodo solo
         * (engine ~2453), asi que un filtro que mire `nd.tokens` nunca casa y la carta
         * se rechazaria siempre. Aqui no hace falta filtro ninguno: firstUsableAid ya
         * descarta lo que no tiene ficha y lo que no puede tenerla (noTokensFlag), que
         * es exactamente el requisito impreso de 361. */
        var payerD=firstUsableAid(pid);
        if(!payerD)throw new Error(c.name+': no tienes ningun grupo con una ficha de accion disponible para "using this card is an action for one group"');
        spendGroupToken(pid,payerD.uid);
      }
      var outD={mode:dm.mode,discarded:[],burned:[],drawn:[],bonus:[]};
      if(dm.mode==='draw'){
        var nD=dm.drawPlot|0,got=0;
        for(var qD=0;qD<nD;qD++){var dcD=drawFrom(S.plotDeck,S.plotDiscard,'plot');if(!dcD)break;plD.hand.push(dcD);got++;}
        if(got===0)throw new Error(c.name+': tu mazo de Plot cards esta vacio: no hay nada que robar');
        outD.drawn=got;
        log('— '+plD.name+': '+c.name+' roba '+got+' Plot card(s) de su mazo');
      }else if(dm.mode==='burn'){
        /* 411: "discard up to ten Plot Cards from the top of your deck, REMOVING THEM
         * PERMANENTLY FROM PLAY". Quemar = sacar sin mandar al descarte: si fuera al
         * descarte, drawFrom lo rebarajaria y el "permanently" seria falso. */
        var wantD=(opts.n==null?0:opts.n)|0;
        if(wantD<0)throw new Error(c.name+': el numero de Plot cards a descartar no puede ser negativo');
        var maxD=Math.min(dm.burnMax|0,S.plotDeck.length);
        if(wantD>maxD)throw new Error(c.name+': no puedes descartar mas de '+dm.burnMax+' Plot cards, y ahora mismo tu mazo solo tiene '+S.plotDeck.length);
        /* 411 Unlimited: "You must spend your Illuminati action" y "No player may use this
           card more than once a game." Se valida ANTES de quemar (regla de oro del caso). */
        if(plD.flags.voodooUsed)throw new Error(c.name+': "No player may use this card more than once a game" — '+plD.name+' ya la ha usado');
        if(plD.illumTokens<1)throw new Error(c.name+': "You must spend your Illuminati action" — no te quedan acciones de tu Illuminati');
        var burnD=topOfDeck(S.plotDeck,wantD);
        if(burnD.length!==wantD)throw new Error(c.name+': tu mazo de Plot cards esta vacio');
        for(var bD=0;bD<burnD.length;bD++){/* las quemadas salen de circulacion, no al descarte */}
        outD.burned=burnD;
        log('— '+plD.name+': '+c.name+' saca '+burnD.length+' Plot card(s) de su mazo permanentemente');
        outD.bonus=applyBonusUids(pid,opts.bonusUids,burnD.length,c.name,dm.bonusMaxPerGroup|0||1);
        if(outD.bonus.length)log('— tokens extra de accion en '+outD.bonus.join(', '));
        plD.illumTokens--; plD.flags.voodooUsed=true;
      }else if(dm.mode==='sellout'){
        /* 388: "pick up to ten Groups and/or Resources from your hand ... You may also
         * discard the top card(s) from your Groups deck, as long as the TOTAL is ten or
         * less." El techo es SUMA, no de cada fuente. Y "For each GROUP you discard"
         * cuenta los Groups de la mano y los de la cima, pero NO los Resources. */
        var selD=Array.isArray(opts.handIx)?opts.handIx:[];
        /* P1-058: `selD` (y `opts.handIx`) son IDENTIDADES de carta (indices de
         * catalogo), pero `plD.hand.splice` exige una POSICION dentro de la mano.
         * Antes se empujaba la identidad a `idxD` y se perdia `ciD`, de modo que el
         * splice borraba la carta que OCUPARA esa posicion (que solo coincide por
         * casualidad cuando el indice de catalogo cae en una mano corta) mientras
         * `card(idxD[dD])` anadia al descarte la carta elegida. Medido en 600
         * repartos: 600/600 con posicion != indice y 8/600 (1.3%, el ~1/100 que
         * hacia flaquear S9) con la mano INTACTA y una copia nueva en el descarte,
         * o sea duplicacion de carta. Ahora `idxD` guarda POSICIONES y `disD` las
         * IDENTIDADES para `lastResult`, que es lo que la UI debe ver. */
        var seenD={},earD=0,idxD=[],disD=[];
        for(var sD=0;sD<selD.length;sD++){
          var hD=selD[sD];
          if(seenD[hD])throw new Error(c.name+': la misma carta de tu mano no se puede descartar dos veces');
          seenD[hD]=1;
          var ciD=plD.hand.indexOf(hD);
          if(ciD<0)throw new Error(c.name+': esa carta ya no esta en tu mano');
          var hcD=card(hD);
          if(dm.handTypes.indexOf(hcD.type)<0)throw new Error(c.name+': solo puedes descartar Groups y/o Resources de tu mano (esa carta es de tipo "'+hcD.type+'")');
          idxD.push(ciD);
          disD.push(hD);
          if(hcD.type==='group')earD++;
        }
        var dWantD=(opts.n==null?0:opts.n)|0;
        if(dWantD<0)throw new Error(c.name+': el numero de cartas a descartar de la cima de tu mazo no puede ser negativo');
        if(idxD.length+dWantD>dm.maxTotal)
          throw new Error(c.name+': puedes descartar como maximo '+dm.maxTotal+' cartas entre la mano y la cima de tu mazo (has pedido '+(idxD.length+dWantD)+')');
        var deckD=topOfDeck(S.groupDeck,dWantD);
        if(deckD.length!==dWantD)throw new Error(c.name+': tu mazo de Groups esta vacio');
        for(var gD=0;gD<deckD.length;gD++){
          /* Resources y Groups comparten mazo en este motor (ambos salen de
           * S.groupDeck), asi que `S.groupDiscard` es el unico descarte que existe
           * para los dos, y el rebarajado de drawFrom tambien los devuelve. */
          S.groupDiscard.push(deckD[gD]);
          if(card(deckD[gD]).type==='group')earD++;
        }
        outD.discarded=disD;outD.deckTop=deckD;
        log('— '+plD.name+': '+c.name+' descarta '+idxD.length+' carta(s) de su mano y '+deckD.length+' de la cima de su mazo');
        outD.bonus=applyBonusUids(pid,opts.bonusUids,earD,c.name,dm.bonusMaxPerGroup|0||1);
        if(outD.bonus.length)log('— tokens extra de accion en '+outD.bonus.join(', '));
        /* Los indices de mano dejan de ser validos en cuanto se borran, asi que el
         * descarte se hace al final y en orden DESCENDENTE: si no, al borrar el mayor
         * se desplazan todos los menores y elucle se vuelve a borrar. Y se empuja lo
         * que `splice` devuelve (la identidad real que estaba en esa posicion), no
         * `card(idxD[dD])`: con el P1-058 eso metia en el descarte una carta que el
         * jugador no habia elegido. */
        idxD.sort(function(a,b){return b-a;});
        for(var dD=0;dD<idxD.length;dD++){S.groupDiscard.push(plD.hand.splice(idxD[dD],1)[0]);}
      }else{
        throw new Error(c.name+': modo de manipulacion de mazo desconocido ("'+dm.mode+'")');
      }
      lastResult=outD;
      break;
    }
    case 'peek_steal':{
      /* 303 Logic Bomb: "one group with a Power of 6 or more". Se mira el Poder
       * IMPRESO de la carta, no el actual: es el mismo criterio que `minPower` en
       * las clausulas de L3a (§42.5), porque el texto habla de "un grupo con un
       * Poder de 6 o más", que es un dato de la carta, y así el coste no cambia
       * cuando otra carta suba el Poder del grupo. */
      if(eff.payMinPower==null)throw new Error(c.name+': la carta no declara el Poder minimo que exige');
      var rS1=opts.rivalPid!=null?opts.rivalPid:firstRivalWithHidden(pid);
      if(rS1==null||rS1<0||rS1===pid)throw new Error(c.name+': elige un rival que tenga alguna Plot oculta');
      var hidS=hiddenPlotsOf(rS1);
      if(!hidS.length)throw new Error(c.name+': '+S.players[rS1].name+' no tiene ninguna Plot oculta');
      var ndS=firstUsableAid(pid,function(cc){return typeof cc.power==='number'&&cc.power>=eff.payMinPower;});
      if(!ndS)throw new Error(c.name+': necesitas la accion de un grupo con un Poder de '+eff.payMinPower+' o mas');
      spendGroupToken(pid,ndS.uid);
      openPeekWindow({kind:eff.kind,label:c.name+' sobre las Plot de '+S.players[rS1].name,byPid:pid,rivalPid:rS1});
      log(c.name+': '+pl.name+' mira '+hidS.length+' Plot oculta(s) de '+S.players[rS1].name+
          ' (accion de '+card(ndS.cardId).name+')');
      lastResult={ok:null,pending:true,peek:true,card:c.name,rival:S.players[rS1].name,
        hidden:hidS.length,paidWith:{uid:ndS.uid,name:card(ndS.cardId).name},
        reason:'ventana de espionaje abierta'};
      break;}
    case 'peek_expose':{
      /* 322 Mutual Betrayal: "This card requires an action by one group" - sin
       * mas filtro, cualquier grupo propio sirve. Reutiliza `payAnyGroup`, el
       * mismo calificador que 210 Botched Contact ya usa en §50. */
      var rS2=opts.rivalPid!=null?opts.rivalPid:firstRivalWithHidden(pid);
      if(rS2==null||rS2<0||rS2===pid)throw new Error(c.name+': elige un rival que tenga alguna Plot oculta');
      var hidE=hiddenPlotsOf(rS2);
      if(!hidE.length)throw new Error(c.name+': '+S.players[rS2].name+' no tiene ninguna Plot oculta');
      var ndE=firstUsableAid(pid,function(){return true;});
      if(!ndE)throw new Error(c.name+': necesita la accion de uno de tus grupos');
      spendGroupToken(pid,ndE.uid);
      openPeekWindow({kind:eff.kind,label:c.name+' sobre las Plot de '+S.players[rS2].name,byPid:pid,rivalPid:rS2});
      log(c.name+': '+pl.name+' mira '+hidE.length+' Plot oculta(s) de '+S.players[rS2].name+
          ' (accion de '+card(ndE.cardId).name+')');
      lastResult={ok:null,pending:true,peek:true,card:c.name,rival:S.players[rS2].name,
        hidden:hidE.length,exposeEqual:hidE.length,
        paidWith:{uid:ndE.uid,name:card(ndE.cardId).name},
        reason:'ventana de espionaje abierta'};
      break;}
    case 'peek_rob':{
      /* 386 The Auditor from Hell: "This card may only be used by the Network or a
       * Computer group, or by a Bank group. It counts as an action for that
       * group." Son TRES pagadores y el texto los enumera, asi que se comprueban
       * en ese orden: primero los grupos por atributo, despues el Illuminati por
       * `effect.code`. Es exactamente el patron que ya uso 278 Hex en §50
       * ("your Illuminati, or by a Magic group with a Power of 3 or more"), y por
       * eso el calificador de atributo es `payAttrAny` (una disyuncion) y no
       * `payAttr` (un solo atributo): "Computer group, or a Bank group" son dos. */
      var rR1=opts.rivalPid!=null?opts.rivalPid:firstRivalWithHidden(pid);
      if(rR1==null||rR1<0||rR1===pid)throw new Error(c.name+': elige un rival que tenga alguna Plot oculta');
      var hidR=hiddenPlotsOf(rR1);
      if(!hidR.length)throw new Error(c.name+': '+S.players[rR1].name+' no tiene ninguna Plot oculta');
      var ndR=null,viaR=null;
      if(Array.isArray(eff.payAttrAny)&&eff.payAttrAny.length){
        ndR=firstUsableAid(pid,function(cc,nn){
          for(var q=0;q<eff.payAttrAny.length;q++){if(hasAttr(cc,eff.payAttrAny[q],nn))return true;}
          return false;
        });
        if(ndR)viaR={uid:ndR.uid,name:card(ndR.cardId).name,via:'grupo'};
      }
      if(!viaR&&eff.illumCode){
        var mcR=illuCard(pid);
        if(mcR&&mcR.effect&&mcR.effect.code===eff.illumCode&&pl.illumTokens>=1)viaR={name:mcR.name,via:'illuminati'};
      }
      if(!viaR)throw new Error(c.name+': solo puede usarla un grupo '+(eff.payAttrAny||[]).join(' o ')+
          ', o tu Illuminati si es '+cap(eff.illumCode));
      if(viaR.via==='grupo')spendGroupToken(pid,ndR.uid);else pl.illumTokens--;
      openPeekWindow({kind:eff.kind,label:c.name+' sobre las Plot de '+S.players[rR1].name,byPid:pid,rivalPid:rR1});
      log(c.name+': '+pl.name+' mira '+hidR.length+' Plot oculta(s) de '+S.players[rR1].name+
          ' (accion de '+viaR.name+')');
      lastResult={ok:null,pending:true,peek:true,card:c.name,rival:S.players[rR1].name,
        hidden:hidR.length,canExposeAll:!!eff.canExposeAll,paidWith:viaR,
        reason:'ventana de espionaje abierta'};
      break;}
    case 'peek_discard':{
      /* L26 · 187 Agent in Place: "Play this card at any time. This card requires an
       * action by one group with a Power 4 or more. Pick one rival. You may look at
       * all his hidden Plot cards, and pick one for him to discard!"
       * El Poder que se mira es el IMPRESO (`cc.power`), no el actual: es lo que dice
       * "a group with a Power 4 or more" y es el mismo criterio que ya usa 303 Logic
       * Bomb. El grupo que paga lo elige el MOTOR, no el jugador, porque el impreso no
       * dice "of your choice" — igual que 303, 322 y 386. */
      var rDip=opts.rivalPid!=null?opts.rivalPid:firstRivalWithHidden(pid);
      if(rDip==null||rDip<0||rDip===pid)throw new Error(c.name+': elige un rival que tenga alguna Plot oculta');
      var hidDip=hiddenPlotsOf(rDip);
      if(!hidDip.length)throw new Error(c.name+': '+S.players[rDip].name+' no tiene ninguna Plot oculta');
      var ndDip=firstUsableAid(pid,function(cc){return cc.power>=eff.payMinPower;});
      if(!ndDip)throw new Error(c.name+': requiere la accion de un grupo con un Poder de '+eff.payMinPower+' o mas');
      spendGroupToken(pid,ndDip.uid);
      openPeekWindow({kind:eff.kind,
        label:c.name+' sobre las Plot de '+S.players[rDip].name,byPid:pid,rivalPid:rDip,discardable:true});
      log(c.name+': '+pl.name+' mira '+hidDip.length+' Plot oculta(s) de '+S.players[rDip].name+
          ' y podra descartar una (accion de '+card(ndDip.cardId).name+')');
      lastResult={ok:null,pending:true,peek:true,card:c.name,rival:S.players[rDip].name,
        hidden:hidDip.length,discardable:true,
        paidWith:{uid:ndDip.uid,name:card(ndDip.cardId).name,via:'grupo'},
        reason:'ventana de espionaje abierta'};
      break;}
    case 'peek_choice':{
      /* L26 · 266 George the Janitor: "It requires an action by one group. Pick a
       * rival. That rival must now pick one of his hidden Plot cards. Now you decide
       * (without looking) whether he must expose that card, or expose all his other
       * hidden Plots."
       * El coste impreso es "an action by one group": cualquiera de los tuyos. Es el
       * mismo criterio con el que 322 Mutual Betrayal paga su "one group", asi que se
       * reutiliza el calificador `payAnyGroup` en vez de inventar uno nuevo. */
      var rJ=opts.rivalPid!=null?opts.rivalPid:firstRivalWithHidden(pid);
      if(rJ==null||rJ<0||rJ===pid)throw new Error(c.name+': elige un rival que tenga alguna Plot oculta');
      var hidJ=hiddenPlotsOf(rJ);
      if(!hidJ.length)throw new Error(c.name+': '+S.players[rJ].name+' no tiene ninguna Plot oculta');
      var ndJ=firstUsableAid(pid,function(){return true;});
      if(!ndJ)throw new Error(c.name+': requiere la accion de uno de tus grupos');
      spendGroupToken(pid,ndJ.uid);
      openPeekWindow({kind:eff.kind,
        label:c.name+' sobre las Plot de '+S.players[rJ].name,byPid:pid,rivalPid:rJ,staged:true});
      log(c.name+': '+pl.name+' obliga a '+S.players[rJ].name+' a elegir una Plot oculta (accion de '+card(ndJ.cardId).name+')');
      lastResult={ok:null,pending:true,peek:true,card:c.name,rival:S.players[rJ].name,
        hidden:hidJ.length,staged:true,
        paidWith:{uid:ndJ.uid,name:card(ndJ.cardId).name,via:'grupo'},
        reason:'ventana de espionaje abierta: el rival elige primero'};
      break;}
    case 'deck_burn':{
      /* L26 · 395 The Internet Worm: "Play this card at any time. It requires an
       * action by your Illuminati, or by Computer group(s) with a total Power of 3 or
       * more." + "The top three undrawn cards in his Plot deck are discarded. No one
       * may look at them."
       *
       * DOS COSAS DEL IMPRESO QUE NO SON NEGOCIABLES:
       *  - "his Plot deck" + "the top three undrawn cards": el mazo de Plot es GLOBAL
       *    (P1-025), asi que hay una sola cima y no hay destino que elegir. Por eso no
       *    se abre ventana y por eso este kind NO esta en PEEK_KINDS.
       *  - "No one may look at them": por eso las cartas van DIRECTAS a `S.plotDiscard`
       *    SIN pasar por `discardPlot`, que imprimiria sus nombres y abriria una ventana
       *    de suceso que el impreso no pide. Es el criterio de la quema a ciegas que ya
       *    usa `payNegationCost`.
       *
       * COSTE DISYUNTIVO, en el orden que fija 386: primero los grupos por atributo,
       * despues el Illuminati. Pero aqui el grupo no es uno solo: es "Computer group(s)
       * with a TOTAL Power of 3 or more", asi que se RECOGE primero y se GASTA despues
       * (P1-033), igual que `force_align`: si el pago no se completa, no se ha gastado
       * nada. "your Illuminati" es el GENERICO, sin codigo, asi que se declara
       * `payIllum` y no `illumCode` (que es el patron de 386, donde el impreso SI
       * nombra un Illuminati concreto). */
      var burnB=eff.burnCount||3;
      /* Se comprueba la cima ANTES de cobrar nada: si el mazo no llega, el rechazo no
       * puede haber dejado fichas gastadas (P1-033). */
      if(S.plotDeck.length<burnB)
        throw new Error(c.name+': el mazo de Plot solo tiene '+S.plotDeck.length+' cartas y el impreso exige '+burnB);
      var paidB=null;
      if(pl.illumTokens>=1){pl.illumTokens--;paidB={via:'illuminati',groups:[]};}
      if(!paidB){
        var needB=eff.payMinPower,pickedB=[],attrsB=eff.payAttrAny||[];
        walk(pl.structure,function(nB){
          if(needB<=0)return;
          if(nB===pl.structure)return;
          if(noTokensFlag(nB))return;
          if(!nB.tokens||nB.tokens<1)return;
          var ncB=card(nB.cardId);
          if(!ncB)return;
          var okB=false;
          for(var aB=0;aB<attrsB.length;aB++)if(hasAttr(ncB,attrsB[aB],nB)){okB=true;break;}
          if(!okB)return;
          pickedB.push({uid:nB.uid,name:ncB.name,power:curPower(nB)});
          needB-=curPower(nB);
        });
        if(needB>0){
          if(!pickedB.length)
            throw new Error(c.name+': necesitas una accion de tu Illuminati, o grupos '+attrsB.join(' o ')+' con Poder total '+eff.payMinPower+', y no tienes ninguna de las dos');
          throw new Error(c.name+': necesitas '+eff.payMinPower+' de Poder de grupos '+attrsB.join(' o ')+'; los tuyos sin ficha solo aportan '+(eff.payMinPower-needB)+' (accion del Illuminati: sin fichas)');
        }
        pickedB.forEach(function(gB){spendGroupToken(pid,gB.uid);});
        paidB={via:'groups',groups:pickedB};
      }
      var ixsB=topOfDeck(S.plotDeck,burnB);
      for(var jB=0;jB<ixsB.length;jB++)S.plotDiscard.push(ixsB[jB]);
      log(c.name+': '+pl.name+' descarta '+burnB+' Plot de la cima del mazo sin que nadie las vea (pagado con '+
          (paidB.via==='illuminati'?'una accion del Illuminati':paidB.groups.map(function(gB){return gB.name;}).join(' + '))+')');
      lastResult={ok:true,plot:c.name,burned:burnB,paidWith:paidB,
        reason:'las '+burnB+' Plot de la cima se descartaron a ciegas'};
      break;}
    case 'peek_block':{
      /* 242 Double-Cross: "Play this card at any time a rival uses a Plot card to
       * look at YOUR hidden Plot cards". Quien lo juega es la VICTIMA, no un
       * tercero: el propio texto dice "your". Por eso se exige que `pid` sea el
       * rival espiado y no uno cualquiera.
       *
       * DECLARACIÓN 6: las otras dos mitades del texto ("Your opponent loses the
       * card which let him spy on you, and actions that powered it") ya son
       * ciertas sin hacer nada: la ficha se cobró al jugarse la carta espía
       * (P1-022) y la carta espía va sola a `S.plotDiscard` (P1-025). Aquí NO se
       * cierra la ventana: la cierra quien espía, y al hacerlo se encuentra con
       * `cancelledBy` y no ve nada. Es el mismo contrato de dos pasos de §33/§37/§38,
       * y es lo que hace que el texto "He does not get to look at (or steal) any
       * of your cards after all" sea cierto sin ninguna otra operacion. */
      if(!S.pendingPeek)throw new Error(c.name+': no hay ninguna espionaje anunciado que anular');
      var pBk=S.pendingPeek;
      if(pBk.cancelledBy)throw new Error(c.name+': esa espionaje ya fue anulada');
      if(pid!==pBk.data.rivalPid)
        throw new Error(c.name+': solo el dueno de las Plot espiadas puede anular la espionaje');
      pBk.cancelledBy={pid:pid,name:pl.name,cardName:c.name};
      log(c.name+' de '+pl.name+': '+S.players[pBk.byPid].name+' no podra ver ninguna de las Plot de '+pl.name);
      lastResult={ok:false,cancelled:true,card:c.name,blocked:S.players[pBk.byPid].name,
                  reason:'anulado por '+c.name};
      break;}
    case 'token_gift':{
      var gAlign=(typeof eff.giftAlign==='string')?eff.giftAlign.toLowerCase():null;
      var gAttr=(typeof eff.giftAttr==='string')?eff.giftAttr.toLowerCase():null;
      if(!gAlign&&!gAttr)
        throw new Error(c.name+': la carta no declara ningun filtro (ni giftAlign ni giftAttr)');
      var gifted=[];
      /* UNLIMITED (Card Changes 1995) para la familia "Reload": un solo grupo, o
         dos o mas cuyo Poder ACTUAL sume 5 o menos; nunca uno que ya tenga ficha
         ni uno al que se le impida recibirla; cuesta una accion del Illuminati.
         Full Moon (reloadAny) beneficia a cualquier numero de Fanaticos. */
      if(eff.unlimitedReload===true){
        var pool=[];
        walk(pl.structure,function(n){
          if(n===pl.structure)return;
          var gc=card(n.cardId); if(!gc)return;
          if(gAlign&&nodeAligns(n,gc).indexOf(gAlign)<0)return;
          if(gAttr&&!hasAttr(gc,gAttr,n))return;
          if(!eff.reloadAny&&(n.tokens|0)>0)return;
          if(n.devastated||n.paralyzed||n.zapped||n.actionStripped||noTokensFlag(n))return;
          pool.push(n);
        });
        if(pl.illumTokens<1)
          throw new Error(c.name+': requiere una accion de tu Illuminati');
        var chosen=[];
        if(pool.length&&eff.reloadAny) chosen=pool.slice();
        else if(pool.length){
          /* Eleccion determinista: primero el maximo numero de grupos cuyo Poder
             actual sume <=5 (si son al menos dos); si no, el grupo de mayor Poder. */
          var byPow=pool.slice().sort(function(a,b){ return curPower(a)-curPower(b); });
          var acc=0,sub=[];
          for(var gi=0;gi<byPow.length;gi++){
            var pv=curPower(byPow[gi]);
            if(acc+pv<=5){ acc+=pv; sub.push(byPow[gi]); }
          }
          if(sub.length>=2) chosen=sub;
          else{
            var best=pool[0];
            for(var bi=1;bi<pool.length;bi++) if(curPower(pool[bi])>curPower(best)) best=pool[bi];
            chosen=[best];
          }
        }
        /* Coste y mutacion: solo despues de validar todo (P1-022). */
        pl.illumTokens--;
        chosen.forEach(function(n){ n.tokens=1; gifted.push(card(n.cardId).name); });
        if(!gifted.length){
          log(c.name+': no tiene ningun grupo tuyo que pueda recibir la ficha, se gasta sin efecto');
        }else{
          log(c.name+': 1 ficha de accion para '+gifted.length+' grupo(s) tuyo(s) — '+gifted.join(', ')+' (accion de Illuminati)');
        }
        lastResult={ok:true,gift:true,card:c.name,align:gAlign,attr:gAttr,
                    granted:gifted.length,groups:gifted.slice()};
        break;
      }
      walk(pl.structure,function(n){
        if(n===pl.structure)return; /* la raiz es el Illuminati, no es "un grupo tuyo" */
        var gc=card(n.cardId);
        if(!gc)return;
        if(gAlign&&nodeAligns(n,gc).indexOf(gAlign)<0)return;
        if(gAttr&&!hasAttr(gc,gAttr,n))return;
        if(n.devastated||n.paralyzed||n.zapped||n.actionStripped)return;
        n.tokens=1;
        gifted.push(gc.name);
      });
      if(!gifted.length){
        log(c.name+': no tiene ningun grupo tuyo que coincida, se gasta sin efecto');
      }else{
        log(c.name+': 1 ficha de accion para '+gifted.length+' grupo(s) tuyo(s) — '+gifted.join(', '));
      }
      lastResult={ok:true,gift:true,card:c.name,align:gAlign,attr:gAttr,
                  granted:gifted.length,groups:gifted.slice()};
      break;}
    /* ===== P1-026 — PRIVILEGED ATTACK (346) =====
       * "Play this card when you make any attack. That attack is now privileged:
       *  nobody except you and the target player may aid either side. Your
       *  Illuminati or a Secret group must participate or spend an Action token."
       *
       * No necesita ventana propia: el suceso que reacciona es "tu ataque ya
       * esta declarado", y eso lo fija `S.attack`. Lo que SI hace falta es que
       * el privilegio se conceda aqui y no antes — ver el guard de
       * `E.addSupport`, que es donde por fin se lee `A.privilege`. */
    case 'privileged_attack':{
      if(!S.attack||S.attack.resolved)
        throw new Error(c.name+': solo se juega sobre un ataque tuyo que aun no se resuelve');
      var Ap=S.attack;
      if(Ap.pid!==pid)
        throw new Error(c.name+': el ataque que quieres privilegiar no es tuyo');
            if(Ap.privilegeLocked)
        throw new Error(c.name+': "the privilege may not be reinstated" (Deep Agent) - este ataque ya no puede volver a ser privilegiado');
      if(Ap.privilege)
        throw new Error(c.name+': ese ataque ya es privilegiado');
      if(Ap.aids.length||Ap.opposes.length)
        throw new Error(c.name+': hay que hacer el ataque privilegiado ANTES de que nadie participe');
      /* "Your Illuminati OR a Secret group": primero el Illuminati (es lo mas
         barato y el texto lo nombra primero), si no, un grupo Secret con ficha. */
      var usedPriv=(illuCard(pid)?illuCard(pid).name:'tu Illuminati');
      if(pl.illumTokens>=1){pl.illumTokens--;}
      else{
        var secA=firstUsableAid(pid,function(cc,nn){
          return !!eff.illumOrSecretAlign&&nodeAligns(nn,cc).indexOf(eff.illumOrSecretAlign)>=0;});
        if(!secA)
          throw new Error(c.name+': necesitas una accion de tu Illuminati o de un grupo Secret');
        spendGroupToken(pid,secA.uid);usedPriv=card(secA.cardId).name;
      }
      Ap.privilege=true;
      log(pl.name+' juega '+c.name+' (accion de '+usedPriv+'): el ataque de '+
          Ap.attackerUid+' queda PRIVILEGIADO, nadie mas puede participar');
      lastResult={ok:true,plot:c.name,privileged:true,
                  reason:'ataque privilegiado (accion de '+usedPriv+')'};
      break;}
    /* ===== P1-027 — THE SECOND BULLUS (398) =====
     * "Play immediately after you fail a roll to destroy. If any of your own
     *  groups still have Action tokens and were eligible to participate in the
     *  attack, you may spend their action(s) to add enough Power to make the
     *  attack succeed."
     *
     * No necesita ventana propia: extiende la ventana de RODADERO de P1-024. La
     * condicion "fail a roll to destroy" es exactamente "la ventana de rodadero
     * esta abierta y el rodadero ha fallado", asi que en vez de inventar un
     * cuarto mecanismo se comprueba el estado que ya existe. Y "add enough Power"
     * se resuelve SOLO con las fichas que el propio atacante ya habia puesto
     * en el ataque (`A.aids`), porque son las unicas que el texto autoriza:
     * "were eligible to participate". */
    case 'second_bullet':{
      if(!S.pendingRoll)
        throw new Error(c.name+': no hay ningun rodadero pendiente');
      var pB=S.pendingRoll;
      if(pB.cancelled)throw new Error(c.name+': ese ataque ya fue cancelado');
      if(pB.reroll)throw new Error(c.name+': el rodadero ya se va a repetir');
      var kB=(pB.klass==='destroy')?'destroy':(String(pB.klass||'').indexOf('destroy')>=0?'destroy':null);
      if(kB!=='destroy')
        throw new Error(c.name+': solo se juega tras fallar una destruccion, y esto es un '+(pB.klass||'ataque'));
      if(pB.pid!==pid)
        throw new Error(c.name+': solo puede jugarla quien atacó');
      if(pB.success)
        throw new Error(c.name+': solo se juega tras FALLAR el rodadero, y ese fue un exito');
      var Atk=pB.attack;
      if(!Atk)throw new Error(c.name+': este rodadero no pertenece a un ataque declarado');
      /* "If any of your own groups still have Action tokens and were ELIGIBLE to
         participate in the attack" -> no solo cuentan los que ya participaron en el
         ataque (Atk.aids): un grupo tiene UNA ficha por turno y declararlo ya la
         gasta (P1-022), asi que los unicos con ficha libre son los que PODRIAN
         haber ayudado y no lo hicieron. Aqui se recorren todos los grupos del
         atacante con ficha y se aplica el MISMO criterio de elegibilidad que
         E.addSupport: para destruir, >=1 ideologia opuesta al objetivo. */
      var tNodeB=Atk.targetUid?findNode(Atk.targetUid):null;
      var tCardB=tNodeB?card(tNodeB.cardId):(Atk.handTarget?C.cards[Atk.handTarget.idx]:null);
      var alB=tCardB?nodeAligns(tNodeB,tCardB):[];
      var extra=0,spent=[];
      walk(S.players[pid].structure,function(nn){
        if(nn===S.players[pid].structure)return;
        if(nn.tokens==null||nn.tokens<1)return;
        if(nn.paralyzed||nn.zapped||nn.devastated||nn.actionStripped)return;
        var cc=card(nn.cardId);
        if(!cc||!tCardB)return;
        var own=nodeAligns(nn,cc);
        var elig=(kB==='destroy')?false:true;
        for(var i=0;i<own.length;i++)
          for(var j=0;j<alB.length;j++)
            if(isOpposite(own[i],alB[j]))elig=true;
        if(!elig)return;
        while(nn.tokens>=1){nn.tokens--;extra+=curPower(nn);spent.push(cc.name);}
      });
      if(extra<=0)
        throw new Error(c.name+': ningun grupo tuyo con ficha puede participar en este ataque');
      var newTotal=pB.total+extra;
      log(c.name+': '+S.players[pid].name+' gasta la accion de '+spent.join(', ')+
          ' y suma +'+extra+' Poder ('+pB.total+' -> '+newTotal+')');
      if(newTotal<2)
        throw new Error(c.name+': con la(s) accion(es) que te quedan la fuerza sigue por debajo de 2 (quedaria en '+newTotal+')');
      pB.total=newTotal;
      pB.reroll={pid:pid,cardName:c.name,penalty:0};
      lastResult={ok:null,reroll:true,plot:c.name,target:pB.target,roll:pB.roll,
                  reason:'+'+extra+' Poder (accion de '+spent.join(', ')+'), rodadero repetido'};
      break;}
    /* ===== P1-027 — LAS DOS CARTAS DE LA VENTANA DE SUCESO =====
     * Ninguna de las dos necesitamecanismo propio: el suceso (un robo de Plot,
     * un descarte de Plot) ya abrio `S.pendingEvent`, y responder es solo tomar
     * la decision que la carta pide y dejar el resto para el cierre. Es el mismo
     * contrato de dos pasos que P1-016 y P1-024 — jugar la carta NO cierra. */
    case 'stealing_the_plans':{
      if(!S.pendingEvent)
        throw new Error(c.name+': no hay ningun suceso pendiente');
      var pE=S.pendingEvent;
      var okE=eventReactionAllowed(eff,pid,pE);
      if(!okE.ok)throw new Error(c.name+': '+okE.why);
      var mp=eff.minPower||3;
      var spA=firstUsableAid(pid,function(cc){return cc.power>=mp;});
      if(!spA)
        throw new Error(c.name+': necesita una accion de un grupo con Poder ≥ '+mp);
      spendGroupToken(pid,spA.uid);
      pE.data.taken=pE.data.cardIdx;
      pE.takenBy=pid;
      /* Al jugar la carta, su ventana ya no puede volver a abrirse para esta
         misma Plot: `responders` se recalcula para que la UI deje de ofrecerla. */
      pE.responders=[];
      log(c.name+': '+pl.name+' (accion de '+card(spA.cardId).name+') se queda con '+
          card(pE.data.cardIdx).name+', que '+pE.data.byName+' acaba de descartar');
      lastResult={ok:true,plot:c.name,pending:true,
                  reason:'roba '+card(pE.data.cardIdx).name+' del descarte al cerrar la ventana'};
      break;}
    case 'align_edit':{
      /* L9 — 357 Rewriting History. NO es un align_edit de nodo: el grupo ya esta
       * DESTRUIDO, asi que no tiene nodo — destroyedByMe guarda solo cardId (sin
       * snapshot de alineaciones), luego el overlay vive en S.alignRetro, a nivel
       * de CARTA, y lo consultan tanto nodeAligns (copia re-desplegada) como
       * retroAlignsOf (contador de metas). Ver applyAlignEdit.
       * 332 Orbital Mind Control Lasers NO pasa por aqui: es una accion de Gadget
       * usable "at any time except during a privileged attack" y va por
       * E.useGadgetAction / E.resolveAlignEdit. */
      if(eff.mode!=='destroyed_retro')
        throw new Error(c.name+': este align_edit no se juega con la carta (modo '+eff.mode+')');
      /* P1-065 - 357 dice "Play this card at any time": NO es una carta de la
       * ventana de SUCESO (a diferencia de 249 EMBEZZLEMENT, que si lo es y por
       * eso exige pendingEvent). Este case ABRIA su propia ventana y ademas la
       * exigia previa, con lo que 357 era INJUGABLE: la regresion L9 lo cazo con
       * el error "Rewriting History: no hay ningun suceso pendiente". Ahora se
       * comprueba que no haya YA una ventana abierta (no se pisa una decision
       * ajena) y se crea la propia mas abajo. */
      /* Candidatos: TODOS los grupos destruidos por cualquier jugador, deduplicados
       * por carta. El texto dice "any destroyed group", sin posesivo. */
      var destrR=[];
      for(var qR=0;qR<S.players.length;qR++)
        (S.players[qR].destroyedByMe||[]).forEach(function(cdR){
          if(destrR.indexOf(cdR)<0)destrR.push(cdR);});
      if(!destrR.length)
        throw new Error(c.name+': no hay ningun grupo destruido al que reescribir su historia');
      /* COSTE DISYUNTIVO — "It requires an action by your luminati, OR actions by
       * Media Groups with a total Power of at least 8." Es el mismo patron que
       * force_align (el comentario de 386 dice que es el patron de 278 Hex, §50):
       * primero el Illuminati y, si no hay fichas, acumular Poder de grupos con el
       * atributo hasta el minimo.
       * DIFERENCIA CON force_align, y es deliberada: aqui se REUNE primero y se
       * GASTA despues. force_align llama a spendGroupToken DENTRO del walk y
       * despues lanza si no llega — es decir, gasta fichas y luego falla. Aqui no:
       * si el pago no se completa, no se ha gastado nada. */
      var costR=eff.payMinPower||8,paidR=null;
      if(pl.illumTokens>=1){pl.illumTokens--;paidR={via:'illuminati',groups:[]};}
      if(!paidR){
        var needR=costR,pickedR=[];
        walk(pl.structure,function(nR){
          if(needR<=0)return;
          if(nR===pl.structure)return;
          if(noTokensFlag(nR))return;
          if(!nR.tokens||nR.tokens<1)return;
          var ncR=card(nR.cardId);
          if(!ncR)return;
          if(!hasAttr(ncR,eff.payAttr||'media',nR))return;
          pickedR.push({uid:nR.uid,name:ncR.name,power:curPower(nR)});
          needR-=curPower(nR);
        });
        if(needR>0){
          if(!pickedR.length)
            throw new Error(c.name+': necesitas una accion de tu Illuminati, o grupos Media con Poder total '+costR+', y no tienes ninguna de las dos');
          throw new Error(c.name+': necesitas '+costR+' de Poder de grupos Media; los tuyos sin ficha solo aportan '+(costR-needR)+' (accion del Illuminati: sin fichas)');
        }
        pickedR.forEach(function(gR){spendGroupToken(pid,gR.uid);});
        paidR={via:'groups',groups:pickedR};
      }
      if(S.pendingEvent)
        throw new Error(c.name+': ya hay un suceso pendiente de resolucion');
      /* P1-065 - la ventana la ABRIMOS aqui (ver comentario arriba). */
      var pR={owner:{byPid:pid,byName:pl.name},
              data:{cardIdx:handIdx,retroCandidates:destrR,retroCardId:null},
              responders:[]};
      S.pendingEvent=pR;
      pR.data.retroCandidates=destrR;
      pR.data.retroCardId=null;
      pR.responders=[];
      log(c.name+': '+pl.name+' va a reescribir la historia de uno de '+destrR.length+' grupo(s) destruido(s) · coste '+costR+' pagado con '+(paidR.via==='illuminati'?'una accion del Illuminati':paidR.groups.map(function(g){return g.name;}).join(' + ')));
      lastResult={ok:true,plot:c.name,pending:true,reason:'reescribe la historia de un grupo destruido',
        retroCandidates:destrR.length,cost:costR,paidWith:paidR};
      break;}
    case 'dup_enabler':{
      /* L11 - 220/227/287/309 NO son jugables por su cuenta: su texto dice "Used this
       * card WHEN YOU PLAY, from your hand, ... which duplicates a Group/Personality
       * that has already been destroyed/Assassinated". Sin el duplicado no hay nada
       * que liberar, asi que jugar la habilitadora sola dejaria la carta sin efecto
       * (el "no-op silencioso" que la familia de power_increase ya hace explicito con
       * su "la carta no tiene efecto"). Se rechaza con el motivo oficial para que el
       * jugador sepa que tiene que ir por E.playGroupFromHand, que juega LAS DOS
       * cartas en una sola llamada. */
      throw new Error(c.name+' no se juega sola: usala al mismo tiempo que el duplicado '+
        (eff.dupOf==='personality'?'de una Personality asesinada':'de un Group ya destruido')+
        ', que debes jugar desde tu mano');
      break;}
    case 'embezzlement':{
      if(!S.pendingEvent)
        throw new Error(c.name+': no hay ningun suceso pendiente');
      var pM=S.pendingEvent;
      var okM=eventReactionAllowed(eff,pid,pM);
      if(!okM.ok)throw new Error(c.name+': '+okM.why);
      /* "Requires Plot Discard" y "you must discard one other Plot card from
         your own hand": se elige el pago aqui y se entrega en el cierre, para
         que la UI pueda ofrecer WHICH card (no hay una unica respuesta). */
      /* Se valida el pago pedido contra las Plots PROPIAS, excluida la que se
         va a robar: "you must discard ONE OTHER Plot card from your own hand".
         Ojo al orden: la lista de candidatos se construye SIN el pago pedido,
         asi que comprobar si el pedido esta en ella siempre daria falso y se
         acabaria pagando la primera por orden de mano. */
      var plotsOwn=S.players[pid].hand.filter(function(ix){
        return C.cards[ix].type==='plot'&&ix!==pM.data.cardIdx;});
      var pay=(opts.payment!=null)?opts.payment:-1;
      if(plotsOwn.indexOf(pay)<0)pay=plotsOwn.length?plotsOwn[0]:-1;
      if(pay<0)
        throw new Error(c.name+': no tienes ninguna Plot propia que descartar como pago');
      pM.data.claimed=pM.data.cardIdx;
      pM.data.payment=pay;
      pM.claimedTo=pid;
      pM.responders=[];
      log(c.name+': '+pl.name+' reclama '+card(pM.data.cardIdx).name+
          ' (de '+pM.data.byName+') y paga con '+card(pay).name);
      lastResult={ok:true,plot:c.name,pending:true,
                  reason:'roba '+card(pM.data.cardIdx).name+', paga con '+card(pay).name};
      break;}
    case 'dup_payoff':{
      /* L30 — Payoff: "Play this card immediately when a rival plays a duplicate
       * card for any Group you control. You have bought the loyalty of the
       * dissident faction that your rival was courting. He must discard his
       * duplicate Group card." Reacciona a la ventana 'dup_played' que abre
       * E.playGroupFromHand (L11). "for any Group you control": el original
       * duplicado es una carta que el reactivo destruyo y guardo
       * (dupOriginalPlanL11 da ownerPid = quien la destruyo). Sin coste impreso.
       * El duplicado va al descarte de Grupos y el contador de destruidos del
       * reactivo se RESTAURA (inverso del paso 7 de L11). */
      if(!S.pendingEvent)throw new Error(c.name+': no hay ningun suceso pendiente');
      var pP=S.pendingEvent;
      if(pP.kind!=='dup_played')throw new Error(c.name+': solo reacciona a un duplicado recien jugado');
      if(pP.data.claimed)throw new Error(c.name+': ese duplicado ya fue anulado');
      var okP=eventReactionAllowed(eff,pid,pP);
      if(!okP.ok)throw new Error(c.name+': '+okP.why);
      var ndP=findNode(pP.data.nodeUid);
      if(ndP){
        var owP=findOwnerPid(ndP.uid);
        var parP=null;
        if(owP!=null){
          walk(S.players[owP].structure,function(nP){
            if(parP)return;
            for(var cP=0;cP<nP.children.length;cP++)
              if(nP.children[cP].uid===ndP.uid){parP={parent:nP,k:cP};break;}
          });
        }
        if(parP){
          var dupP=parP.parent.children.splice(parP.k,1)[0];
          S.groupDiscard.push(dupP.cardId);
        }
      }
      var oqP=S.players[pP.data.ownerPid];
      if(oqP&&oqP.destroyedByMe.indexOf(pP.data.dupIdx)<0)oqP.destroyedByMe.push(pP.data.dupIdx);
      pP.data.claimed=true;pP.claimedTo=pid;pP.responders=[];
      log(c.name+': '+pl.name+' compra al disidente: el duplicado '+(ndP?card(ndP.cardId).name:pP.data.dupName)+' de '+S.players[pP.byPid].name+' va al descarte');
      lastResult={ok:true,plot:c.name,pending:true,reason:'el duplicado rival fue descartado'};
      break;}
    case 'resource_forge':{
      /* L30 — Forgery: PLOT de takeover automatico. "...automatic takeover of a
       * Resource card from your hand, duplicating any Unique Resource already in
       * play. Your Resource is the real one. The owner of the other one must
       * discard it." No paga accion (takeover automatico); consume el takeover
       * libre del turno (mismo flag que E.autoTakeover). El duplicado es la
       * Resource card que el jugador ELIGE de su mano; todos los ejemplares en
       * juego de la carta duplicada van al descarte de Grupos. */
      var ruF=(opts&&opts.resUid)||null;
      var tgF=ruF?findResourceEntry(ruF):null;
      if(!tgF)throw new Error(c.name+': elige el Unique Resource en juego que vas a duplicar (el motor no lo elige por ti)');
      var tcF=card(tgF.entry.cardId);
      if(!(tcF&&(tcF.unique===true||/unique/i.test(String(tcF.text||'')))))
        throw new Error(c.name+': '+tcF.name+' no es un Unique Resource');
      var rhiF=(opts&&opts.resourceHandIdx);
      if(rhiF==null)throw new Error(c.name+': elige la Resource card de tu mano que entra en juego');
      if(pl.hand.indexOf(rhiF)<0)throw new Error(c.name+': esa Resource card no esta en tu mano');
      var rcF=card(rhiF);
      if(!rcF||rcF.type!=='resource')throw new Error(c.name+': "'+rcF.name+'" no es una Resource card');
      pl.flags.autoTakeover=true;
      removeFromHand(pl,rhiF);
      pl.resources.push({uid:'r'+(S.uidCounter++),cardId:rhiF,linkedTo:(opts&&opts.parentUid)||pl.illumId,tokens:0});
      var deadF=[];
      for(var qF=0;qF<S.players.length;qF++){
        var arrF=S.players[qF].resources;
        for(var rF=arrF.length-1;rF>=0;rF--){
          if(arrF[rF].cardId===tgF.entry.cardId){
            deadF.push({pid:qF,cardId:arrF[rF].cardId});
            arrF.splice(rF,1);
          }
        }
      }
      deadF.forEach(function(dF){S.groupDiscard.push(dF.cardId);});
      log(c.name+': '+pl.name+' coloca '+rcF.name+' duplicando a '+tcF.name+(deadF.length?(' — '+deadF.map(function(dF){return S.players[dF.pid].name;}).join(', ')+' descarta su ejemplar'):''));
      lastResult={ok:true,card:c.name,kind:'resource_forge',placed:rcF.name,
        duplicated:tcF.name,discarded:deadF.map(function(dF){return {pid:dF.pid,card:card(dF.cardId).name};})};
      break;}
    case 'bodyguard':
    case 'talisman':{
      /* P1-016 — CARTAS DE CANCELACION. Estas dos cartas solo existen gracias a la
         ventana de reaccion: "Play this card after any type of Assassination. It
         becomes an automatic failure." NO es una reaction a un assassination ya
         resuelto, es exactamente la ventana de la p. 15: el ataque esta anunciado,
         los dados aun no estan tirados, y la carta lo convierte en fallo
         automatico. Por eso se exige S.pendingAttack abierto y de clase
         assassination: jugar la carta sin un ataque anunciado no tendria a que
         cancelar, y el texto no lo permite.
         El objetivo NO se elige: es la carta que el ataque iba a matar, o sea
         "the card it protected". Tampoco se comprueba la propiedad: el texto dice
         "the card it protected", no "your Personality", y la regla de cancelacion
         no restringe a quien puede reaccionar. */
      if(!S.pendingAttack)
        throw new Error(c.name+': no hay ningun ataque anunciado que cancelar');
      var pend=S.pendingAttack;
      if(pend.ann.eff.kind!=='assassination')
        throw new Error(c.name+': solo se juega despues de un Assassination, y lo anunciado es un Disaster');
      if(pend.cancelled)
        throw new Error(c.name+': ese ataque ya fue cancelado');
      if(eff.kind==='talisman'){
        /* "No more than one Talisman of Ahrimanes can be in play at one time":
           el limite es GLOBAL, no por jugador, asi que se comprueba en el
           linkedPlots de todos. */
        for(var q=0;q<S.players.length;q++){
          var lps=S.players[q].linkedPlots||[];
          for(var z=0;z<lps.length;z++){
            if(card(lps[z].cardId).name===c.name)
              throw new Error(c.name+': "No more than one Talisman of Ahrimanes can be in play at one time"');
          }
        }
      }
      var ndR=findNode(pend.tUid);
      if(!ndR)throw new Error(c.name+': el grupo que se iba a proteger ya no esta en juego');
      /* Se escribe el bonus SOBRE EL NODO, no sobre un campo del ataque: el
         texto dice que la proteccion es permanente y sobrevive al ataque
         cancelado ("That Personality NOW HAS an extra +6..."). */
      if(typeof eff.destroyBonus==='number')ndR.destroyBonus=(ndR.destroyBonus||0)+eff.destroyBonus;
      if(typeof eff.assassinationBonus==='number')ndR.assassinationBonus=(ndR.assassinationBonus||0)+eff.assassinationBonus;
      pend.cancelled={pid:pid,cardIdx:handIdx,name:S.players[pid].name,cardName:c.name};
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:pend.tUid});
      log(c.name+' protege a '+card(ndR.cardId).name+': +'+(eff.destroyBonus||0)+
          ' contra cualquier destruccion'+(eff.assassinationBonus?' y +'+eff.assassinationBonus+' contra Assassinations':''));
      log(c.name+' CANCELA el '+pend.cardName+' de '+S.players[pend.pid].name+': fallo automatico');
      lastResult={ok:false,cancelled:true,reason:'cancelado por '+c.name,plot:c.name,
                  target:card(ndR.cardId).name,roll:null,margin:null,destroyed:false,
                  notes:['Cancelado por '+c.name]};
      break;}
    case 'resource_effect':{
      /* L12 - MANIPULACION DE RESOURCES. 236/348/400 son Plot cards y llegan aqui por
       * E.playPlot; 378/413 son Resource cards y llegan por E.playResource (su case esta
       * al lado de bulk_power/draw_hook).
       * LIMITE DECLARADO, escrito en el propio motor desde case resource_destroy: el mazo
       * NO tiene clasificacion de Resources, 34 de los 35 tienen subtype:null, el mismo
       * motivo por el que se solto el Gadget Resource de 270. No se inventa ninguna
       * categoria. Por eso las tres cartas que el impreso limita a Gadget (236),
       * Artifact o Gadget (400) o Agent (348) NO filtran por eso: la palabra impresa
       * viaja en printedRestrict como declaracion, y el objetivo es cualquier Resource de
       * un rival. Es el mismo criterio que aplico 278 Hex a su 'A Magic Resource'.
       * ORDEN DE VALIDACION: primero el OBJETIVO impreso y despues el COSTE impreso, para
       * que una carta rechazada no deje fichas gastadas ni estado a medias. */
      var rFx=eff.mode;
      /* --- 236 Deasil Engine --- */
      if(rFx==='reverse'){
        /* El parentesis del impreso: si se juega otro Deasil Engine inmediatamente, los
         * dos se cancelan. */
        if(eff.cancelsPair&&S.pendingResDestroy&&S.pendingResDestroy.mode==='reverse'){
          S.pendingResDestroy=null;
          log(c.name+' se cancela con otro '+c.name+' inmediato: no ocurre nada');
          lastResult={ok:true,cancelledPair:true,card:c.name,kind:'resource_effect'};
          break;}
        var revR=findResourceEntry(opts.resUid);
        if(!revR)throw new Error(c.name+': elige el Resource que va a correr hacia atras (el motor no lo elige por ti)');
        var arrR=S.players[revR.pid].resources;
        var deadR=arrR.splice(arrR.indexOf(revR.entry),1)[0];
        /* 'destroying itself. Its owner must discard it.' */
        S.groupDiscard.push(deadR.cardId);
        log(c.name+': el Resource '+card(deadR.cardId).name+' de '+S.players[revR.pid].name+
            ' corre hacia atras y se autodestruye; '+S.players[revR.pid].name+' lo descarta');
        lastResult={ok:true,negated:true,card:c.name,kind:'resource_effect',mode:'reverse',
          target:card(deadR.cardId).name,targetPid:revR.pid,owner:S.players[revR.pid].name,paidWith:null};
        break;}
      /* --- 348 Purge --- */
      if(rFx==='purge'){
        var tP=findNode(opts.targetUid);
        if(!tP)throw new Error(c.name+': elige el grupo que la va a usar (el motor no lo elige por ti)');
        var ownP=findOwnerPid(opts.targetUid);
        if(ownP==null)throw new Error(c.name+': ese grupo ya no esta en juego');
        /* 'as an action for the group that uses it': la ficha la gasta ESE grupo y no el
         * jugador que la juega (mismo criterio que P1-017). */
        if(noTokensFlag(tP))throw new Error(c.name+': '+card(tP.cardId).name+' no puede actuar ahora');
        if(typeof tP.tokens!=='number'||tP.tokens<1)
          throw new Error(c.name+': '+card(tP.cardId).name+' no tiene fichas de accion para usar '+c.name);
        var isIlluP=(tP.uid===S.players[ownP].illumId);
        if(isIlluP){
          /* 'Used by your Illuminati, it destroys all Agent cards currently in play which
           * duplicate your own Illuminati group.' LIMITE DEL MAZO: el deck lleva una sola
           * copia de cada Illuminati, asi que no puede existir una carta que lo duplique.
           * Se DECLARA, no se simula, y no queda como carta decorativa a medias. */
          log(c.name+': tu Illuminati purga, pero el mazo no tiene copias de tu Illuminati que purgar (limite del mazo, no de la carta)');
          lastResult={ok:true,card:c.name,kind:'resource_effect',mode:'purge',byIlluminati:true,
            target:card(tP.cardId).name,owner:S.players[ownP].name,paidWith:{uid:tP.uid,name:card(tP.cardId).name},
            notes:['Ningun Agent puede duplicar a tu Illuminati: el mazo tiene una sola copia']};
          break;}
        /* 'Used by another group, it reduces the groups Power and Global Power by 1, but
         * makes it permanently immune to duplicate Group cards played by rivals.' En este
         * motor Global Power es exactamente lo que aporta a las metas y globalNeutral es
         * su interruptor (L162-L172, P1-067), asi que globalNeutral=true ES el -1 Global
         * Power. El -1 Power no dice permanently en el impreso: se pliega en powerTax, que
         * el nodo resta mientras la carta siga enlazada. dupImmune SI es permanente. */
        tP.tokens--;
        tP.powerTax=(tP.powerTax||0)+1;
        tP.globalNeutral=true;
        tP.dupImmune=true;
        pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:tP.uid});
        log(c.name+' usada por '+card(tP.cardId).name+': -1 Poder, deja de aportar a las '+
            'metas (-1 Global Power) y queda inmune de forma permanente a Group duplicadas de rivales');
        lastResult={ok:true,card:c.name,kind:'resource_effect',mode:'purge',byIlluminati:false,
          target:card(tP.cardId).name,owner:S.players[ownP].name,paidWith:{uid:tP.uid,name:card(tP.cardId).name},
          globalNeutral:true,dupImmune:true,linked:true};
        break;}
      /* --- 400 The Weak Link --- */
      if(rFx==='weak_link'){
        if(eff.notDuringPrivileged&&S.attack&&S.attack.privilege)
          throw new Error(c.name+': no se puede jugar durante un ataque privilegiado');
        var wlR=findResourceEntry(opts.resUid);
        if(!wlR)throw new Error(c.name+': elige el Resource de un rival que vas a destruir (el motor no lo elige por ti)');
        if(wlR.pid===pid)
          throw new Error(c.name+': solo destruye Resources de un rival (el impreso dice owned by a rival)');
        /* COSTE DISYUNTIVO, reunir antes de gastar (patron de 357 Rewriting History,
         * seccion 50): primero tu Illuminati y, si no hay ficha, Poder COMBINADO de grupos
         * con uno de los atributos impresos hasta el minimo. Si el pago no se completa, no
         * se ha gastado nada. El objetivo ya esta validado. */
        var costW=eff.payMinPower,paidW=null,attrsW=(eff.payAttrAny||[]);
        if(eff.payIllum&&pl.illumTokens>=1){pl.illumTokens--;paidW={via:'illuminati',groups:[]};}
        if(!paidW){
          var needW=(typeof costW==='number'?costW:0),pickedW=[];
          walk(pl.structure,function(nW){
            if(needW<=0)return;
            if(nW.cardId==null||noTokensFlag(nW))return;
            if(typeof nW.tokens!=='number'||nW.tokens<1)return;
            for(var aW=0;aW<attrsW.length;aW++)if(hasAttr(card(nW.cardId),attrsW[aW],nW)){needW-=(curPower(nW)||0);pickedW.push(nW.uid);return;}
          });
          if(needW>0)throw new Error(c.name+' necesita la accion de tu Illuminati o de grupos '+
            (attrsW.length?attrsW.join(', '):'con atributo')+' con un Poder combinado de al menos '+
            (typeof costW==='number'?costW:0)+' (te faltan '+needW+' de Poder)');
          for(var gW=0;gW<pickedW.length;gW++)spendGroupToken(pid,pickedW[gW]);
          paidW={via:'groups',groups:pickedW.slice()};
        }
        var arrW=S.players[wlR.pid].resources;
        var deadW=arrW.splice(arrW.indexOf(wlR.entry),1)[0];
        S.groupDiscard.push(deadW.cardId);
        log(c.name+': el Resource '+card(deadW.cardId).name+' de '+S.players[wlR.pid].name+' se destruye (accion pagada con '+
            (paidW.via==='illuminati'?'tu Illuminati':paidW.groups.length+' grupo(s) con Poder combinado')+')');
        lastResult={ok:true,negated:true,card:c.name,kind:'resource_effect',mode:'weak_link',
          target:card(deadW.cardId).name,targetPid:wlR.pid,owner:S.players[wlR.pid].name,
          paidWith:paidW.via==='illuminati'?{via:'illuminati'}:{via:'groups',groups:paidW.groups.length}};
        break;}
      throw new Error(c.name+': modo de resource_effect desconocido ('+String(rFx)+')');
    }
    case 'disaster_defence':{
      /* L13 - DEFENSA CONTRA DISASTERS. 243/410/188/244 son Plot cards y llegan aqui por
       * E.playPlot; 245 Earthquake Projector es la unica de las 5 que es Resource card y
       * llega por E.playResource (su case esta al lado de bulk_power/draw_hook).
       * REGLA DE DISENO DEL LOTE: el bonus se escribe SOBRE EL NODO del Place
       * (nd.destroyBonus / nd.defenseTripled / nd.magicMayOppose), nunca sobre un campo
       * del ataque. Motivo, el mismo que P1-016 ya explico para 208 Bodyguard y 382
       * Talisman: la proteccion es permanente y sobrevive al ataque que la puso a prueba.
       * Y destroyBonus lo lee destroyDefenseBonus() en el calculo de defPower, o sea
       * que suma SOLO a la defensa y NO toca curPower(): por eso el lote cumple la
       * regla oficial de plan.md de que no afecta al Poder del Place. */
      var dd=eff;
      var ndD=findNode(targetUid);
      /* 243 y 244 imprimen "Gives one Place" / "protect a Place", sin decir "your".
       * No se inventa la restriccion de propiedad: el objetivo es CUALQUIER Place en
       * juego, propio o rival, y lo elige el jugador (DoD 6), nunca el motor. */
      if(!ndD)throw new Error(c.name+': elige un Place objetivo');
      var tcD=card(ndD.cardId);
      if(tcD.subtype!=='place')
        throw new Error(c.name+': solo se juega sobre un Place (Lugares), y '+tcD.name+' es '+String(tcD.subtype||'grupo'));
      var ownD=findOwnerPid(targetUid);
      var modeD=dd.mode;
      if(modeD==='static_defence'){
        /* 243 Early Warning +10 y 410 Volunteer Aid +6: "Gives one Place a +N to
         * defend against any Disaster". SUMA, no pisa: dos 243 seguidas dan +20, que es
         * lo que dicen las reglas cuando varios efectos se acumulan. "Playing this card
         * is a free action" significa que no cuesta la accion de un grupo, NO que se
         * pueda jugar fuera de turno: por eso estas cartas NO estan en la lista instant
         * de E.playPlot y siguen exigiendo requireOwnMain. */
        if(typeof dd.defenseBonus!=='number')
          throw new Error(c.name+': el bonus de defensa de esta carta no esta declarado (defenseBonus)');
        ndD.destroyBonus=(ndD.destroyBonus||0)+dd.defenseBonus;
        if(dd.reliefPending){
          /* 410: el Relief es AUTOMATICO y llega al principio del turno del dueno del
           * Place. Se ancla con untilTurn=S.turn+1 y lo consume expireTurnFlags(), que
           * E.beginTurn llama PRIMERO (L1164) con S.turn ya incrementado: precedente
           * exacto de n.defTriple.untilTurn (L1104). Se guarda byPid para filtrar por
           * dueno, porque el walk de expireTurnFlags recorre los grupos de TODOS. */
          if(!(ndD.reliefLock&&S.turn<=ndD.reliefLock.untilTurn))ndD.reliefPending={untilTurn:S.turn+1,byPid:ownD,byCard:handIdx};else log('Corruption: no puede concederse Relief a esta area todavia');
        }
        log(c.name+' protege a '+tcD.name+' con +'+dd.defenseBonus+' contra cualquier Disaster'+(dd.reliefPending?' y con Relief automatico al empezar el proximo turno de '+S.players[ownD].name:''));
        lastResult={ok:true,negated:true,card:c.name,kind:'disaster_defence',mode:modeD,
          target:tcD.name,defense:dd.defenseBonus,relief:!!dd.reliefPending,
          notes:[c.name+' da +'+dd.defenseBonus+' de defensa a '+tcD.name+(dd.reliefPending?' y Relief automatico':'')]};
        break;
      }
      if(modeD==='triple_defence'){
        /* 188 Air Magic: "Playing this card is an action for a Magic group. Alternatively,
         * you may sacrifice the top Plot card from your deck, to power this card. Discard
         * it without looking at it." El texto pone "Requires Magic Action or Discard", o
         * sea que la accion del grupo Magic y el sacrificio son ALTERNATIVAS, no
         * acumulativas. El sacrificio es shift() sobre el mazo de Plots, que es
         * literalmente "la carta superior, sin mirarla", y va al descarte de Plots. */
        var aaD=null;
        if(dd.requireActionFromAttr){
          aaD=opts.aidUid?findNode(opts.aidUid):null;
          if(opts.aidUid&&(!aaD||findOwnerPid(opts.aidUid)!==pid))
            throw new Error('El grupo que aporta la accion debe ser tuyo');
          if(!aaD)aaD=firstUsableAid(pid,function(cq,nq){return hasAttr(cq,dd.requireActionFromAttr,nq);});
        }
        if(aaD){
          spendGroupToken(pid,aaD.uid);
          log(c.name+' se paga con la accion de '+card(aaD.cardId).name);
        }else if(dd.orSacrificeTopPlot){
          if(!pl.plotDeck||!pl.plotDeck.length)
            throw new Error(c.name+': no tienes cartas en tu mazo de Plots que sacrificar');
          var sacD=pl.plotDeck.shift();
          S.plotDiscard.push(sacD);
          log(c.name+' se paga sacrificando '+card(sacD).name+' (la carta superior de tu mazo de Plots, descartada sin mirarla)');
        }else{
          throw new Error(c.name+' necesita la accion de un grupo tuyo '+String(dd.requireActionFromAttr)+' o sacrificar la carta superior de tu mazo de Plots');
        }
        /* El flag va en el nodo del Place y guarda la lista de excepciones tal cual la
         * imprime la carta. announcePlotInstantAttack la lee al calcular defPower. */
        ndD.defenseTripled={byCard:handIdx,except:Array.isArray(dd.exceptDisasters)?dd.exceptDisasters.slice():[]};
        pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:ndD.uid});
        log(c.name+' protege a '+tcD.name+': su Poder de defensa se triplica para esta defensa (excepto los Disaster de la lista impresa)');
        lastResult={ok:true,negated:true,card:c.name,kind:'disaster_defence',mode:modeD,
          target:tcD.name,tripled:3,except:ndD.defenseTripled.except.slice(),
          notes:[c.name+' triplica la defensa de '+tcD.name+' salvo '+(ndD.defenseTripled.except.join(', ')||'ningun Disaster')]};
        break;
      }
      if(modeD==='aid_restriction'){
        /* 244 Earth Magic: "Using this card any Magic group in play use their Action
         * tokens to oppose the attack." NO hay linea de coste en el impreso: no se
         * inventa ninguna accion que cobrar, asi que jugar la carta es la unica accion y
         * el efecto es la restriccion. El flag lo lee announcePlotInstantAttack para
         * cambiar el filtro de firstUsableAid(victim, null), que HOY acepta CUALQUIER
         * grupo del defensor (P1-016: solo giantkudzu declara victimMayBeAided). */
        if(!dd.aidAttr)
          throw new Error(c.name+': el atributo que restringe a los grupos no esta declarado (aidAttr)');
        ndD.magicMayOppose={attr:dd.aidAttr,byCard:handIdx};
        pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:ndD.uid});
        log(c.name+' protege a '+tcD.name+': solo los grupos '+dd.aidAttr+' en juego pueden oponerse al Disaster con su ficha de accion'+(dd.printedCostAbsent?' (el impreso no declara coste para esta carta)':''));
        lastResult={ok:true,negated:true,card:c.name,kind:'disaster_defence',mode:modeD,
          target:tcD.name,aidAttr:dd.aidAttr,printedCostAbsent:!!dd.printedCostAbsent,
          notes:['Solo los grupos '+dd.aidAttr+' pueden oponerse al Disaster de '+tcD.name].concat(dd.printedCostAbsent?['El impreso de esta carta no declara coste: no se inventa ninguno']:[])};
        break;
      }
      throw new Error(c.name+': modo de disaster_defence desconocido ('+String(modeD)+')');
    }
    case 'turn_control':{
      /* L14 — 364 Seize the Time! (unica carta de este lote).
       * IMPRESO: "Play this card at the beginning of any other player's turn. It
       * becomes your turn instead. After your turn is over, the turn passes back to
       * the player whose turn you interrupted (unless someone won). During your special
       * turn, all your groups get Action tokens, but you may not draw Plot or Group
       * cards for any reason. No player may use this card more than once in a game!"
       *
       * PRECEDENTE EXACTO: `case 'turn_start_block'` (405 Unlucky 13, L8c) comparte
       * las tres primeras lineas: el TIMING es la ventana `S.pendingTurnStart`, que
       * abre `E.endTurn` entre turnos, y el objetivo es el jugador cuyo turno iba a
       * empezar. La diferencia es que 405 CONSUME la ventana para BLOQUEAR el robo y
       * arranca el turno del rival; 364 la consume para ROBARSE el turno.
       *
       * POR QUE ES `instant` (P1-101, corregido al medir). En esta lista `instant` NO
       * significa "se puede jugar a cualquier hora": significa "esta carta NO requiere
       * turno propio". Al abrirse la ventana pendingTurnStart, E.endTurn YA ha movido
       * currentPid al rival que va a empezar, asi que requireOwnMain(actor) lanzaria
       * "No es tu turno" y la carta seria INJUGABLE. El timing real lo valida ESTE
       * case (ventana abierta + forPid distinto del actor), igual que en 405, que esta
       * en la misma lista. L14.c razono al reves y por eso el bug solo aparecio al medir.
       *
       * EL COSTE ES GRATIS: el impreso no pide ninguna accion ("No player may use this
       * card more than once in a game" es la unica restriccion). Por eso esta carta NO
       * declara `requireActionFromAttr` y no toca el gate P1-055.
       *
       * REGLA DEL CASO (la de 405): se valida TODO antes de tocar nada. */
      var plTC=S.players[pid];
      var WTC=S.pendingTurnStart;
      if(!WTC)
        throw new Error(c.name+': solo es jugable al comienzo del turno de un rival (no hay ventana de reaccion abierta)');
      if(WTC.forPid===pid)
        throw new Error(c.name+': no puedes robarte tu propio turno');
      if(eff.oncePerGamePerPlayer&&plTC.flags&&plTC.flags.seizeTimeUsed)
        throw new Error(c.name+': "No player may use this card more than once in a game" — '+plTC.name+' ya la ha usado');
      if(eff.returnTurnAfter&&S.returnTurnTo!=null)
        throw new Error(c.name+': ya hay un turno especial pendiente de devolver');
      if(eff.allGroupsGetTokens&&!subtreeList(plTC.structure).length)
        throw new Error(c.name+': no tienes grupos en tu Power Structure a los que dar ficha de accion');
      /* Unlimited: "This card may not be used until each player has finished his first
         turn" y "You must spend your Illuminati action to use this card". */
      if(eff.allFirstTurns){
        for(var afTC=0;afTC<S.players.length;afTC++){
          if((S.players[afTC].turnsCompleted|0)<1)
            throw new Error(c.name+': "may not be used until each player has finished his first turn" — falta el primer turno de '+S.players[afTC].name);
        }
      }
      if(eff.illumAction&&plTC.illumTokens<1)
        throw new Error(c.name+': "You must spend your Illuminati action" — no te quedan acciones de tu Illuminati');
      /* --- EFECTO, en este orden y por estos motivos --- */
      var backTC=WTC.forPid;
      /* 1) Guardar a quien hay que devolverle el turno ANTES de limpiar la ventana:
       * `E.beginTurn` y el tail de `playPlot` (que descarta la carta jugada) corren
       * despues, y la ventana es el unico sitio donde vive el jugador interrumpido. */
      if(eff.returnTurnAfter)S.returnTurnTo=backTC;
      if(eff.illumAction){ plTC.illumTokens--; plTC.flags.noIllumGainNext=true; }
      S.pendingTurnStart=null;
      /* 2) Robarse el turno. `beginTurn` resetea los flags por turno y reparte ficha
       * de accion a los grupos que no tengan: es exactamente el arranque normal. */
      S.phase='begin';
      E.beginTurn(pid);
      /* 3) "all your groups get Action tokens": el impreso dice TODOS, no "los que no
       * tengan ficha", asi que se ponen a 1 DESPUES de beginTurn (que solo repone a
       * los que faltan). El flag noDrawTurn va DESPUES tambien: beginTurn lo resetea,
       * asi que ponerlo antes seria codigo muerto. */
      if(eff.allGroupsGetTokens){
        walk(plTC.structure,function(ndTC){
          if(ndTC.cardId==null)return;
          ndTC.tokens=1;
        });
      }
      if(eff.noDrawForAnyReason)plTC.flags.noDrawTurn=true;
      if(eff.oncePerGamePerPlayer)plTC.flags.seizeTimeUsed=true;
      log(c.name+': el turno pasa a '+plTC.name+' (le habia interrumpido el de '+S.players[backTC].name+')');
      lastResult={ok:true,negated:true,card:c.name,kind:'turn_control',mode:eff.mode,
        specialTurn:true,returnTo:backTC,allTokens:!!eff.allGroupsGetTokens,
        noDraw:!!eff.noDrawForAnyReason,notes:['El turno de '+S.players[backTC].name+' vuelve cuando este termine']};
      break;
    }
    /* L19 (2026-10) — 354 Reorganization.
       IMPRESO VERBATIM: "Reorganization You may completely reorganize your entire
       Power Structure. You may play this card at any time during your own turn. It
       requires an action from your Illuminati. Requires Illuminati Action"

       TIMING: "at any time DURING YOUR OWN turn", no "at any time". Por eso 354 NO
       esta en la lista `instant` de la cabecera de E.playPlot: requireOwnMain ya
       garantiza turno propio y main phase, y no hace falta veto de S.attack. Es el
       criterio que P1-017 aplico a 239 Dictatorship ("Play this card during your
       turn"), otra carta con el mismo tipo de timing.

       COSTE: "an action from your Illuminati" -> 1 de pl.illumTokens.

       EFECTO: "completely reorganize your entire Power Structure". NO es automatico:
       el jugador elige, grupo por grupo, su nuevo maeastre. Por eso el case exige
       opts.moves y la UI ofrece el selector (DoD#6). La validacion y el desmontaje
       son los de applyStructureMoves(), los mismos que usa E.organize (Bermuda
       Triangle), extraidos en este lote para que no haya dos copias que diverjan.

       ORDEN DE VALIDACION (todo ANTES de mutar nada):
       (1) turnos y acciones; (2) que la lista de movimientos exista y no sea vacia.
       applyStructureMoves valida TODOS los movimientos antes de aplicar el primero,
       asi que un lista con un movimiento invalido no deja la estructura a medio
       desmontar. */
    case 'structure_reorg':{
      requireOwnMain(pid);
      if(eff.payIllum&&pl.illumTokens<1)
        throw new Error(c.name+' requiere una accion de tu Illuminati: "'+c.name+
                        '" dice "It requires an action from your Illuminati"');
      if(eff.movesRequired&&(!opts.moves||!opts.moves.length))
        throw new Error(c.name+': elige al menos un grupo al que cambiar de maeastre ('+
                        '"You may completely reorganize your entire Power Structure" no reorganiza nada si no mueves nada)');
      applyStructureMoves(pid,opts.moves,c.name);
      if(eff.payIllum)pl.illumTokens--;
      log(S.players[pid].name+' juega '+c.name+' ('+opts.moves.length+' movimiento/s de estructura)');
      lastResult={ok:true,negated:false,card:c.name,kind:'structure_reorg',
        moves:opts.moves.length,freeMoving:!!eff.freeMoving,
        notes:['Power Structure reorganizada: mismo control, mismo Poder total']};
      break;
    }
    /* L20 (2026-10) - 408 Upheaval!
       IMPRESO VERBATIM: "Upheaval! Worldwide riots continue for a third week, with no
       sign of abatement Each player must choose one group from their Power Structure
       and discard it. These do not count as destroyed for anyones victory conditions.
       This card may be played at any time. It requires an action by your Illuminati.
       Requires Illuminati Action"

       TIMING: "This card may be played at any time" es un "at any time" DE VERDAD (a
       diferencia de 354, que decia "at any time DURING YOUR OWN turn"), asi que 408
       entra en la lista `instant` de la cabecera de E.playPlot y NO llama a
       requireOwnMain: se puede jugar en el turno del rival. El veto de `S.attack` no
       hace falta porque el impreso no lo prohibe.

       COSTE: "an action by your Illuminati" -> 1 de pl.illumTokens.

       EFECTO: "EACH player must CHOOSE one group from their Power Structure and
       discard it". Dos consecuencias que se implementan de forma explicita:
         (1) LA ELECCION ES DEL JUGADOR, y es de CADA jugador. Por eso el case exige
             `opts.choices`, un uid por jugador en orden de pid, y valida que cada uid
             sea un grupo de ESE jugador. Un `null` es legal solo para quien no tenga
             grupos. Nunca se elige solo (DoD#6).
         (2) "These do not count as destroyed for ANYONE'S victory conditions": cada
             retiro pasa por destroyGroup con `noCountAsDestroyed:true`, asi que no
             escribe en destroyedByMe, ni en destroyedIlluminati, ni dispara el robo de
             Plot de Servants of Cthulhu (P1-120).

       ATOMICIDAD: se valida la lista COMPLETA de los dos jugadores antes de retirar
       nada, igual que hace applyStructureMoves (P1-115). Si un solo grupo no es legal,
       no se retira ninguno y no se gasta la accion.

       NO se llama a checkElimination ni a checkVictory al terminar: el impreso dice que
       no cuentan como destruidos, asi que perder el ultimo grupo por 408 no es una
       eliminacion. */
    /* L20 (P1-122) - los GRUPOS de un jugador, sin su nodo raiz.
     * `subtreeList(pl.structure)` incluye el propio nodo raiz, y en este motor el
     * raiz ES el Illuminati (node.cardId = id del Illuminati, no null). Para 408 eso
     * importa: "one group from their Power Structure" no puede ser el Illuminati,
     * porque el Illuminati no se descarta, es la faccion. Por eso esta funcion
     * recorre `structure.children` y no `structure`. Es la MISMA distincion que ya
     * hacen `walk` + `nd.cardId!=null` en L15 para contar grupos por alineacion, y la
     * que hace `placeUnder` al exigir un maeastre real. */
    function playerGroupsExIllum(pl20){
      var out20=[];
      (function rec20(n20){(n20.children||[]).forEach(function(ch20){if(ch20.cardId!=null)out20.push(ch20);rec20(ch20);});})(pl20.structure);
      return out20;
    }
    case 'global_discard':{
      if(eff.payIllum&&pl.illumTokens<1)
        throw new Error(c.name+' requiere una accion de tu Illuminati: "'+c.name+
                        '" dice "It requires an action by your Illuminati"');
      /* 408 Unlimited: "This card may be played at any time, but only after all
         players have completed their first turns." */
      if(eff.allFirstTurns){
        for(var af20=0;af20<S.players.length;af20++){
          if((S.players[af20].turnsCompleted|0)<1)
            throw new Error(c.name+': "only after all players have completed their first turns" — falta el primer turno de '+S.players[af20].name);
        }
      }
      var ch20=opts.choices;
      if(!Array.isArray(ch20)||ch20.length!==S.players.length)
        throw new Error(c.name+': "Each player must choose one group" - hay que elegir un grupo para CADA jugador ('+S.players.length+' elecciones)');
      /* VALIDACION COMPLETA de los dos jugadores antes de retirar nada. */
      for(var q20=0;q20<S.players.length;q20++){
        var uid20=ch20[q20];
        var own20=playerGroupsExIllum(S.players[q20]);
        if(uid20==null){
          if(own20.length)
            throw new Error(c.name+': '+S.players[q20].name+' tiene '+own20.length+
                            ' grupo(s) y su eleccion va vacia - "Each player must choose one group"');
          continue;
        }
        /* La eleccion tiene que estar en la lista de GRUPOS del jugador, no solo ser suya:
         * findOwnerPid() daria por bueno el nodo RAIZ, que es el Illuminati (tiene
         * cardId), y descartar el Illuminati no es una jugada del juego. */
        var ownList20=own20.map(function(x){return x.uid;});
        if(ownList20.indexOf(uid20)<0)
          throw new Error(c.name+': el grupo elegido para '+S.players[q20].name+' no es suyo (o es su Illuminati, que no se descarta)');
        var nd20=findNode(uid20);
        if(!nd20||nd20.cardId==null)
          throw new Error(c.name+': el grupo elegido para '+S.players[q20].name+' no existe o no es un grupo');
        if(subtreeList(nd20).length!==1)
          throw new Error(c.name+': el grupo elegido para '+S.players[q20].name+' tiene títeres; el impreso dice "one group from their Power Structure", no "uno y sus títeres"');
      }
      /* RETIRO. byPid = -1 porque aqui NADIE es el que destruye: la contabilidad de
         destruccion esta desactivada por `noCountAsDestroyed`, y asi el log no
         atribuye la accion a ningun jugador. */
      var out20=[];
      for(var r20=0;r20<S.players.length;r20++){
        if(ch20[r20]==null)continue;
        var ndR20=findNode(ch20[r20]);
        var nm20=card(ndR20.cardId).name;
        destroyGroup(-1,ch20[r20],{noCountAsDestroyed:true});
        out20.push(S.players[r20].name+' descarta '+nm20+' (no cuenta como destruido)');
        log('408 Upheaval!: '+S.players[r20].name+' descarta '+nm20+' - estos grupos no cuentan como destruidos para ninguna condicion de victoria');
      }
      if(eff.payIllum)pl.illumTokens--;
      lastResult={ok:true,negated:false,card:c.name,kind:'global_discard',
        discarded:out20.length,noDestroyCount:true,notes:['Ninguno de los grupos descartados cuenta como destruido']};
      break;
    }
    case 'control_arrows':{
      /* L18 - 298 Lets Get Organized / 299 Let's Get REALLY Organized.
       * IMPRESO 298: "Play this card during your turn, on any Group card that has
       * fewer than three outgoing control arrows. This is an action for that group
       * or its master. You must control the target. The target group gains an extra
       * control arrow, ... Place this card underneath it, with an arrow showing, to
       * provide the new arrow. Duplicates of this card may not be used on the same
       * group."
       * IMPRESO 299: "Play this card during your turn, on any Group card that has one
       * or two outgoing control arrows. ... The target group now has three outgoing
       * control arrows. Place this card underneath it to provide the new arrows, or
       * link this card to it to indicate that there are now three arrows."
       *
       * PRECEDENTE EXACTO: L11 (E.playGroupFromHand) coloca una carta de la mano
       * DEBAJO de un grupo propio con placeUnder(), que es literalmente lo que
       * imprimen estas dos cartas; y P1-023 (maxChildren/isOpenArrow) es el
       * contador de flechas. La unica novedad es el registro S.l18extra de flechas
       * extra, cuya escritura es lo unico no trivial:
       *   - 298 sube la capacidad ANTES de colocar. Si se colocara antes, un grupo
       *     con 0 flechas libres pasaria el filtro "fewer than three" y despues
       *     placeUnder lanzaria "Sin flecha de control libre", o sea la carta seria
       *     INJUGABLE justo en el caso que el impreso describe.
       *   - 299 coloca PRIMERO y luego fija la capacidad al valor que deja 3 libres:
       *     extra = hijos tras la colocacion, y LIBRE = (3 + n) - n = 3 exacto. Con
       *     1 o 2 libres antes de jugar, tras colocar hay 2 o 3 hijos.
       * REGLA DEL CASO: se valida TODO antes de mutar (P1-011/L11). */
      var eff18=eff||{};
      requireOwnMain(pid);
      var uid18=targetUid!=null?targetUid:(opts&&opts.targetUid);
      var t18=uid18?findNode(uid18):null;
      if(!t18)throw new Error(c.name+': elige un Group card de tu Power Structure como objetivo ("on any Group card")');
      if(t18.cardId==null)throw new Error(c.name+': el objetivo no es un Group card ("on any Group card")');
      if(card(t18.cardId).type!=='group')throw new Error(c.name+': '+card(t18.cardId).name+' no es un Group card ("on any Group card")');
      if(findOwnerPid(t18.uid)!==pid)throw new Error(c.name+': "You must control the target" - no controlas '+card(t18.cardId).name);
      /* Duplicados: solo 298 lo imprime. Se aplica a las dos porque 299 es
       * idempotente y sin veto una carta idempotente es un agujero. */
      if(eff18.noDuplicates){
        for(var q18=0;q18<t18.children.length;q18++){
          var ch18=C.cards[t18.children[q18].cardId];
          if(ch18&&ch18.effect&&ch18.effect.kind==='control_arrows')
            throw new Error(c.name+': "Duplicates of this card may not be used on the same group" - '+card(t18.cardId).name+' ya tiene una carta de flechas debajo');
        }
      }
      var ar18=outArrowsOf(t18);
      if(eff18.mode==='gain_one'&&ar18.free>=3)
        throw new Error(c.name+': "any Group card that has fewer than three outgoing control arrows" - '+card(t18.cardId).name+' ya tiene 3 libres');
      if(eff18.mode==='reach_three'&&ar18.free!==1&&ar18.free!==2)
        throw new Error(c.name+': "any Group card that has one or two outgoing control arrows" - '+card(t18.cardId).name+' tiene '+ar18.free+' libres');
      /* COSTE: "This is an action for that group or its master." El objetivo o su
       * padre en el arbol (que si cuelga de la raiz es el Illuminati). Se busca un
       * DONANTE real antes de mutar nada; si no hay, no se gasta nada. */
      var m18=masterNodeOf(t18);
      var donor18=null;
      if(t18.tokens>=1&&!noTokensFlag(t18))donor18=t18;
      else if(m18&&m18.cardId!=null&&m18.tokens>=1&&!noTokensFlag(m18))donor18=m18;
      if(!donor18)
        throw new Error(c.name+': "This is an action for that group or its master" - ni '+card(t18.cardId).name+' ni su master tienen Action token');
      /* EFECTO */
      spendGroupToken(pid,donor18.uid);
      if(eff18.mode==='gain_one'){
        S.l18extra[t18.uid]=extraArrowsOf(t18)+1;
        placeUnder(pid,handIdx,t18.uid);
      }else{
        placeUnder(pid,handIdx,t18.uid);
        var after18=findNode(t18.uid);
        S.l18extra[after18.uid]=after18.children.length;
      }
      var fin18=outArrowsOf(findNode(t18.uid));
      lastResult={ok:true,negated:false,card:c.name,kind:'control_arrows',
        mode:eff18.mode,targetUid:t18.uid,paidBy:donor18.uid,
        used:fin18.used,cap:fin18.cap,free:fin18.free,
        notes:['Flechas salientes de '+card(t18.cardId).name+': '+ar18.free+' -> '+fin18.free+' libres']};
      break;
    }
    /* ==================================================================== *
     * L16 (2026-10) — CARTAS DE ACCION MULTIPLE. 4 cartas, 4 kinds distintos
     * porque sus efectos no tienen NADA en comun (DoD#4). Lo que comparten es la
     * FAMILIA DE COSTE: la accion de grupos Media.
     *   207 Blood, Toil, Tears and Sweat -> 'nwo_discard_one'
     *   379 Sweeping Reforms               -> 'nwo_discard_all'
     *   253 Exposed!                      -> 'secret_expose'
     *   362 Scandal                       -> 'token_strip_aligned'
     * El bloque de coste combinado se COPIA del de 'force_align' (L10, engine.js
     * ~4181) en vez de extraerse a un helper compartido: la regla del proyecto es
     * no crear un helper de coste en un lote que no lo justifica, y aqui lo
     * justifican DOS cartas (207 y 379) con el mismo calculo.
     * ==================================================================== */
    case 'nwo_discard_one':
    case 'nwo_discard_all':{
      /* --- COSTE: accion de grupos Media con Poder COMBINADO >= payMinPower ---
       * IMPRESO 207: "This requires the action(s) of Media groups with a combined
       * Power of at least 4."
       * IMPRESO 379: "This requires the action(s) of Media groups with a combined
       * Power of at least 6. These groups may belong to more than one player!"
       * De ahi el `payAnyPlayer`: es el UNICO sitio del mazo donde el coste se
       * paga con grupos de un RIVAL, asi que sin ese flag 379 seria strictly
       * mas restrictivo que su texto. */
      var all16=eff.kind==='nwo_discard_all';
      var needL16=eff.payMinPower;
      var pickedL16=[];
      var payersL16=[];
      if(eff.payAnyPlayer){for(var ap=0;ap<S.players.length;ap++)payersL16.push(ap);}
      else payersL16.push(pid);
      for(var ap2=0;ap2<payersL16.length;ap2++){
        var rootL16=S.players[payersL16[ap2]].structure;
        (function(root){
          walk(root,function(n){
            if(needL16<=0)return;
            if(n===root)return;
            if(n.tokens<1)return;
            if(noTokensFlag(n))return;
            var cc=card(n.cardId);
            if(!cc||cc.type!=='group')return;
            if(!hasAttr(cc,eff.payAttr,n))return;
            pickedL16.push({pid:payersL16[ap2],uid:n.uid,name:cc.name,power:curPower(n)});
            needL16-=curPower(n);
          });
        })(rootL16);
      }
      /* --- OBJETIVO: las NWO EN JUEGO. No hay campo `nwo` en el dataset; se
       * detecta con effect.kind==='nwo'. Viven en dos sitios: exposedPlots
       * (array plano de cardids, junto a las demas Plots) y linkedPlots
       * (objetos {cardId:...}). Por eso el filtro por kind es OBLIGATORIO:
       * exposedPlots tambien contiene Plots normales y las Goal cards. --- */
      var nwosL16=[];
      for(var pL16=0;pL16<S.players.length;pL16++){
        var ppL16=S.players[pL16];
        (ppL16.exposedPlots||[]).forEach(function(ix){
          var cc2=C.cards[ix];
          if(cc2&&cc2.nwoColor)
            nwosL16.push({pid:pL16,ix:ix,where:'exposed',name:cc2.name});
        });
        (ppL16.linkedPlots||[]).forEach(function(lp){
          var ix2=lp&&lp.cardId;
          var cc3=C.cards[ix2];
          if(cc3&&cc3.nwoColor)
            nwosL16.push({pid:pL16,ix:ix2,where:'linked',name:cc3.name});
        });
      }
      /* --- TODO VALIDADO ANTES DE MUTAR (P1-033: si la carta se rechaza, el
       * jugador no ha pagado nada) --- */
      if(!nwosL16.length)
        throw new Error(c.name+': no hay ninguna carta New World Order ahora en juego');
      var doomedL16=nwosL16;
      if(!all16){
        var pickL16=opts&&opts.nwoCardId;
        var foundL16=null;
        for(var q=0;q<nwosL16.length;q++)if(nwosL16[q].ix===pickL16){foundL16=nwosL16[q];break;}
        if(!foundL16)
          throw new Error(c.name+': "Discard any one New World Order card now in play" — elige una de las '+
            nwosL16.length+' que hay en juego: '+nwosL16.map(function(x){return x.name;}).join(', '));
        doomedL16=[foundL16];
      }
      if(needL16>0)
        throw new Error(c.name+': los grupos '+(eff.payAttr||'media')+' con ficha'+
          (eff.payAnyPlayer?' de cualquier jugador':' tuyos')+' solo aportan Poder '+
          (eff.payMinPower-needL16)+' de los '+eff.payMinPower+' combinados que exige la carta');
      /* --- MUTACION: primero el coste, despues el efecto --- */
      pickedL16.forEach(function(g){spendGroupToken(g.pid!=null?g.pid:pid,g.uid);});
      doomedL16.forEach(function(x){
        var plx=S.players[x.pid];
        if(x.where==='exposed'){
          var i=plx.exposedPlots.indexOf(x.ix);
          if(i>=0)plx.exposedPlots.splice(i,1);
        }else{
          for(var j=(plx.linkedPlots||[]).length-1;j>=0;j--)
            if(plx.linkedPlots[j]&&plx.linkedPlots[j].cardId===x.ix)plx.linkedPlots.splice(j,1);
        }
        discardPlot(x.ix,x.pid);
        log(c.name+': la New World Order '+x.name+' sale de la mesa (descartada)');
      });
      lastResult={ok:true,nwo:true,card:c.name,kind:eff.kind,all:all16,
        discarded:doomedL16.map(function(x){return x.name;}),
        paid:{via:eff.payAttr,power:eff.payMinPower,groups:pickedL16.map(function(g){return g.name;})},
        notes:[all16?'descarta TODAS las NWO en juego':'descarta UNA NWO elegida',
               'coste: Poder combinado '+eff.payMinPower+' de grupos '+(eff.payAttr||'media')]};
      break;}
    case 'secret_expose':{
      /* IMPRESO 253: "Play this card at any time. It requires the action of any Media
       * group with a Power of 4 or more. One Secret group is now exposed. Unless this
       * card is immediately countered, that group permanently loses its Secret status!" */
      var tuL16=targetUid!=null?targetUid:(opts&&opts.targetUid); /* P1-128: el objetivo llega por el 3er parametro POSICIONAL de E.playPlot */
      var ndL16=tuL16?findNode(tuL16):null;
      if(!ndL16||ndL16.cardId==null)
        throw new Error(c.name+': "One Secret group is now exposed" — elige el grupo secreto que expones');
      var ccL16=card(ndL16.cardId);
      if(!ccL16||ccL16.type!=='group')
        throw new Error(c.name+': el objetivo debe ser un Group card, no "'+(ccL16?ccL16.name:'?')+'"');
      if(!hasAttr(ccL16,'secret',ndL16))
        throw new Error(c.name+': "'+ccL16.name+'" no es un grupo Secret — el impreso exige "One Secret group"');
      /* COSTE: UN (no combinado) grupo Media con Poder >= payMinPower. Se usa el
       * mismo criterio que el precedente de engine.js ~5498 (`cc.power` impreso,
       * no curPower) para que 253 y las demas cartas con payMinPower juzguen igual. */
      var payerL16=null;
      walk(pl.structure,function(n){
        if(payerL16)return;
        if(n===pl.structure)return;
        if(n.tokens<1)return;
        if(noTokensFlag(n))return;
        var cc=card(n.cardId);
        if(!cc||cc.type!=='group')return;
        if(!hasAttr(cc,eff.payAttr,n))return;
        if(typeof cc.power!=='number'||cc.power<eff.payMinPower)return;
        payerL16={uid:n.uid,name:cc.name};
      });
      if(!payerL16)
        throw new Error(c.name+': "It requires the action of any Media group with a Power of '+
          eff.payMinPower+' or more" — no tienes ningun grupo Media con esa ficha');
      /* --- MUTACION --- */
      spendGroupToken(pid,payerL16.uid);
      if(!ndL16.attrsRemoved)ndL16.attrsRemoved=[];
      if(ndL16.attrsRemoved.indexOf('secret')<0)ndL16.attrsRemoved.push('secret');
      log(c.name+': '+ccL16.name+' queda expuesto y pierde su Secret status para siempre ('+
        payerL16.name+'+gasto la accion)');
      lastResult={ok:true,exposed:true,card:c.name,kind:eff.kind,targetUid:ndL16.uid,
        attr:'secret',paidBy:payerL16.uid,
        notes:['el grupo pierde el atributo secret de forma permanente (P1-127 attrsRemoved)',
               'la clausula "Unless this card is immediately countered" queda DECLARADA sin implementar: ver audit L16']};
      break;}
    case 'token_strip_aligned':{
      /* IMPRESO 362: "You may play this card at any time except during an attack. It
       * requires an action by a Media group which Power of 2 or more. Choose a rival,
       * and remove all Action tokens from his Groups of any one alignment. The
       * alignment must be shared by the Media group that uses the card." */
      if(S.attack)
        throw new Error(c.name+': "You may play this card at any time except during an attack" — hay un ataque abierto');
      var rpL16=opts&&opts.rivalPid;
      if(rpL16==null||rpL16===pid||!S.players[rpL16])
        throw new Error(c.name+': "Choose a rival" — elige que rival le quitas las fichas');
      var alL16=String((opts&&opts.align)||'').toLowerCase();
      if(!alL16)
        throw new Error(c.name+': elige una alineacion — "remove all Action tokens from his Groups of any one alignment"');
      var payerL16b=null;
      walk(pl.structure,function(n){
        if(payerL16b)return;
        if(n===pl.structure)return;
        if(n.tokens<1)return;
        if(noTokensFlag(n))return;
        var cc=card(n.cardId);
        if(!cc||cc.type!=='group')return;
        if(!hasAttr(cc,eff.payAttr,n))return;
        if(typeof cc.power!=='number'||cc.power<eff.payMinPower)return;
        payerL16b={uid:n.uid,name:cc.name,c:cc,node:n};
      });
      if(!payerL16b)
        throw new Error(c.name+': "It requires an action by a Media group which Power of '+
          eff.payMinPower+' or more" — no tienes ningun grupo Media con esa ficha');
      /* "The alignment must be shared by the Media group that uses the card" */
      var payerAl=nodeAligns(payerL16b.node,payerL16b.c);
      if(payerAl.indexOf(alL16)<0)
        throw new Error(c.name+': "The alignment must be shared by the Media group that uses the card" — '+
          payerL16b.name+' no es '+alL16+' ('+payerAl.join('/')+')');
      /* --- OBJETIVO: los grupos del rival de esa alineacion. Se recorre
       * S.players[rp].structure SIN la raiz: la raiz es el Illuminati, no un
       * "Group of his", y el precedente de L4 (case 'token_strip', engine.js
       * ~4880) ya excluye la raiz con `if(n===root4)return;`. --- */
      var victimsL16=[];
      var rootV=S.players[rpL16].structure;
      walk(rootV,function(n){
        if(n===rootV)return;
        var gc=card(n.cardId);
        if(!gc)return;
        if(nodeAligns(n,gc).indexOf(alL16)<0)return;
        if(!n.tokens)return;
        victimsL16.push(gc.name);
        n.tokens=0;
      });
      /* --- MUTACION: el coste se paga DESPUES de validar (P1-033) --- */
      spendGroupToken(pid,payerL16b.uid);
      if(!victimsL16.length)
        log(c.name+': ningun grupo '+alL16+' de '+S.players[rpL16].name+' tenia ficha de accion; se gasta sin efecto');
      else
        log(c.name+': '+victimsL16.length+' grupo(s) '+alL16+' de '+S.players[rpL16].name+
            ' se quedan sin ficha de accion -- '+victimsL16.join(', '));
      lastResult={ok:true,strip:true,card:c.name,kind:eff.kind,align:alL16,
        rival:S.players[rpL16].name,stripped:victimsL16.length,groups:victimsL16,
        paidBy:payerL16b.uid,notes:['el Media que paga tiene que ser '+alL16,'el Illuminati rival no se toca (precedente L4)']};
      break;}
    case 'plot_negate_prev':{
      /* Hoax y Secrets Man Was Not Meant to Know son cartas de REACCION:
         "This card may be played immediately after any other Plot card is
         played". No se juegan desde la mano con E.playPlot; se juegan con
         E.resolvePendingNegation('negate', ...), que ademas les cobra el coste
         y descarta AMBAS cartas ("Both cards are discarded"). */
      throw new Error(c.name+': "'+'"This card may be played immediately after any other Plot card is played, for any purpose."'+'" — no se juega desde la mano: solo como respuesta a una Plot recien jugada');
    }
    case 'plot_negate_computer':{
      /* Computer Security: "It may be played at any time, as long as it used
         immediately after the other card is played". Misma via de reaccion. */
      throw new Error(c.name+': "'+'"It may be played at any time, as long as it used immediately after the other card is played."'+'" — no se juega desde la mano: solo como respuesta a una Plot recien jugada');
    }    /* ===== L33 destruccion-proteccion ===== */
    case 'stay_dead':{
      /* 192 And Stay Dead!: tras la destruccion de un grupo, un grupo Magic
       * paga la accion y la carta sale del juego PARA SIEMPRE (S.goneForever). */
      var ciS=(opts&&opts.cardIdx)!=null?opts.cardIdx:null;
      if(ciS==null)throw new Error(c.name+': elige el cardIdx del grupo destruido (opts.cardIdx)');
      var deadS=false;
      S.players.forEach(function(qs){if(!deadS&&(qs.destroyedByMe.indexOf(ciS)>=0||qs.assassinatedBy.indexOf(ciS)>=0))deadS=true;});
      if(!deadS&&S.groupDiscard.indexOf(ciS)<0)throw new Error(c.name+': esa carta no ha sido destruida ni descartada');
      var mgS=firstUsableAid(pid,function(cs,ns){return nodeAligns(ns,cs).indexOf('magic')>=0;});
      if(!mgS)throw new Error(c.name+': requiere la accion de un grupo Magic');
      spendGroupToken(pid,mgS.uid);
      if(S.goneForever.indexOf(ciS)<0)S.goneForever.push(ciS);
      log(c.name+': '+card(ciS).name+' ya no puede volver jamas');
      lastResult={ok:true,card:c.name,kind:'stay_dead',sealed:card(ciS).name};
      break;}
    case 'counterspell':{
      /* 228 Counterspell: reaccion INSTANTANEA a un ataque en curso contra ti
       * que se apoya en un Resource Magic. Ese Resource se destruye. Coste:
       * accion de un grupo Magic propio o la del Illuminati. opts.resourceUid. */
      if(!S.attack||S.attack.resolved)throw new Error(c.name+': solo reacciona a un ataque en curso');
      var aC=S.attack;
      if(aC.pid===pid)throw new Error(c.name+': no puedes anular tu propio ataque');
      var defC=findOwnerPid(aC.targetUid);
      if(defC!==pid&&aC.targetPid!==pid)throw new Error(c.name+': el ataque no va contra ti');
      var ruC=(opts&&opts.resourceUid)||null;
      if(!ruC)throw new Error(c.name+': elige el Resource Magic a destruir (opts.resourceUid)');
      var entryC=null;
      S.players.forEach(function(qc){qc.resources.forEach(function(rc){if(!entryC&&rc.uid===ruC)entryC=rc;});});
      if(!entryC)throw new Error(c.name+': ese Resource no esta en juego');
      var ccC=card(entryC.cardId);
      if(!(/magic/i.test(ccC.text||'')||attrList(ccC).indexOf('magic')>=0))throw new Error(ccC.name+' no es un Resource Magic');
      var mgC=firstUsableAid(pid,function(cs2,ns2){return nodeAligns(ns2,cs2).indexOf('magic')>=0;});
      if(mgC)spendGroupToken(pid,mgC.uid);
      else{if(pl.illumTokens<1)throw new Error(c.name+': requiere la accion de un grupo Magic o la de tu Illuminati');pl.illumTokens--;}
      removeResUid(ruC);
      log(c.name+': '+ccC.name+' estalla — el ataque de '+S.players[aC.pid].name+' pierde su apoyo magico');
      lastResult={ok:true,card:c.name,kind:'counterspell',destroyed:ccC.name};
      break;}
    case 'head_jar':{
      /* 277 Head in a Jar: se juega DURANTE el ataque de destruccion que mata a
       * una Personality PROPIA. Marca A.headJar; applyAttackResult intercepta la
       * baja y el nodo sobrevive (+10 a futuras defensas). */
      if(!S.attack||S.attack.resolved)throw new Error(c.name+': solo durante un ataque en curso');
      var aJ=S.attack;
      if(aJ.type!=='destroy')throw new Error(c.name+': solo contra un Attack to Destroy');
      var tnJ=findNode(aJ.targetUid);
      if(!tnJ||findOwnerPid(aJ.targetUid)!==pid)throw new Error(c.name+': la Personality debe ser tuya');
      var tcJ=card(tnJ.cardId);
      if(!tcJ||tcJ.subtype!=='personality')throw new Error((tcJ?tcJ.name:'Ese grupo')+' no es una Personality');
      if(aJ.headJar)throw new Error(c.name+': ese ataque ya tiene un frasco');
      aJ.headJar={pid:pid,nodeUid:aJ.targetUid};
      pl.linkedPlots.push({uid:'lp'+(S.uidCounter++),cardId:handIdx,linkedTo:aJ.targetUid});
      log(c.name+': '+tcJ.name+' se prepara para sobrevivir al golpe');
      lastResult={ok:true,card:c.name,kind:'head_jar',pending:true};
      break;}
    case 'sucked_burst':{
      /* 377 Sucked Dry (cierra el pendiente de L3b): cuadruplica el Poder de un
       * grupo propio (no el Illuminati) para UNA accion. curPower ya lee
       * node.burstMul; la baja llega por settle()/endTurn (no cuenta para metas). */
      var guS=(opts&&opts.groupUid)||null;
      if(!guS)throw new Error(c.name+': elige el grupo que vas a quemar (opts.groupUid)');
      var ndS=findNode(guS);
      if(!ndS||findOwnerPid(guS)!==pid)throw new Error(c.name+': ese grupo no es tuyo');
      if(ndS.cardId===pl.illumId)throw new Error(c.name+': no puede apuntar al Illuminati');
      ndS.burstMul={mul:4,stat:'power'};
      log(c.name+': el Poder de '+card(ndS.cardId).name+' se x4 para una sola accion... y luego se apaga');
      lastResult={ok:true,card:c.name,kind:'sucked_burst',group:card(ndS.cardId).name};
      break;}
    case 'plot_cache':{
      /* 148 Texas es un GRUPO: su habilidad va por E.texasCache/E.texasUnstash. */
      throw new Error(c.name+': es un grupo — usa Texas para esconder la Plot (E.texasCache)');
    }

    case 'plot_negate_steal':{
      /* 18 and a Half Minute Gap (L30): como Hoax, carta de REACCION; se juega
       * con E.resolvePendingNegation('negate', ...), que cobra TODAS las fichas
       * del Illuminati y descarta la cima de ambos mazos, y la Plot anulada va
       * a la MANO del negador (stealToHand). */
      throw new Error(c.name+': "'+'"Play this card immediately after someone else plays a Plot card."'+'" — no se juega desde la mano: solo como respuesta a una Plot recien jugada');
    }

    /* ===== L25 — MODIFICAR EL PRIVILEGIO DE UN ATAQUE EN CURSO (P1-149) =====
     * 194 Interference: "You may interfere with a privileged attack, on either
     *   side. ... Playing this card is a free action, but interference itself is
     *   an action for each group that interferes."
     * 226 Deep Agent: "You may totally negate the privilege of a privileged attack.
     *   The attack continues, but the privilege may not be reinstated! ..."
     * 253 Ketchup is a Vegetable: "Play this card along with any Attack to Destroy
     *   any Government group. The attack becomes Privileged, and you get a +5 bonus."
     *
     * Las TRES escriben el mismo dato de estado (`S.attack.privilege`), asi que
     * comparten un kind; lo que cambia son los CALIFICADORES, que son datos.
     * El efecto del privilegio ya lo leia `E.addSupport` desde P1-026
     * (engine.js:2797): con el ataque privilegiado solo atacante y defensor
     * participan. Quitarle el privilegio a un ataque es literalmente devolverle
     * la capacidad de INTERFERIR a los terceros, que es lo que dicen 194 y 226.
     *
     * No hay ventana propia: el suceso que reacciona es "el ataque ya esta
     * declarado", y eso lo fija `S.attack` (mismo argumento que 346 en su dia).
     * Se valida ENTE antes de mutar y se paga al final (P1-033).
     */
    case 'attack_privilege':{
      if(!S.attack||S.attack.resolved)
        throw new Error(c.name + ": solo se juega con un ataque ya declarado y todavia sin resolver (el timing ES el ataque en curso)");
      var A25=S.attack;
      var grant25=(eff.mode==='grant_plus');
      /* --- COSTE / OBJETIVO impreso, validado ENTERO antes de mutar --- */
      var aid25=null;
      if(eff.mode!=='grant_plus'){
        /* "interference itself is an action for each group that interferes": se
           implementa como al menos UNA ficha de accion de un grupo tuyo (un grupo
           que interfiere = una ficha). Ver DECLARACION 1 del bloque de datos. */
        if(eff.costActionOneGroup)
          aid25=firstUsableAid(pid,function(){return true;});
        if(!aid25)
          throw new Error(c.name + ": interference itself is an action for each group that interferes y ningun grupo tuyo tiene ficha de accion");
      }
      if(grant25){
        /* "Play this card along with any Attack to Destroy any Government group" */
        if(eff.atkType&&A25.type!==eff.atkType)
          throw new Error(c.name + ": along with any Attack to Destroy y el ataque en curso es a " + A25.type + ", no a destruir");
        var tN25=A25.targetUid?findNode(A25.targetUid):null;
        var tC25=tN25?card(tN25.cardId):null;
        var al25=eff.targetAlign?String(eff.targetAlign).toLowerCase():null;
        if(al25&&(!tC25||nodeAligns(tN25,tC25).indexOf(al25)<0))
          throw new Error(c.name + ": any Government group y el objetivo del ataque (" + (tC25 ? tC25.name : "el que sea") + ") no es Government");
        if(A25.privilege)
          throw new Error(c.name+': "The attack becomes Privileged" y ese ataque ya es privilegiado');
      }else{
        /* "interfere with a privileged attack" / "negate the privilege of a
        privileged attack" — si no es privilegiado no hay nada que negar. */
        if(eff.needsPrivilege&&!A25.privilege)
          throw new Error(c.name+': el ataque en curso no es privilegiado — no hay privilegio que negar');
      }
      /* --- MUTACION (todo ya validado) --- */
      if(aid25)spendGroupToken(pid,aid25.uid);
      if(grant25){
        A25.privilege=true;
        /* DECLARACION 5: no consume el cupo `privilegedUsed` ni exige
           `privilegedPerTurn`; esas reglas son de las cartas de Privileged Attack
           y Ketchup no las imprime. */
        var v25=typeof eff.boostValue==='number'?eff.boostValue:0;
        if(v25)A25.boosts.push({name:c.name,v:v25});
        log(pl.name+' juega '+c.name+': el ataque contra '+(tC25?tC25.name:'el objetivo')+' queda PRIVILEGIADO'+(v25?(' y +'+v25):''));
        lastResult={ok:true,plot:c.name,attack_privilege:grant25,mode:eff.mode,
                    privilege:true,boost:v25,target:tC25?tC25.name:null};
        break;}
      A25.privilege=false;
      if(eff.noReinstate)A25.privilegeLocked=true;
      log(pl.name+' juega '+c.name+': el ataque '+(A25.attackerUid?'de '+A25.attackerUid:'')+' ya NO es privilegiado'+(eff.noReinstate?' y no puede volver a serlo':''));
      lastResult={ok:true,plot:c.name,attack_privilege:false,mode:eff.mode,
                  privilege:false,locked:!!A25.privilegeLocked,paidBy:aid25?card(aid25.cardId).name:null};
      break;}

    default:{
      throw new Error('La carta "'+c.name+'" tiene una mecánica no implementada.');
    }
  }
  /* P1-012: una carta jugada SIEMPRE sale de la mano. Antes había
   * `if(consumed)pl.hand.splice(i,1); else pl.hand.splice(i,1);` — dos ramas
   * idénticas, así que la variable `consumed` era letra muerta y las cartas que
   * se exponen (la carta +10 en modo 'hold' y las cartas NWO) se quedaban a la
   * vez en la mano y en `exposedPlots`, con lo que el límite de Plots las
   * contaba dos veces. Las reglas dicen que una Plot expuesta se pone boca
   * arriba EN LA MESA y se queda ahí hasta que se juega, se descarta, se roba o
   * se vuelve a ocultar; y una carta NWO "remains on the table indefinitely".
   * En ambos casos la carta no debe seguir ocultada en la mano. */
  /* P1-059 — `i` (engine.js:3140, `pl.hand.indexOf(handIdx)`) se captura ANTES
   * del switch de efectos, asi que en cuanto un efecto mutila la mano del actor
   * el array se desplaza y `i` pasa a apuntar a OTRA carta. El sintoma medido
   * fue la regresion S9 de 388 The Big Sell-Out: su rama `mode:'sellout'` hace
   * `plD.hand.splice(ciD,1)` sobre la copia elegida y, al volver aqui, el
   * `splice(i,1)` borraba la carta vecina mientras la Plot jugada se quedaba en
   * la mano Y entraba al descarte (duplicacion). Con la mano [.., GI9@p, BS@b,
   * GI9@b+1] el resultado era 'copias 2 -> 0' en vez de '2 -> 1'.
   * El arreglo es por IDENTIDAD, no por posicion: `handIdx` es el indice de
   * catalogo de la carta jugada y las dos lineas siguientes (exposedPlots /
   * linkedPlots, 4896-4897) ya lo usan asi. Si el efecto ya se llevo la carta,
   * `iNow` vale -1 y no se borra nada, que es lo correcto: nunca hay que
   * compensar a mano un borrado que otro ya hizo. */
  /* P1-126: solo borramos si el efecto NO quito ya una copia (ver la cuenta capturada
   * antes del switch). Una carta jugada sale de la mano exactamente UNA vez. */
  var nowCountP1=0;
  for(var wP1=0;wP1<pl.hand.length;wP1++){ if(pl.hand[wP1]===handIdx)nowCountP1++; }
  if(nowCountP1>=handCountP1){
    var iNowP1=pl.hand.indexOf(handIdx);
    if(iNowP1>=0)pl.hand.splice(iNowP1,1);
  }

  /* P1-025 — la Plot USADA tiene que ir al descarte. Antes la carta salia de la
   * mano y se perdia para siempre: las reglas dicen que una Plot usada se
   * descarta (inwo_rules_extracted.txt:1100, glosario "Discard": "Discarded
   * cards are placed in the owner's discard pile, face-up"), y sin esto (a)
   * "Stealing the Plans" (374) no tendria nada que robar cuando la carta se USO,
   * y (b) la pila de Plot cards nunca se reponia por las cartas que la partida
   * realmente consume, solo por las que se descartan por limite de mano, +10 en
   * modo 'hold', NWO reemplazada o `E.discardCard`.
   *
   * DOS EXCEPCIONES, y las dos por el mismo motivo textual: "in play" significa
   * "dejada en la mesa marcando un efecto continuo"
   * (inwo_rules_extracted.txt:223, "In Play vs. Just Played": "A Plot is 'in
   * play' if it is left on the table to mark an ongoing effect, such as a New
   * World Order"), o sea que una carta "en juego" NO esta en el descarte.
   *   1) Plot DESCUBIERTA (boost10 en modo 'hold', NWO): sigue en
   *      `exposedPlots` hasta que se juegue, se robe o se vuelva a ocultar.
   *   2) Plot ENLAZADA ("Link this card to your chosen group"): las familias
   *      Power Increase / Resistance Increase dicen literalmente eso, y su
   *      unicidad esta redactada en esos mismos terminos ("No player may have
   *      more than one Charismatic Leader IN PLAY"), o sea que la carta tiene
   *      que seguir fuera de la pila mientras el grupo viva. Lo que persiste no
   *      es la carta, es el efecto (`linkedPlots` + el override del nodo).
   * La comprobacion es por identidad y no un flag, para que cualquier caso
   * futuro que exponga o enlace una carta quede excluido sin tocar este sitio. */
  /* L21 — REGLA DE LAS NWO, POST-HOOK. Aqui el switch YA aplico el efecto, asi
   * que registrar la NWO en vigor es seguro: si el case hubiera lanzado, esta
   * linea no se ejecutaria. Va antes del `discardPlot` de P1-025 porque la carta
   * que entra se descarta igual (su efecto vive en los nodos). */
  if(nwoMark21){
    nwoUndone21=undoNwoOfColor21(nwoMark21.color,nwoPrevRule21);
    S.nwoInForce[nwoMark21.color]={name:c.name,id:handIdx,pid:pid};
    if(nwoUndone21)
      log(c.name+' ('+nwoMark21.color+'): sustituye a '+nwoUndone21.card
        +' del mismo color, que queda descartada. Deshechos '+nwoUndone21.powerMods
        +' modificadores de Poder, '+nwoUndone21.resistanceMods+' de Resistencia, '
        +nwoUndone21.becomes+' alineacion(es) y '+nwoUndone21.noTokens+' grupo(s) sin ficha');
  }
  var linkedHere=pl.linkedPlots.some(function(lp){return lp.cardId===handIdx;});
  /* L40 — Hat Trick: recordatorio del Plot usado este turno. */
  S.lastPlotPlayed={cardId:handIdx,turn:S.turn};
  if(pl.exposedPlots.indexOf(handIdx)<0&&!linkedHere)discardPlot(handIdx,pid);
  /* L32 — Power Grab: "Your turn ends immediately; you get new Action
     tokens". El cierre corre aqui, cuando la carta ya salio de la mano, para
     que los limites de mano de endTurn vean la mano real. */
  if(pl.flags.turnEndsAfterPlot){pl.flags.turnEndsAfterPlot=false;E.endTurn();}
  var out=publicState();
  if(lastResult)out.lastPlotResult=lastResult;
  return out;
};

/* Instant attack de Potencia genérica. Comparte la semántica de dados con los
   Instant Attacks de Plot: <2 falla siempre y 11-12 siempre fallan. */
E.instantAttack=function(pid,power,targetUid,opts){
  if(S.phase==='gameover')return publicState();
  opts=opts||{};
  var nd=findNode(targetUid);
  if(!nd)throw new Error('Objetivo inexistente');
  var tc=card(nd.cardId);
  if(opts.targetSubtype&&tc.subtype!==opts.targetSubtype)
    throw new Error('Este ataque solo alcanza a '+opts.targetSubtype);
  var owner=findOwnerPid(targetUid);
  /* P1-009: los poderes especiales de la facción atacante/defensa también aplican
     a los Instant Attacks genéricos (no pasan por computeStrength). */
  if(isProtectedFirstTurn(owner,pid))
    throw new Error('No puedes atacar a un rival que aun no ha completado su primer turno');
  var iaB=illuAttackBonus(pid,'destroy',nd,tc);
  var idB=owner>=0?illuDefenseBonus(owner):0;
  /* P1-011 — misma regla oficial: un objetivo devastado defiende con la mitad de
     su Poder contra cualquier ataque de destrucción (inwo_rules_extracted.txt:
     683-685, "round down"). E.instantAttack ES un ataque de destrucción. */
  var defP=defenderPower(nd,true)+(Number(opts.extraDefense)||0)+idB;
  /* P1-016: E.instantAttack es un ataque a destruir generico, no un
     Assassination, asi que solo cuenta el bonus "contra cualquier destruccion"
     (Bodyguard +6, Talisman +2) y NO el +10 reservado al Assassination. */
  var pgG=destroyDefenseBonus(nd,false);
  if(pgG)defP+=pgG;
  var pos=(owner>=0)?positionBonus(owner,targetUid):0;
  var str=(Number(power)||0)+(Number(opts.extraPower)||0)+iaB-defP-pos;
  /* P1-024: mismo punto de corte que en los otros dos ataques: si hay una carta
     de rodadero utilizable, la destruccion se aplaza hasta que se responda. */
  var settleIA=function(roll,total,forcedFail,byCard){
    var r2={strength:total,target:tc.name,plot:'(ataque directo)'};
    if(iaB)r2.illuBonus=iaB;
    if(forcedFail){
      r2.ok=false;r2.roll=null;r2.margin=null;
      r2.reason='fallo automático (cancelado por '+byCard+')';
    }else if(roll==null||total<2){
      r2.ok=false;r2.reason='fallo automático';
    }else{
      r2.roll=roll;
      if(roll===11||roll===12){r2.ok=false;r2.reason='FALLO automático (11-12 siempre fallan)';}
      else if(roll<=total){r2.ok=true;r2.margin=total-roll;}
      else{r2.ok=false;r2.reason='fallo';}
    }
    if(r2.ok){destroyGroup(pid,targetUid);log('ATAQUE INSTANTÁNEO: '+tc.name+' destruido (margen '+r2.margin+')');}
    else log('Ataque instantáneo falló contra '+tc.name+' ('+r2.reason+')');
    S.lastResult=r2;
    var o2=publicState();
    o2.lastPlotResult=r2;
    return o2;
  };
  if(str<2)return settleIA(null,str,false,null);
  var r0=roll2d6();
  if(openRollWindow({klass:'destroy',label:'Ataque instantáneo de '+S.players[pid].name,
                     target:tc.name,pid:pid,roll:r0,total:str,
                     wasSuccess:(r0!==11&&r0!==12&&r0<=str),finish:settleIA})){
    var outP=publicState();
    outP.lastPlotResult={ok:null,pending:true,strength:str,target:tc.name,
                         plot:'(ataque directo)',roll:r0,
                         reason:'ventana de reacción abierta'};
    return outP;
  }
  return settleIA(r0,str,false,null);
};

/* ================= hand management ================= */
E.giveCard=function(fromPid,toPid,handIdx){
  var a=S.players[fromPid],b=S.players[toPid];
  var i=a.hand.indexOf(handIdx);
  if(i<0)throw new Error('No tienes esa carta');
  a.hand.splice(i,1);b.hand.push(handIdx);
  log(a.name+' da una carta a '+b.name);
  return publicState();
};
E.discardCard=function(pid,handIdx){
  var pl=S.players[pid];
  removeFromHand(pl,handIdx);
  var c=C.cards[handIdx];
  if(c.type==='plot')discardPlot(handIdx,pid);
  else S.groupDiscard.push(handIdx);
  log(pl.name+' descarta '+c.name);
  return publicState();
};
/* L31 — LYHF: resolucion de la pelea instigada. El dueno elige 0|1: esa carta
 * va al descarte de Groups, la otra vuelve a la mano del rival. */
E.resolveLyhf=function(pid,pos){
  if(!S.pendingLyhf)throw new Error('No hay ninguna pelea pendiente');
  if(pid!==S.pendingLyhf.byPid)throw new Error('La pelea no es tuya');
  if(pos!==0&&pos!==1)throw new Error('Elige una de las dos cartas');
  var rvLY=S.players[S.pendingLyhf.rivalPid];
  var dropLY=S.pendingLyhf.cards[pos],backLY=S.pendingLyhf.cards[1-pos];
  S.groupDiscard.push(dropLY);
  rvLY.hand.push(backLY);
  log(S.players[pid].name+' resuelve la pelea: '+card(dropLY).name+' descartada, '+card(backLY).name+' vuelve a la mano de '+rvLY.name);
  S.pendingLyhf=null;
  return publicState();
};
/* L31 — 51 Fraternal Orders: "By spending this group's action, you may draw
 * another Group card at any time." No pasa por requireOwnMain ("at any time")
 * ni por flags.groupDrawn ("another"). */
E.fraternalDraw=function(pid,uid){
  var plF=S.players[pid];
  var ndF=findNode(uid);
  if(!ndF)throw new Error('No existe ese grupo');
  if(findOwnerPid(uid)!==pid)throw new Error('Ese grupo no es tuyo');
  var cF=card(ndF.cardId);
  if(!(cF&&cF.effect&&cF.effect.kind==='fraternal_draw'))
    throw new Error('Ese grupo no puede robar Groups extra');
  if((ndF.tokens||0)<1)throw new Error('Sin Action token en '+cF.name);
  if(!S.groupDeck.length&&!S.groupDiscard.length)
    throw new Error('No quedan Groups que robar');
  spendGroupToken(pid,uid);
  var gF=drawFrom(S.groupDeck,S.groupDiscard,'grupos');
  if(gF==null)throw new Error('No quedan Groups que robar');
  plF.hand.push(gF);
  log(cF.name+': '+plF.name+' roba una carta de Group extra');
  return publicState();
};

/* L32 — Center for Weird Studies: "Once per turn, on your turn, you may
 * discard any Plot card and add an extra Action token to any of your Groups
 * or Resources which has already used its action." "Ya uso su accion" =
 * tiene MENOS tokens que al empezar a actuar (tokensAtTurnStart, L32 en
 * beginTurn). El coste es descartar 1 Plot card de la mano; no gasta accion
 * (el impreso no lo exige) y es 1 vez por turno por jugador. */
E.weirdRefuel=function(pid,targetUid,plotHandIdx){
  requireOwnMain(pid);
  var pl=S.players[pid];
  if(pl.flags.cwsRefuelUsed)throw new Error('Center for Weird Studies: solo una vez por turno');
  var cws=null;
  walk(pl.structure,function(nW){
    if(cws||nW.cardId==null)return;
    var cW=card(nW.cardId);
    if(cW&&cW.effect&&cW.effect.kind==='weird_refuel')cws=nW;
  });
  if(!cws){
    for(var qW=0;qW<pl.resources.length;qW++){
      var cW2=card(pl.resources[qW].cardId);
      if(cW2&&cW2.effect&&cW2.effect.kind==='weird_refuel'){cws=pl.resources[qW];break;}
    }
  }
  if(!cws)throw new Error('Center for Weird Studies: no la tienes en juego');
  var resIdxW=-1;
  var ndW=targetUid?findNode(targetUid):null;
  var tgtW=null,tcW=null;
  if(ndW){
    if(findOwnerPid(targetUid)!==pid)throw new Error('Center for Weird Studies: el grupo no es tuyo');
    tgtW=ndW;tcW=card(ndW.cardId);
  }else{
    for(var rW=0;rW<pl.resources.length;rW++){
      if(pl.resources[rW].uid===targetUid){resIdxW=rW;tgtW=pl.resources[rW];tcW=card(tgtW.cardId);break;}
    }
    if(!tgtW)throw new Error('Center for Weird Studies: elige uno de tus Groups o Resources');
  }
  if(!tcW)throw new Error('Center for Weird Studies: el objetivo no tiene carta valida');
  if(tgtW.tokensAtTurnStart==null||(tgtW.tokens||0)>=tgtW.tokensAtTurnStart)
    throw new Error('Center for Weird Studies: el objetivo tiene que HABER USADO ya su accion este turno');
  if(typeof plotHandIdx!=='number'||pl.hand.indexOf(plotHandIdx)<0)
    throw new Error('Center for Weird Studies: elige la Plot card de tu mano que vas a descartar');
  var pcW=card(plotHandIdx);
  if(!pcW||pcW.type!=='plot')
    throw new Error('Center for Weird Studies: tienes que descartar una Plot card');
  /* P1-165: discardPlot NO saca la carta de la mano (playPlot lo hace aparte);
   * sin removeFromHand la Plot quedaba en la mano Y en el descarte. */
  removeFromHand(pl,plotHandIdx);
  discardPlot(plotHandIdx,pid);
  pl.flags.cwsRefuelUsed=true;
  tgtW.tokens=(tgtW.tokens||0)+1;
  log((cws.cardId!=null?card(cws.cardId).name:'Center for Weird Studies')+': '+pcW.name+' descartada — '+tcW.name+' recibe una ficha de accion extra');
  return publicState();
};

/* P1-033 (L4) - El inverso de giveResourceTo: un Resource vuelve a la MANO
 * del rival que lo entrega, no a su lista de Resources. Lo necesita el modo
 * "put one Gadget Resource back in his hand" de 270 Gremlins. No existe el
 * filtro por subtipo porque el mazo no clasifica los Resources: 34 de 35
 * tienen subtype null, asi que un filtro gadget haria el modo INJUGABLE. */
E.takeResourceToHand=function(fromPid,resUid,toPid){
  var fp=S.players[fromPid]; if(!fp)throw new Error('Ese jugador no existe');
  var k=-1;
  for(var i=0;i<fp.resources.length;i++){ if(fp.resources[i].uid===resUid){ k=i; break; } }
  if(k<0)throw new Error('Ese Resource no pertenece a ese jugador');
  var res=fp.resources.splice(k,1)[0];
  S.players[toPid].hand.push(res.cardId);
  log(card(res.cardId).name+' vuelve a la mano de '+S.players[toPid].name);
  return publicState();
};
E.giveResourceTo=function(ownerPid,toPid,resUid){
  var pl=S.players[ownerPid];
  var r=pl.resources.filter(function(x){return x.uid===resUid;})[0];
  if(!r)throw new Error('Recurso inexistente');
  pl.resources.splice(pl.resources.indexOf(r),1);
  S.players[toPid].resources.push({uid:r.uid,cardId:r.cardId,linkedTo:S.players[toPid].illumId,tokens:r.tokens});
  log(S.players[ownerPid].name+' regala un recurso a '+S.players[toPid].name);
  return publicState();
};

/* ================= end of turn & victory ================= */


/* L33 — 148 Texas: esconde una Plot (no Goal) bajo el grupo; sale del limite de
   mano y no puede ser expuesta. Se puede canjear por otra en el turno propio.
   Si Texas cae, la Plot se pierde (destroyGroup). "only for something involving
   Texas" es de juicio del jugador: el motor no la restringe. */
E.texasCache=function(pid,texasUid,plotHandIdx){
  requireOwnMain(pid);
  var plT=S.players[pid];
  var ndT=findNode(texasUid);
  if(!ndT||findOwnerPid(texasUid)!==pid)throw new Error('Texas no es tuyo');
  var ccT=card(ndT.cardId);
  if(!ccT||!ccT.effect||ccT.effect.kind!=='plot_cache')throw new Error('Ese grupo no esconde Plots');
  if(ndT.cachedPlot!=null)throw new Error('Texas ya esconde una Plot (canjeala con E.texasUnstash)');
  var pcT=card(plotHandIdx);
  if(!pcT||pcT.type!=='plot')throw new Error('No es una Plot card');
  if(pcT.subtype==='goal')throw new Error('No puedes esconder una Goal');
  if(plT.hand.indexOf(plotHandIdx)<0)throw new Error('Esa Plot no esta en tu mano');
  removeFromHand(plT,plotHandIdx);
  ndT.cachedPlot=plotHandIdx;
  log(plT.name+' esconde una Plot bajo '+ccT.name);
  return publicState();
};
E.texasUnstash=function(pid,texasUid){
  requireOwnMain(pid);
  var plU=S.players[pid];
  var ndU=findNode(texasUid);
  if(!ndU||findOwnerPid(texasUid)!==pid)throw new Error('Texas no es tuyo');
  if(ndU.cachedPlot==null)throw new Error('Texas no esconde ninguna Plot');
  plU.hand.push(ndU.cachedPlot);
  log(plU.name+' recupera la Plot escondida bajo Texas');
  ndU.cachedPlot=null;
  return publicState();
};
/* L33 — quita un Resource del juego (Counterspell). Limpia lo que dejo en el
   nodo anfitrion: linkMul/burstMul y el bono de Hidden City. */
function removeResUid(uid){
  S.players.forEach(function(qr){
    for(var ir=qr.resources.length-1;ir>=0;ir--){
      if(qr.resources[ir].uid===uid){
        var crD=card(qr.resources[ir].cardId);
        var hostU=qr.resources[ir].linkedTo;
        S.groupDiscard.push(qr.resources[ir].cardId);
        qr.resources.splice(ir,1);
        var hn=hostU?findNode(hostU):null;
        if(hn){hn.linkMul=null;hn.burstMul=null;if(hn.powerMods)hn.powerMods=hn.powerMods.filter(function(pm){return pm.name!=='Hidden City';});}
        log((crD?crD.name:'Recurso')+' sale del juego');
        return;
      }
    }
  });
}/* ===== L34 — familia ataque: acciones y ventanas ===== */
/* Clone Arrangers: "As its action, this group may restore to life any just-killed
 * Personality card. Other groups cannot interfere in any way. The restored
 * Personality may be placed on any open control arrow of any of your groups.
 * If you control the Clone Arrangers, you automatically control the new card.
 * The original Personality no longer counts as destroyed for the goals of
 * whoever killed it." */
E.cloneRevive=function(pid,cloneUid,deadIdx,parentUid){
  var ndC=findNode(cloneUid);
  if(!ndC||findOwnerPid(cloneUid)!==pid)throw new Error('Clone Arrangers: el grupo no es tuyo');
  var ccC=card(ndC.cardId);
  if(!(ccC&&ccC.effect&&ccC.effect.kind==='clone_revive'))throw new Error('Clone Arrangers: ese grupo no es el Clone Arrangers');
  if(typeof deadIdx!=='number')throw new Error('Clone Arrangers: indica el indice de catalogo de la Personality (deadIdx)');
  var deadC=card(deadIdx);
  if(!deadC||deadC.subtype!=='personality')throw new Error('Clone Arrangers: la carta no es una Personality');
  if(S.goneForever&&S.goneForever.indexOf(deadIdx)>=0)throw new Error('Clone Arrangers: esa Personality se fue para siempre ("And STAY Dead!")');
  /* L38 — 414 Bimbo at Eleven: "he cannot be returned to play by any means". */
  if(S.disgraced&&S.disgraced.indexOf(deadIdx)>=0)throw new Error('Clone Arrangers: esa Personality esta permanentemente DESHONRADA (Bimbo at Eleven)');
  var killer=-1,list=null,li=-1;
  for(var q=0;q<S.players.length;q++){
    var aa=(S.players[q].assassinatedBy||[]);var ix=aa.indexOf(deadIdx);
    if(ix>=0){killer=q;list=aa;li=ix;break;}
    var dd=(S.players[q].destroyedByMe||[]);var jx=dd.indexOf(deadIdx);
    if(jx>=0){killer=q;list=dd;li=jx;break;}
  }
  if(killer<0)throw new Error('Clone Arrangers: esa Personality no esta muerta ("just-killed")');
  if(!(ndC.tokens>=1)||noTokensFlag(ndC))throw new Error('Clone Arrangers: sin Action token');
  var par=findNode(parentUid);
  if(!par||findOwnerPid(parentUid)!==pid)throw new Error('Clone Arrangers: elige una flecha de control de tus grupos (parentUid)');
  spendGroupToken(pid,cloneUid);
  list.splice(li,1);
  var nnC={uid:'n'+(S.uidCounter++),cardId:deadIdx,children:[],tokens:1};
  par.children.push(nnC);
  S.players[pid].hadPuppet=true;
  log('Clone Arrangers: '+deadC.name+' vuelve a la vida bajo '+card(par.cardId).name+' — el asesino deja de contarla como destruida');
  var out=publicState();
  out.lastResult={ok:true,card:ccC.name,kind:'clone_revive',revived:deadC.name};
  return out;
};
/* Hammer of Thor: "Its action can be used to increase the Power of any Government
 * or Violent group by 2, either to make any attack or to defend against an Attack
 * to Destroy." Una vez por turno (token del Resource, regla generica /action/). */
E.thorBoost=function(pid,resUid){
  if(!S.attack||S.attack.resolved)throw new Error('Hammer of Thor: no hay un ataque en curso');
  var A=S.attack;
  var entry=null;var rr=S.players[pid].resources||[];
  for(var q=0;q<rr.length;q++)if(rr[q].uid===resUid){entry=rr[q];break;}
  if(!entry)throw new Error('Hammer of Thor: no tienes ese Resource');
  var rc=card(entry.cardId);
  if(!(rc&&rc.effect&&rc.effect.kind==='thor_boost'))throw new Error('Hammer of Thor: no es el artefacto');
  if(!(entry.tokens>=1))throw new Error('Hammer of Thor: sin Action token este turno');
  var side=(A.pid===pid)?'att':'def';
  if(side==='def'&&A.type!=='destroy')throw new Error('Hammer of Thor: solo defiende contra un Attack to Destroy');
  var hostUid=(side==='att')?A.attackerUid:A.targetUid;
  var hn=findNode(hostUid);
  var hc=hn?card(hn.cardId):null;
  if(!hn||!hc)throw new Error('Hammer of Thor: el grupo a reforzar ya no existe');
  if(!nodeAligns(hn,hc).some(function(a){return a==='government'||a==='violent';}))throw new Error('Hammer of Thor: el grupo debe ser Government o Violent');
  entry.tokens--;
  A.boosts.push({name:'Hammer of Thor',v:(side==='att')?2:-2});
  log('Hammer of Thor: '+(side==='att'?'+2 al ataque de ':'-2 al ataque contra ')+hc.name);
  var out=publicState();
  out.lastResult={ok:true,card:rc.name,kind:'thor_boost',side:side};
  return out;
};
/* Rogue Boomer (una vez): "+10 to any attempt to destroy any Place... but must
 * then be discarded." El uso de Disaster queda declarado (los Disasters no
 * crean S.attack). */
E.rogueBoom=function(pid,resUid){
  if(!S.attack||S.attack.resolved)throw new Error('Rogue Boomer: no hay un ataque en curso');
  var A=S.attack;
  if(A.pid!==pid)throw new Error('Rogue Boomer: solo en tu propio ataque');
  if(A.type!=='destroy')throw new Error('Rogue Boomer: solo para un Attack to Destroy');
  var tn=findNode(A.targetUid);
  var tc=tn?card(tn.cardId):null;
  if(!tc||tc.subtype!=='place')throw new Error('Rogue Boomer: solo contra un Place');
  var entry=null;var rr=S.players[pid].resources||[];
  for(var q=0;q<rr.length;q++)if(rr[q].uid===resUid){entry=rr[q];break;}
  if(!entry)throw new Error('Rogue Boomer: no tienes ese Resource');
  var rc=card(entry.cardId);
  if(!(rc&&rc.effect&&rc.effect.kind==='rogue_boost'))throw new Error('Rogue Boomer: no es el boomer');
  A.boosts.push({name:'Rogue Boomer',v:10});
  removeResUid(resUid);
  log('Rogue Boomer: +10 al ataque contra '+tc.name+' — el submarino se entrega y se descarta');
  var out=publicState();
  out.lastResult={ok:true,card:rc.name,kind:'rogue_boost',bonus:10};
  return out;
};
/* Death Mask: "That group can now use its action to enter any attack after the
 * dice are rolled (if it could have entered normally, that is). If its Power is
 * enough to change the result, that's what happens." */
E.maskJoin=function(pid){
  if(!S.pendingMask)throw new Error('Death Mask: no hay decision pendiente');
  var M=S.pendingMask;
  if(pid!==M.byPid)throw new Error('Death Mask: la decision es de '+S.players[M.byPid].name);
  var entry=null;var rr=S.players[pid].resources||[];
  for(var q=0;q<rr.length;q++){var cc=card(rr[q].cardId);if(cc&&cc.effect&&cc.effect.kind==='mask_join'){entry=rr[q];break;}}
  if(!entry)throw new Error('Death Mask: ya no tienes el Resource');
  var hn=findNode(entry.linkedTo);
  if(!hn||findOwnerPid(hn.uid)!==pid)throw new Error('Death Mask: el grupo Magic ya no esta en juego');
  if(!(hn.tokens>=1)||noTokensFlag(hn))throw new Error('Death Mask: el grupo Magic sin Action token');
  var pw=curPower(hn);
  if(pw<=0)throw new Error('Death Mask: el grupo Magic no tiene Poder');
  var AL=S.attack;
  if(!AL)throw new Error('Death Mask: el ataque ya no existe');
  var side=(AL.pid===pid)?'att':'def';
  var nt=M.total+(side==='att'?pw:-pw);
  var roll=M.roll;
  var result;
  if(roll===11||roll===12)result='FALLO automático (11-12 siempre fallan)';
  else if(roll<=nt)result='ÉXITO';
  else result='fallo';
  spendGroupToken(pid,hn.uid);
  S.pendingMask=null;
  log('Death Mask: el grupo Magic entra tras los dados (Poder '+pw+' al lado '+(side==='att'?'atacante':'defensor')+') — nuevo total '+nt+': '+result);
  if(AL)applyAttackResult(AL,M.det,result);
  return publicState();
};
E.maskPass=function(pid){
  if(!S.pendingMask)throw new Error('Death Mask: no hay decision pendiente');
  var M=S.pendingMask;
  S.pendingMask=null;
  var result=(M.roll===11||M.roll===12)?'FALLO automático (11-12 siempre fallan)':(M.roll<=M.total?'ÉXITO':'fallo');
  var AL=S.attack;
  log('Death Mask: el grupo Magic no entra; el resultado queda como estaba');
  if(AL)applyAttackResult(AL,M.det,result);
  return publicState();
};
/* Read My Lips: "Play this card after a successful Attack to Control or Destroy
 * any of your Personalities, except for an Assassination. The attack becomes a
 * failure." La ventana la abre settle; aqui se consume o se pasa. */
E.resolveLips=function(pid,use){
  if(!S.pendingLips)throw new Error('Read My Lips: no hay decision pendiente');
  var L=S.pendingLips;
  if(pid!==L.byPid)throw new Error('Read My Lips: la decision es de '+S.players[L.byPid].name);
  var plL=S.players[pid];
  if(use){
    var hiL=-1;
    for(var q=0;q<plL.hand.length;q++){var ccL=card(plL.hand[q]);if(ccL&&ccL.effect&&ccL.effect.kind==='lips_undo'){hiL=q;break;}}
    if(hiL<0)throw new Error('Read My Lips: ya no tienes la carta en la mano');
    var ciL=plL.hand.splice(hiL,1)[0];
    discardPlot(ciL,pid);
    log('Read My Lips: '+plL.name+' anula el ataque de '+L.attackerName+' contra '+L.targetName+' — "The attack becomes a failure."');
    S.pendingLips=null;
    var AL=S.attack;
    if(AL)applyAttackResult(AL,L.det,'FALLO (Read My Lips)');
    return publicState();
  }
  S.pendingLips=null;
  log('Read My Lips: '+plL.name+' deja pasar el ataque');
  var AL2=S.attack;
  if(AL2)applyAttackResult(AL2,L.det,'ÉXITO');
  return publicState();
};
/* L37 — 404 Cover-Up: resolucion de la ventana (patron resolveLips, P1-165). */
E.resolveCoverup=function(pid,use){
  var L=S.pendingCoverup;
  if(!L)throw new Error('No hay ventana de Cover-Up abierta');
  if(pid!==L.byPid)throw new Error('Cover-Up: la ventana es de '+S.players[L.byPid].name);
  if(use){
    var plC=S.players[pid],ciC=null;
    for(var iC=0;iC<plC.hand.length;iC++){var hcC=card(plC.hand[iC]);if(hcC&&hcC.effect&&hcC.effect.kind==='coverup_react'){ciC=plC.hand[iC];break;}}
    if(ciC===null)throw new Error('Cover-Up: ya no tienes la carta en la mano');
    /* coste: accion de OTRO grupo Secret tuyo (auto-pick, declarado) */
    var payC=null;
    walk(plC.structure,function(nC37){
      if(payC||nC37.uid===S.attack.targetUid)return;
      var ncC37=card(nC37.cardId);
      if(ncC37&&hasAttr(ncC37,'secret',nC37)&&(nC37.tokens||0)>=1)payC=nC37;
    });
    if(!payC)throw new Error('Cover-Up: requiere la accion de otro grupo Secret tuyo');
    spendGroupToken(pid,payC.uid);
    plC.hand.splice(plC.hand.indexOf(ciC),1);
    S.plotDiscard.push(ciC);
    log('Cover-Up: '+S.players[pid].name+' usa la carta (accion de '+card(payC.cardId).name+'): el ataque contra '+L.targetName+' se convierte en FALLO');
    S.pendingCoverup=null;
    return applyAttackResult(S.attack,L.det,'FALLO (Cover-Up)');
  }
  S.pendingCoverup=null;
  log('Cover-Up: '+S.players[pid].name+' deja pasar el ataque');
  return applyAttackResult(S.attack,L.det,'ÉXITO');
};
/* L37 — 392 Immortality Serum: robar una Personality recien jugada (ventana
   autoTakeover de L32 Power Grab / takeovers automaticos). */
E.useSerum=function(pid,opts){
  opts=opts||{};
  var R=findResourceEntry(opts.resourceUid);
  if(!R||R.pid!==pid)throw new Error('Resource no encontrado o no es tuyo');
  var re=R.entry,rc=card(re.cardId);
  if(!rc||!rc.effect||rc.effect.kind!=='serum_link')throw new Error('Ese Resource no es Immortality Serum');
  if(re.linkedTo!==S.players[pid].illumId)throw new Error('Immortality Serum: ya esta enlazada (solo una vez)');
  if(!S.pendingEvent||S.pendingEvent.kind!=='autoTakeover'||!S.pendingEvent.data||!S.pendingEvent.data.nodeUid)throw new Error('Immortality Serum: solo sirve en la ventana de una Personality recien jugada');
  var ndS=findNode(S.pendingEvent.data.nodeUid);
  if(!ndS)throw new Error('Immortality Serum: la Personality ya no existe');
  var cS=card(ndS.cardId);
  if(!cS||cS.subtype!=='personality')throw new Error('Immortality Serum: el objetivo debe ser una Personality');
  if(findOwnerPid(ndS.uid)===pid)throw new Error('Immortality Serum: no puedes robarte una Personality tuya');
  var oS=findOwnerPid(ndS.uid);
  var parS=findNodeThatHas(S.players[oS].structure,ndS.uid);
  detach(parS,ndS.uid);
  ndS.tokens=1;
  placeCapturedSubtree(pid,ndS);
  re.linkedTo=ndS.uid;
  ndS.serumImmortal=true;
  S.pendingEvent=null;
  log('Immortality Serum: '+S.players[pid].name+' toma el control de '+cS.name+' sin tirar dados — ya no puede morir');
  return {ok:true,stolen:cS.name};
};
/* L37 — 388 Ark of the Covenant: cambiar el nombre de la nota (tu turno). */
E.changeArk=function(pid,opts){
  opts=opts||{};
  var R=findResourceEntry(opts.resourceUid);
  if(!R||R.pid!==pid)throw new Error('Resource no encontrado o no es tuyo');
  var re=R.entry,rc=card(re.cardId);
  if(!rc||!rc.effect||rc.effect.kind!=='ark_note')throw new Error('Ese Resource no es Ark of the Covenant');
  if(!opts.newUid||findOwnerPid(opts.newUid)!==pid)throw new Error('Ark of the Covenant: la nota debe cubrir un grupo tuyo');
  var ndA=findNode(opts.newUid);
  if(!ndA)throw new Error('Ark of the Covenant: grupo inexistente');
  re.linkedTo=opts.newUid;
  log('Ark of the Covenant: la nota ahora cubre a '+card(ndA.cardId).name);
  return {ok:true};
};
/* L37 — 388 Ark of the Covenant: penalizacion al Illuminati destructor. */
E.resolveArkPenalty=function(pid,uid){
  if(!S.arkPenalty||S.arkPenalty.pid!==pid)throw new Error('No hay penalizacion del Ark pendiente para ti');
  if(!uid||findOwnerPid(uid)!==pid)throw new Error('Ark of the Covenant: elige un grupo TUYO para perder');
  if(uid===S.players[pid].illumId)throw new Error('Ark of the Covenant: no puedes perder tu Illuminati');
  S.arkPenalty=null;
  log('Ark of the Covenant: '+S.players[pid].name+' pierde '+card(findNode(uid).cardId).name);
  return destroyGroup(pid,uid,{noCountAsDestroyed:true});
};
E.endTurn=function(opts){
  opts=opts||{};
  if(S.phase==='gameover')return publicState();
  if(S.phase!=='main')throw new Error('No se puede terminar un turno fuera de la fase principal');
  if(S.turnCompleted)throw new Error('Este turno ya fue terminado');
  if(S.attack)throw new Error('No se puede terminar el turno con un ataque sin resolver');
  /* L8b: una eleccion de robo pendiente (233/367) tiene las cartas YA SACADAS del
   * mazo. Si el turno terminara con la ventana abierta, el beginTurn del rival
   * repartiria sobre un mazo racionado y la eleccion se resolveria contra un mazo
   * que ya no es el que se miro. Se cierra antes que nada. */
  if(S.pendingDraw)throw new Error('No se puede terminar el turno sin resolver tu eleccion de robo');
  /* L9 / 332 — la accion del Gadget sigue ABIERTA y su token de accion NO se ha
   * gastado todavia. Terminar el turno aqui dejaria la ventana colgada para el
   * rival, que no es el dueno. Se cierra antes que nada. */
  if(S.pendingAlignEdit)throw new Error('No se puede terminar el turno sin resolver la accion de tu Gadget');
  if(S.pendingResDestroy)throw new Error('No se puede terminar el turno sin resolver la accion de tu Resource');
  /* L31 — LYHF: la pelea tiene las dos cartas YA SACADAS de la mano del rival.
   * Terminar el turno aqui dejaria la eleccion colgada al siguiente jugador. */
  if(S.pendingLyhf)throw new Error('No se puede terminar el turno sin resolver la pelea instigada');
  if(S.pendingLips)throw new Error('Read My Lips: primero resuelve la decision pendiente (E.resolveLips)');
  if(S.pendingMask)throw new Error('Death Mask: primero resuelve la decision pendiente (E.maskJoin/E.maskPass)');
  /* Fase 3 — las ventanas de RODADERO/SUCESO/ESPIONAJE/NEGACION/COVER-UP no
   * cruzan el borde de turno: su respondedor puede no ser el proximo jugador,
   * y una ventana que viaja al turno ajeno es una reaccion robada (o un
   * atasco). `driveWindow`/`resumeFromWindow` (app.js) y `settleWindows`
   * (ai.js) las aplican antes; esta guarda es la ultima puerta, con el patron
   * L8b: convertir el atasco silencioso en un mensaje. */
  if(S.pendingRoll)throw new Error('No se puede terminar el turno sin aplicar la ventana de rodadero');
  if(S.pendingEvent)throw new Error('No se puede terminar el turno sin aplicar la ventana de suceso');
  if(S.pendingPeek)throw new Error('No se puede terminar el turno sin resolver el espionaje');
  if(S.pendingNegation)throw new Error('No se puede terminar el turno sin resolver la negacion');
  if(S.pendingCoverup)throw new Error('No se puede terminar el turno sin resolver Cover-Up');
  var pid=S.currentPid;
  var pl=S.players[pid];
  if(!pl)throw new Error('No hay jugador activo');
  var plotsInHand=pl.hand.filter(function(ix){return C.cards[ix].type==='plot';});
  var exposed=pl.exposedPlots||[];
  /* P1-009: el límite de Plots en mano depende de la facción — Gnomes of Zurich
     declara plotHandLimit:6 ("You may hold 6 Plot cards in your hand, rather
     than the usual 5"). */
  var plotLimit=plotHandLimitOf(pid);
  var excess=plotsInHand.length+(exposed?exposed.length:0)-plotLimit;
  /* Eleccion del jugador (rulebook 303-312: "must get rid of the excess" por
     jugar/regalar/descartar/devolver). `opts.discardPlots` trae los indices que
     eligio; se aplican primero y el resto se auto-descarta igual que antes. */
  if(excess>0 && Array.isArray(opts.discardPlots) && opts.discardPlots.length){
    for(var ci=0; ci<opts.discardPlots.length && excess>0; ci++){
      var cix=opts.discardPlots[ci];
      if(!C.cards[cix] || C.cards[cix].type!=='plot') continue;
      var hpos=pl.hand.indexOf(cix);
      if(hpos>=0){
        removeFromHand(pl,cix); discardPlot(cix,pid);
        log('Límite de mano: '+C.cards[cix].name+' descartada (elección) (máx '+plotLimit+' Plots)');
        excess--; continue;
      }
      var epos=pl.exposedPlots?pl.exposedPlots.indexOf(cix):-1;
      if(epos>=0){
        pl.exposedPlots.splice(epos,1); discardPlot(cix,pid);
        log('Límite de mano: '+C.cards[cix].name+' descartada (elección) (máx '+plotLimit+' Plots)');
        excess--;
      }
    }
    plotsInHand=pl.hand.filter(function(ix){return C.cards[ix].type==='plot';});
    exposed=pl.exposedPlots||[];
  }
  while(excess>0&&plotsInHand.length){
    var handIx=plotsInHand.shift();
    removeFromHand(pl,handIx);discardPlot(handIx,pid);
    log('Límite de mano: '+C.cards[handIx].name+' descartada (máx '+plotLimit+' Plots)');
    excess--;
  }
  while(excess>0&&pl.exposedPlots.length){
    var exposedIx=pl.exposedPlots.shift();
    discardPlot(exposedIx,pid);
    log('Límite de mano: '+C.cards[exposedIx].name+' descartada (máx '+plotLimit+' Plots)');
    excess--;
  }
  /* P1-010: "No player may have more than one Goal card in his hand" — 2 si
     Alternate Goals esta en mano. Se descarta el exceso antes de terminar el
     turno para que nunca exista un estado imposible al empezar el siguiente. */
  var gDropped=enforceGoalHandLimit(pl,'Límite de Goal cards: ');
  if(gDropped>0)log(pl.name+' tenía '+gDropped+' Goal cards de más al final de su turno');
  S.turnCompleted=true;  /* L33 — 377 Sucked Dry: la baja diferida tambien corre al cierre del turno
     (accion gastada sin ataque que se resuelva: defensa, apoyo, etc). */
  (function(){
    S.players.forEach(function(qe,qi){
      var gone=[];
      walk(qe.structure,function(ne){if(ne.cardId!=null&&ne.destroyAfterAction)gone.push(ne.uid);});
      gone.forEach(function(ue){var ne2=findNode(ue);if(ne2){ne2.destroyAfterAction=false;destroyGroup(qi,ue,{noCountAsDestroyed:true});}});
    });
  })();

  pl.turnsCompleted++;
  checkElimination();
  checkVictory();
  if(S.phase==='gameover')return publicState();
  /* L14 — 364: "After your turn is over, the turn passes back to the player whose turn
   * you interrupted (unless someone won)". Este bloque corre CUANDO el actor del turno
   * especial termina. Va DESPUES de checkVictory(), asi que "unless someone won" sale
   * gratis: si la partida termino, la linea de gameover ya ha vuelto con publicState().
   * El jugador interrumpido NO pasa por este endTurn (el que lo ejecuto fue el actor
   * del turno especial), asi que su contador NO se incrementa otra vez: su turno ya se
   * contabilizo cuando lo termino, antes de que se lo robaran. Y NO se abre ventana de
   * reaccion para el jugador siguiente, porque el turno no le toca todavia. */
  if(S.returnTurnTo!=null){
    var backToTC=S.returnTurnTo;
    S.returnTurnTo=null;
    if(!S.players[backToTC])return publicState();
    log('Seize the Time! ha pasado: vuelve el turno de '+S.players[backToTC].name);
    if(S.players[pid]&&S.players[pid].flags)S.players[pid].flags.noDrawTurn=false;
    S.phase='begin';
    E.beginTurn(backToTC);
    return publicState();
  }
  var next=(pid+1)%S.players.length;
  /* Un jugador eliminado no vuelve a tener turno: se salta en la rotacion. */
  for(var sk=0;sk<S.players.length&&S.players[next].eliminated;sk++) next=(next+1)%S.players.length;
  /* L8c — 405 Unlucky 13: "Play this card on a rival at the very beginning of his
   * turn." La ventana se abre AQUI, entre endTurn y beginTurn: es el unico punto
   * donde "muy al principio del turno" es observable ANTES de que el autoDraw de
   * Network corra (un bloqueo dentro de beginTurn llegaria tarde: P1-048). Solo se
   * abre si un HUMANO distinto del jugador del turno tiene 405 en mano; si nadie
   * puede reaccionar, beginTurn corre sincrono como siempre (blast radius cero:
   * las partidas sin 405 nunca ven la ventana). El primer turno del juego no abre
   * ventana (startGame no es punto de reaccion, regla 10). */
  /* L8c/L14 — 405 Unlucky 13 y 364 Seize the Time!: las dos se juegan "al
   * comienzo del turno de un rival", o sea en ESTE punto exacto, entre endTurn y
   * beginTurn: es el unico sitio donde "muy al principio del turno" es observable
   * ANTES de que corra el autoDraw de Network (un bloqueo dentro de beginTurn
   * llegaria tarde: P1-048). Solo se abre si un HUMANO distinto del jugador del
   * turno tiene UNA DE LAS DOS en mano; si nadie puede reaccionar, beginTurn corre
   * sincrono como siempre (blast radius cero: las partidas sin esas cartas nunca
   * ven la ventana). El primer turno del juego no abre ventana (startGame no es
   * punto de reaccion, regla 10).
   *
   * P1-098: antes solo se miraba 'unlucky13'. Con solo 364 en mano la ventana NO
   * se abria, y como su timing ES la ventana, la carta era literalmente
   * INJUGABLE — el mismo genero de fallo que P1-075 (ruta que el jugador no puede
   * alcanzar) y que P1-085. Por eso el mismo bucle mira las dos. */
  var tsHolder=-1;
  for(var tsq=0;tsq<S.players.length;tsq++){
    var tsp=S.players[tsq];
    if(!tsp.human||tsq===next)continue;
    if(tsp.hand.some(function(tshx){var tsc=C.cards[tshx];return tsc&&(tsc.id==='unlucky13'||tsc.id==='seizethetime'||tsc.id==='senateinvestigatingcommittee');})){tsHolder=tsq;break;}
  }
  if(tsHolder>=0){
    S.pendingTurnStart={forPid:next};
    S.currentPid=next;
    S.phase='begin';
    log('Comienzo del turno de '+S.players[next].name+': los rivales pueden reaccionar');
    return publicState();
  }
  S.phase='begin';
  E.beginTurn(next);
  return publicState();
};

/* P1-008: goalMetFor() evaluaba los goals contra el `effect.code` y con umbrales
   escritos a mano (8, 30), ignorando por completo el objeto `goal` que trae cada
   carta en cards.js. Ahora la evaluación se deduce del dato: power_total,
   destroy_reduce, peaceful_power_in_play, goal_cards y basic con double
   (align/attr/powerAtLeast) + magicResourceCountsAsGroup. */
function goalMetFor(p){
  var pl=S.players[p];var ic=illuCard(p);
  if(!ic)return {met:false};
  var g=ic.goal||{type:'basic'};
  /* elimination win */
  var rivalsAlive=S.players.some(function(o,i){return i!==p&&!o.eliminated;});
  if(!rivalsAlive)return {met:true,how:'Todos los rivales eliminados'};

  /* --- metas especializadas declaradas en el dato --- */
  if(g.type==='destroy_reduce'){
    var needD=g.winAt||8;
    if(pl.destroyedByMe.length>=needD)
      return {met:true,how:ic.name+': '+pl.destroyedByMe.length+' grupos destruidos (meta '+needD+')'};
    /* si no, cae a la meta básica con meta reducida por cada destrucción */
  }else
  if(g.type==='peaceful_power_in_play'){
    var pp=sumPeacefulPower(pl),needP=g.total||30;
    if(pp>=needP)return {met:true,how:ic.name+': poder pacífico en juego '+pp+'/'+needP};
    return {met:false,count:pp,goal:needP};
  }else
  if(g.type==='goal_cards'){
    /* P1-010: la meta ya NO se cumple solo por tener cartas Goal en mano. Las
       reglas dicen que la Goal card se REVELA al declarar victoria y que el
       intento puede fallar (si falla vuelve a la mano, expuesta). Ganar exige
       E.declareGoalVictory(pid,handIdx), que valida el objetivo de la carta. */
    var held=goalCardsIn(pl).length;
    var ufoMax=g.max||3;
    return {met:false,count:held,goal:ufoMax,countLabel:held+'/'+ufoMax,
            howToWin:'Revela una carta Goal con E.declareGoalVictory'};
  }else
  if(g.type==='power_total'){
    var tot=sumTotalPower(pl),needT=g.total||0,missing=[];
    if(g.needEachAlign){var set=alignsCovered(pl);missing=CANON_ALIGNMENTS.filter(function(a){return !set[a];});}
    if(tot>=needT&&missing.length===0)
      return {met:true,how:ic.name+': poder total '+tot+'/'+needT+(g.needEachAlign?' con todas las ideologías cubiertas':'')};
    return {met:false,count:tot,goal:needT,missingAlignments:missing};
  }

  /* --- meta básica (12 grupos) con el doble declarado en el dato --- */
  var doubles={},doubledNames=[],count=0;
  walk(pl.structure,function(nd){
    /* P1-011: ESTE recorrido es el que decide de verdad la victoria (basicWithDouble
       sólo lo usan las 2 cartas Goal que lo invocan). Estaba duplicando la regla a
       mano y por eso se le escapó el `devastated`: un grupo devastado seguía
       contando para la meta. Se usa countsForGoals() para que la regla viva en un
       solo sitio. */
    if(!countsForGoals(nd))return;
    var c=card(nd.cardId);count++;
    if(doubleQualifies(nd,c,g.double)&&Object.keys(doubles).length<3&&!doubles[c.id]){
      doubles[c.id]=true;count++;doubledNames.push(c.name);
    }
  });
  var magicGroups=g.magicResourceCountsAsGroup?magicResourceGroups(pl):0;
  count+=magicGroups;
  var goal=effectiveGoalCount(p);
  if(count>=goal)
    return {met:true,how:ic.name+': meta cumplida ('+count+'/'+goal+(doubledNames.length?' con dobles: '+doubledNames.join(', '):'')+(magicGroups?' + '+magicGroups+' recurso(s) Mágico(s)':'')+')'};
  return {met:false,count:count,goal:goal};
}

function checkVictory(){
  if(S.phase==='gameover')return;
  /* "Eliminar a todos los rivales = victoria inmediata" (SPEC-RULES §6). Antes
     NO existia: si el rival eliminado era el ultimo, la partida seguia sin
     ganador hasta que alguien cumpliera una meta. */
  var alive=[];
  for(var pe=0;pe<S.players.length;pe++) if(!S.players[pe].eliminated) alive.push(pe);
  if(alive.length===1){
    S.winner={pids:[alive[0]],how:'victoria por eliminacion de los rivales',name:S.players[alive[0]].name};
    S.phase='gameover';
    log('¡VICTORIA de '+S.players[alive[0]].name+'! '+S.winner.how);
    return;
  }
  if(S.turn<S.players.length+1)return; /* no wins during the first round */
  var met=[];
  for(var p=0;p<S.players.length;p++){
    if(S.players[p].eliminated)continue;
    var g=goalMetFor(p);
    if(g.met)met.push({pid:p,name:S.players[p].name,how:g.how});
  }
  if(met.length===1){
    S.winner={pids:[met[0].pid],how:met[0].how,name:met[0].name};
    S.phase='gameover';
    log('¡VICTORIA de '+met[0].name+'! '+met[0].how);
  }else if(met.length>1){
    /* shared victory unless same Illuminati */
    var illSet={};met.forEach(function(m){var c=illuCard(m.pid);illSet[c.id]=1;});
    var shared=Object.keys(illSet).length>1;
    S.winner={pids:shared?met.map(function(m){return m.pid;}):null,
              how:'Victoria compartida: '+met.map(function(m){return m.name;}).join(' + ')};
    if(shared){S.phase='gameover';log('¡'+S.winner.how+'!');}
    else{log('Mismas facciones Illuminati anulan victoria compartida — sigue el juego');}
  }else{
    log('Fin de turno. Nadie cumple meta aún.');
  }
}
E.checkVictory=function(){checkVictory();return publicState();};
E.goalStatus=function(p){return goalMetFor(p);};
/* L18: sonda del CONTADOR de flechas de control. La regresion de 298/299 afirma
 * esto y no una linea de log: el plan del lote exige probar por contador. */

/* ------------------------------------------------------------------ *
 * L22 — resolucion de la ventana de NEGACION.
 *   action 'pass'   : nadie la niega -> la Plot se juega de verdad (se re-invoca
 *                     E.playPlot con noNegWindow, asi que su efecto y su coste
 *                     se aplican ahora y la cola P1-012 le saca la carta de la mano).
 *   action 'negate' : un rival la niega -> paga su coste, AMBAS cartas se
 *                     descartan y la Plot anulada no ha aplicado nada.
 * Devuelve publicState() con lastPlotResult, igual que el resto de las APIs.
 * ------------------------------------------------------------------ */
E.resolvePendingNegation=function(action,rpid,cardIdx){
  var P=S.pendingNegation;
  if(!P)throw new Error('No hay ninguna Plot esperando posible negacion');
  if(action==='pass'){
    S.pendingNegation=null;
    var o2={};
    for(var k2 in P.opts)o2[k2]=P.opts[k2];
    o2.noNegWindow=true;
    return E.playPlot(P.pid,P.handIdx,P.targetUid,o2);
  }
  if(action!=='negate')throw new Error('accion desconocida para resolver la negacion: '+action);
  if(rpid==null||rpid<0||!S.players[rpid])throw new Error('responding player invalido');
  if(rpid===P.pid)
    throw new Error('"'+card(cardIdx||P.handIdx).name+'": "immediately after any OTHER Plot card is played" — no puedes anular tu propia Plot');
  if(cardIdx==null)throw new Error('elige que carta de negacion juegas');
  var rP=S.players[rpid];
  if(rP.hand.indexOf(cardIdx)<0)throw new Error('La carta de negacion no esta en tu mano');
  var cN=card(cardIdx);
  if(!cN)throw new Error('Carta de negacion desconocida');
  var eN=cN.effect||{};
  var okN=negationAllowed(eN,rpid,P);
  if(!okN.ok)throw new Error(cN.name+': '+okN.why);
  /* COSTE: se paga DESPUES de validar todo (P1-033) y por el RESPONDIENTE. */
  var paidN=payNegationCost(rpid,eN,okN.via);
  /* Destino de la Plot anulada: descartada ("Both cards are discarded") o, para
     18 and a Half Minute Gap (L30), robada ("Instead, add it to your own hand!").
     La carta de negacion SIEMPRE se descarta. Cada carta, UNA vez. */
  var plP=S.players[P.pid];
  var hxP=plP.hand.indexOf(P.handIdx);
  if(hxP>=0)plP.hand.splice(hxP,1);
  var hxR=rP.hand.indexOf(cardIdx);
  if(hxR>=0)rP.hand.splice(hxR,1);
  S.pendingNegation=null;
  var stealN=!!eN.stealToHand;
  if(stealN){
    rP.hand.push(P.handIdx);
    log(cN.name+' de '+rP.name+' anula '+P.cardName+' de '+plP.name+' y se la queda: "'+'"That card has no effect. Instead, add it to your own hand!"'+'"');
  }else{
    discardPlot(P.handIdx,P.pid);
    log(cN.name+' de '+rP.name+' anula '+P.cardName+' de '+plP.name+': "'+'"That card has no effect. Both cards are discarded."'+'"');
  }
  discardPlot(cardIdx,rpid);
  var out=publicState();
  out.lastPlotResult={ok:true,negated:true,card:cN.name,kind:eN.kind,negatedCard:P.cardName,
    negator:rP.name,paid:paidN,stolen:stealN?card(P.handIdx).name:undefined};
  return out;
};
/* Sonda para la regresion y para la UI: el estado de la ventana de negacion. */
E.negationStatus=function(){
  var P=S.pendingNegation;
  if(!P)return null;
  return {cardName:P.cardName,cardKind:P.cardKind,byPid:P.pid,negators:P.negs.map(function(x){
    return {pid:x.pid,cardIdx:x.cardIdx,cardName:x.cardName,via:x.via};})};
};
E.arrowCount=function(uid){var n=findNode(uid);return n?outArrowsOf(n):null;};
/* P1-010: revelar una Goal card para declarar victoria. Las reglas la describen
   como REVELADA, no jugada: si el intento falla la carta vuelve a la mano y queda
   EXPUESTA (librarian_result.txt:2186). No consume la accion del turno porque es
   una declaracion de victoria, no un uso de carta. */
E.declareGoalVictory=function(pid,handIdx){
  if(S.phase==='gameover')return publicState();
  var pl=S.players[pid];if(!pl)throw new Error('No hay jugador');
  if(pl.hand.indexOf(handIdx)<0)throw new Error('No tienes esa carta en la mano');
  var c=C.cards[handIdx];
  if(!isGoalCardIdx(handIdx))
    throw new Error('"'+c.name+'" no es una Goal card (una Goal card es un Plot con efecto "goal")');
  var res=goalCardObjective(handIdx,pid);
  if(res.implemented===false)throw new Error(res.reason);
  removeFromHand(pl,handIdx);
  if(res.met){
    pl.exposedPlots.push(handIdx);
    S.winner={pids:[pid],how:'Goal card '+c.name+': '+(res.how||'objetivo cumplido'),name:pl.name};
    S.phase='gameover';
    log('¡VICTORIA de '+pl.name+'! Goal card revelada: '+c.name+' — '+(res.how||'objetivo cumplido'));
    return publicState();
  }
  pl.hand.push(handIdx);
  pl.goalCardsExposed=pl.goalCardsExposed||[];
  if(pl.goalCardsExposed.indexOf(c.id)<0)pl.goalCardsExposed.push(c.id);
  log(pl.name+' revela '+c.name+' pero el objetivo NO se cumple ('+(res.count||0)+'/'+(res.goal||0)+'); la carta vuelve a la mano expuesta');
  var out=publicState();
  out.lastGoalAttempt={card:c.name,met:false,count:res.count||0,goal:res.goal||0,exposed:true};
  return out;
};
E.illumDrawGroup=E.extraGroupDraw;
E.addAid=E.addSupport;
/* Sonda para que la IA pueda consultar si un objetivo de Goal card se cumple
   ANTES de revelarla (revelar una que no se cumple la deja expuesta). */
E.goalCardObjective=function(handIdx,pid){return goalCardObjective(handIdx,pid);};

window.Engine=E;
})();
