// gen_cards.js — Sisyphus self-build. Reads game/js/images.js manifest +
// research/cards_parsed.json (official SJG list) and emits game/js/cards.js.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = __dirname;
const ctx = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'game/js/images.js'), 'utf8'), ctx);
const manifest = ctx.window.INWO_IMAGE_FILES;
const ocrContext = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'game/js/cardtexts_data.js'), 'utf8'), ocrContext);
const OCR = ocrContext.window.INWO_OCR || {};
const parsedRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'research/cards_parsed.json'), 'utf8'));
const parsedArr = Array.isArray(parsedRaw) ? parsedRaw : (parsedRaw.cards || Object.values(parsedRaw)[0]);
const mergePath = path.join(ROOT, 'research/audit_reports/card_data_merge.json');
const mergeRaw = fs.existsSync(mergePath) ? JSON.parse(fs.readFileSync(mergePath, 'utf8')) : { cards: {} };
// SEGUNDA FUENTE DE ATRIBUTOS (P2-DATA-01): transcripción secundaria del
// documento archivado de Scribd. El OCR local no contiene las palabras de
// atributo en 52 cartas (p.ej. "Coastal" nunca aparece en el texto reconocido
// de Japan), así que el único camino para recuperar el vocabulario oficial es
// fusionar los atributos que sí trae esa fuente. Sigue el mismo patrón que
// card_data_merge.json: índice por nombre normalizado + unión, nunca reemplazo.
const scribdPath = path.join(ROOT, 'research/audit_reports/scribd_card_text.json');
const scribdRaw = fs.existsSync(scribdPath) ? JSON.parse(fs.readFileSync(scribdPath, 'utf8')) : { cards: [] };
const scribdArr = Array.isArray(scribdRaw) ? scribdRaw : (scribdRaw.cards || []);

const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const mergeCards = {};
for (const row of Object.values(mergeRaw.cards || {})) {
  if (!row || (!row.id && !row.name)) continue;
  const rowKey = norm(row.id || row.name);
  mergeCards[rowKey] = row;
  if (row.name) mergeCards[norm(row.name)] = row;
}
const scribdCards = {};
for (const row of scribdArr) {
  if (!row || !row.name) continue;
  scribdCards[norm(row.name)] = row;
}
// P1-030 - TERCERA FUENTE DE TEXTO (parche de datos, independiente del motor).
// El OCR local de esta baraja esta TRUNCADO a mitad de frase en 10 cartas, y lo
// que se pierde es justamente el numero: "Increase the Power of all Corporate
// groups by" se corta antes del "3". No es un fallo del OCR sino que la segunda
// fuente (scribd_card_text.json, 323 cartas) se construyo a partir de OTRO
// scraping y no contiene esas 10 cartas, aunque el texto completo si esta en
// disco, en research/scribd_inwo_cards_full.html.
//
// Ese HTML es un volcado del libro de reglas: cada carta es un parrafo
// "<p>NEW WORLD ORDER <Nombre> <sabores> <reglas></p>". Se parsea aqui para
// cerrar el hueco. Reglas de la fusion:
//   1. NUNCA se sobreescribe scribd_card_text.json, que es la fuente curada y
//      mas rica (trae power, resistance, alignments, attributes). Solo se anade
//      lo que falte.
//   2. El emparejamiento es por nombre normalizado (solo alfanumerico, sin
//      distincion de mayusculas ni de apostrofos), de modo que el HTML pueda
//      escribir "Dont Forget" donde la carta se llama "Don't Forget".
//   3. applySecondaryText sigue exigiendo que la fuente sea ESTRICTAMENTE mas
//      larga que el OCR, asi que una coincidencia mas corta no pisa nada.
const scribdHtmlPath = path.join(ROOT, 'research/scribd_inwo_cards_full.html');
if (fs.existsSync(scribdHtmlPath)) {
  const html = fs.readFileSync(scribdHtmlPath, 'utf8');
  // Nombres candidatos: la lista oficial de SJG, mas lo que ya aportan las otras
  // fuentes. Se ordenan por longitud descendente para que "Military Industrial
  // Complex" gane a un nombre mas corto que sea su prefijo.
  const namePool = new Set();
  for (const row of parsedArr) if (row && row.name) namePool.add(row.name);
  for (const row of Object.values(mergeRaw.cards || {})) if (row && row.name) namePool.add(row.name);
  for (const row of scribdArr) if (row && row.name) namePool.add(row.name);
  const cands = Array.from(namePool).filter(Boolean).sort((a, b) => b.length - a.length);
  const plain = h => String(h)
    .replace(/<h2[^>]*>[\s\S]*?<\/h2>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\f/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let recovered = 0;
  for (const block of html.match(/<p[^>]*>[\s\S]*?<\/p>/gi) || []) {
    if (block.indexOf('NEW WORLD ORDER') < 0) continue;
    let body = plain(block).replace(/^NEW WORLD ORDER\s*/i, '').trim();
    if (!body) continue;
    const nb = norm(body);
    for (const nm of cands) {
      const nn = norm(nm);
      if (!nn || nb.indexOf(nn) !== 0) continue;
      // nn es prefijo de nb: se avanza sobre el texto ORIGINAL mientras se
      // acumule exactamente nn.length caracteres normalizados, para obtener el
      // punto de corte real y no perder acentos ni signos.
      let acc = 0, cut = 0;
      while (cut < body.length && acc < nn.length) {
        if (/[a-z0-9]/i.test(body[cut])) acc++;
        cut++;
      }
      const rest = body.slice(cut).trim();
      if (!rest) continue;
      const key = norm(nm);
      if (scribdCards[key]) continue;   // la fuente JSON gana siempre
      scribdCards[key] = { id: key, name: nm, sourceText: rest, description: '', source: 'scribd_html' };
      recovered++;
      break;
    }
  }
  if (recovered) console.log('texto secundario recuperado del HTML de Scribd: ' + recovered);
}// name-key -> official type from SJG list
const offType = {};
for (const r of parsedArr) {
  if (!r || !r.name || !r.type) continue;
  const t = r.type;
  if (['Type', 't box'].includes(t)) continue;
  offType[norm(r.name.split('(')[0])] = t; // strip "(Limited)" style suffixes
}

// ---- Correcciones de datos verificadas contra la lista oficial y el escaneo ----
// 1) La lista ASCII de SJG trae la entrada de Xanadu corrupta ("Xanadu BOXES"), asi
//    que el mapa oficial no la resuelve y el generador caia al fallback de carpeta
//    (Plots/ -> plot). El escaneo y la lista oficial dicen Resource (carta "Unique").
// 2) Dos titulos del escaneo no coincidian con el nombre del fichero/manifest.
//    Se corrigen solo para mostrar; el id interno no cambia.
const TYPE_OVERRIDE = { xanadu: 'Res.' };
const NAME_FIX = { imposter: 'Impostor', ecoguerillas: 'Eco-Guerrillas' };

// ---- Verified stats (CMU Ralph game log cross-check) ----
const V = {
  'A.M.A.': [3,4,['peaceful','conservative','science']],
  'BATF': [3,2,['violent','government']],
  'Brazil': [5,3,['government','huge']],
  'CIA': [6,5,['government','violent']],
  'Canada': [3,4,['peaceful','liberal','government','huge']],
  'Congressional Wives': [4,4,['conservative','straight']],
  'England': [6,2,['government','huge']],
  'Finland': [6,5,['liberal','government','computer']],
  'France': [3,5,['liberal','government','huge']],
  'Fraternal Orders': [5,5,['conservative']],
  'Fred Birch Society': [4,4,['conservative','straight']],
  'Germany': [4,3,['conservative','government','huge']],
  'Hawaii': [0,2,[]],
  'Japan': [6,4,['peaceful','government','computer']],
  'Libertarians': [4,4,['fanatic']],
  'Local Police': [4,4,['straight','violent','conservative']],
  'Mossad': [2,1,['violent','government']],
  'NSA': [5,2,['government','computer']],
  'Nephews of God': [1,1,['conservative','fanatic']],
  'New York': [7,8,['government','violent','criminal']],
  'Nuclear Power Companies': [4,null,['conservative','corporate','science']],
  'Pentagon': [6,6,['government','violent','straight','conservative']],
  'Russia': [4,4,['violent','government','huge']],
  'Saddam Hussein': [5,4,['government','violent']],
  'Texas': [14,9,['government','violent','conservative','huge']],
  'Vatican City': [4,4,['peaceful','conservative']],
  'W.I.T.C.H.': [3,3,['weird','violent','fanatic','magic']],
  'Clone Arrangers': [6,2,['violent','criminal']],
  'Hackers': [3,2,['weird','fanatic']],
  'Society for Creative Anachronism': [1,null,['weird','liberal','violent','criminal']],
  'Autoduel Association': [1,null,['violent','weird']],
  'Wargamers': [1,null,['weird']],
  'Mafia': [6,null,['criminal','violent']],
};
const VERIFIED = {}; for (const k in V) VERIFIED[norm(k)] = V[k];

// ---- Illuminati (official B.4) ----
/* ---------------------------------------------------------------------------
   ILLUMINATI — Poder y metas leídos VERBATIM de las 18 cartas de
   `Illuminati/INWO - <Nombre> 1.png` (ver research/audit_reports/
   illuminati_transcription.json.md). La tabla anterior venía de un placeholder
   p=8 en 5 de 9 y de metas inventadas; las cartas mandan.

   Esquema de `e` (efecto en juego) y `g` (meta especial), que consumirá
   engine.js en la Fase 2:
     e.keepOnFailedControl  — si pierdes un Control contra un Grupo tuyo, no lo
                              pierdes: vuelve a tu mano.
     e.bonus                — {targetAlign|targetAttr|anyDestroy, control, destroy}
                              REGLA OFICIAL: "+N on any attempt" aplica solo a
                              TUS ataques, nunca al ayudar/oponer.
     e.privilegedPerTurn    — nº de ataques *privileged* por turno.
     e.organizeAtEndOfTurn — reorganizar la estructura libremente.
     e.plotHandLimit        — máximo de Plots en mano (5 por defecto).
     e.drawPlotAtStart      — Plots que robas al empezar el turno.
     e.drawPlotOnDestroy    — robar un Plot al destruir.
     e.defenseBonus         — {anyAttack:+N}EXTRA al defender.
     e.destroyOnly          — {aligns:[...], allowRivalIlluminati:bool}
                             NINGÚN otro Grupo puede ser destruido por ti.
     e.immuneToAligns       — estructura inmune a esos alineamientos.
     e.actionTokens         — tokens de acción por turno.
     e.tokensNotSameAttack  — los 2 tokens no pueden usarse en el mismo ataque.
     e.twice                — marca impresa «•TWICE•».
--------------------------------------------------------------------------- */
const ILL = {
  'Adepts of Hermes': {
    p:7, r:null,
    e:{kind:'illu_special',code:'adepts',
       keepOnFailedControl:true,
       bonus:{targetAttr:'magic',control:6,destroy:6}},
    g:{type:'basic',magicResourceCountsAsGroup:true},
    t:'If you fail an Attack to Control against a Group from your own hand, you do not lose the group . . . just return the card to your hand. The Adepts of Hermes have a +6 on any attempt to control or destroy a Magic group. GOAL: Each Magic Resource you control counts as one group toward the Basic Goal.'
  },
  'Bavarian Illuminati': {
    p:10, r:null,
    e:{kind:'illu_special',code:'bavarian',privilegedPerTurn:1},
    g:{type:'power_total',total:50},
    t:'Each turn, you may declare one of your attacks privileged. GOAL: Control a total Power of 50 or more, counting Bavaria\'s own Power.'
  },
  'Bermuda Triangle': {
    p:8, r:null,
    e:{kind:'illu_special',code:'bermuda',organizeAtEndOfTurn:true},
    g:{type:'power_total',total:35,needEachAlign:true},
    t:'You may reorganize your groups freely at the end of your turn. GOAL: Control a total Power of at least 35, counting Bermuda\'s own Power, and at least one group of each alignment. A group with more than one alignment counts for all its alignments.'
  },
  'Discordian Society': {
    p:7, r:null,
    e:{kind:'illu_special',code:'discordian',
       bonus:{targetAlign:'weird',control:4},
       immuneToAligns:['government','straight']},
    g:{type:'basic',double:{align:'weird',powerAtLeast:3}},
    t:'You have a +4 on any attempt to control Weird groups. Your power structure is immune to attacks from Government or Straight groups, and to all special abilities of these groups. GOAL: Any Weird group with a Power of 3 or more counts double toward your total number of groups controlled.'
  },
  'Gnomes of Zurich': {
    p:9, r:null,
    e:{kind:'illu_special',code:'gnomes',plotHandLimit:6},
    g:{type:'basic',double:{align:'corporate',attr:'bank',powerAtLeast:4}},
    /* UNLIMITED (Card Changes 1995): "ZURICH has lost its bonus to control
       Corporate groups." El +4 a controlar Corporate/Banks era Limited. */
    t:'You may hold 6 Plot cards in your hand, rather than the usual 5. GOAL: Any Corporate group or Bank with a Power of 4 or more counts double toward your total number of groups controlled.'
  },
  'Servants of Cthulhu': {
    p:9, r:null,
    e:{kind:'illu_special',code:'cthulhu',
       bonus:{anyDestroy:4,includesInstant:true},
       drawPlotOnDestroy:true},
    g:{type:'destroy_reduce',reducePerDestroy:1,winAt:8},
    t:'You have a +4 on any attempt to destroy, even with Disasters and Assassinations. Draw a Plot card whenever you destroy a group! GOAL: For every group you destroy, reduce by 1 the number of groups you need to control in order to win. You may also count rival Illuminati which you destroy by removing their last group. If you destroy 8 groups, you win, regardless of how many you control!'
  },
  'Shangri-La': {
    p:7, r:null,
    e:{kind:'illu_special',code:'shangrila',
       defenseBonus:{anyAttack:5},
       destroyOnly:{aligns:['violent'],allowRivalIlluminati:true}},
    g:{type:'peaceful_power_in_play',total:30,sharedVictory:true},
    t:'Any group in your Power Structure has an extra +5 to defend against any attack. You cannot destroy any groups except Violent ones and rival Illuminati. GOAL: Have Peaceful groups with a total Power of 30 in play, regardless of who controls them! If this happens, all Shangri-La players share the victory.'
  },
  'The Network': {
    p:8, r:null,
    e:{kind:'illu_special',code:'network',drawPlotAtStart:2},
    g:{type:'basic',double:{attr:'computer',powerAtLeast:3}},
    t:'You start your turn by drawing two Plot cards, rather than one. GOAL: Any Computer group with a Power of 3 or more counts double toward your total number of groups controlled.'
  },
  'The UFOs': {
    p:6, r:null,
    e:{kind:'illu_special',code:'ufos',actionTokens:2,tokensNotSameAttack:true,twice:true},
    g:{type:'goal_cards',max:3},
    t:'The UFOs have two actions per turn — they get two tokens! These may not be used in the same attack. GOAL: The UFOs can have up to 3 different Goal cards in play, and win with any of them.'
  },
};
const ILLN = {}; for (const k in ILL) { ILLN[norm(k)] = ILL[k]; } ILLN['ufos'] = ILL['The UFOs'];

/* ------------------------------------------------------------------ *
 * Goal cards (victory-plot family)
 * FIX 2026-09-26: these 4 names never had a PNG, so they were dead
 * entries and research/cards_parsed.json contains no Goal card at all
 * (its type labels are only Plot/Grp./Ill./Per./Res./Dis./Plc./Ass.).
 * That is why every Goal card fell through the switch(off) default
 * branch and was typed subtype:null. Names below are the 7 Goal cards
 * that actually exist as PNGs, verified against window.INWO_IMAGE_FILES
 * (421 entries, 0 missing on disk).  `worldwariii` was a typo.
 *
 * L15 (2026-10) anade 5 nombres mas: las "Goal cards de combinacion"
 * (294 Kill for Peace, 297 Let Them Eat Cake!, 343 Power to the People,
 * 393 The Hand of Madness, 407 Up Against the Wall). Antes caian en el
 * switch(off) default con subtype:null porque sus textos impresos son
 * "GOAL <nombre> ..." y cards_parsed.json solo lista la ficha ("Goal: Up
 * Against the Wall!", freq R, type Plot) sin el cuerpo. Su mecanica (la
 * tabla de combinaciones) vive en L15_FX + el evaluador
 * `goalComboObjective` de engine.js.
 * ------------------------------------------------------------------ */
const GOALS = new Set(['criminaloverlords','fratricide','haileris',
  'militaryindustrialcomplex','peaceinourtime','worldwarthree','alternategoals',
  'killforpeace','letthemeatcake','powertothepeople','thehandofmadness','upagainstthewall']);

/* L16 (2026-10) — IDENTIFICACION DE LAS NWO CARDS. MEDIDO: el mazo de 421
 * cartas SI tiene las 15 NWO cards, pero el generador NO las tipaba: los PNG se
 * llaman por su nombre plano ("A Thousand Points of Light") mientras que
 * research/cards_parsed.json las nombra "NWO: A Thousand Points of Light (blue)".
 * La regla de plotSub (gen_cards.js, `n.startsWith('newworldorder') || /(^| )nwo( |$)/`)
 * solo mira el NOMBRE de la ficha, asi que nunca disparaba: las 15 caian como
 * Plots normales. De ahi que la rama `case 'nwo'` de engine.js fuera una rama
 * MUERTA declarada ("ramas muertas declaradas" en FASE 4) y que 207 Blood, Toil,
 * Tears and Sweat y 379 Sweeping Reforms no tuvieran NWO que descartar.
 * DECISION DE ALCANCE (minima, radio cero): se anade SOLO `nwoColor` al registro,
 * NO se toca `subtype` ni `effect.kind` de ninguna carta. Motivo: 10 de las 15 ya
 * estan clasificadas con una mecanica implementada (bulk_power, align_rule,
 * token_wither) y una de ellas (Military-Industrial Complex) es una Goal card;
 * cambiarles el kind las sacaria del camino que ya funcionan. La pregunta que
 * hacen 207/379 es "¿esta carta en juego es una NWO?", y `nwoColor` la responde
 * sin mover nada. Lo que SI queda declarado como NO implementado es la regla
 * "one NWO per color max — replace old same-color" de `case 'nwo'`, que exige que
 * el JUGADO de la NWO pase por esa rama: se anota en el Backlog de la seccion
 * `## 71.` del audit doc. Es una laguna PREEXISTENTE, no introducida por L16.
 * Las 2 que no estan en el mazo (Peace In Our Time, World War 3) se listan igual
 * para que el conjunto sea el de la caja y no el de los PNG presentes.
 * ------------------------------------------------------------------ */
const NWO_COLORS = {
  'athousandpointsoflight': 'blue',
  'biggerbusiness': 'yellow',
  'chickenineverypot': 'blue',
  'dontforgettosmashthestate': 'yellow',
  'energycrisis': 'blue',
  'fearandloathing': 'blue',
  'guncontrol': 'red',
  'lawandorder': 'yellow',
  'militaryindustrialcomplex': 'yellow',
  'peaceinourtime': 'red',
  'politicalcorrectness': 'red',
  'solidarity': 'red',
  'taxreform': 'red',
  'worldhunger': 'blue',
  'worldwar3': 'yellow'
};

/* ------------------------------------------------------------------ *
 * ALIGNMENTS vs ATTRIBUTES
 * The card face has TWO bottom fields. Alignments sit bottom-left and
 * come from the official TEN (rulebook: "There are ten different
 * alignments. They are shown at the bottom left of Group cards.").
 * Attributes sit bottom-right in italic: "Certain 'attributes,' in
 * italic, may appear at the bottom right of a Group card... For
 * instance, Computer is an attribute. A card that affects 'all Computer
 * Groups' affects only those Groups with Computer in the lower right."
 * cards.js was collapsing both into one c.alignments array, so an
 * "all Computer groups" mechanic would also hit Government groups.
 * Measured over all 421 cards this split partitions perfectly.
 * P2-DATA-01: `green` figuraba aqui como basura de OCR porque solo aparecia en
 * 2 cartas (druids, joggers). La transcripcion secundaria (scribd) demuestra
 * que `green` es un atributo REAL en 6 cartas (Al Gore, Anti-Nuclear
 * Activists, California, Canada, Prince Charles, Underground Newspapers), asi
 * que salio de JUNK_TAGS. El vocabulario oficial completo son 9 terminos:
 * computer, magic, science, coastal, huge, bank, media, secret, green.
 * ------------------------------------------------------------------ */
const ALIGNMENTS10 = new Set(['government','corporate','liberal','conservative',
  'peaceful','violent','straight','weird','criminal','fanatic']);
const ATTRIBUTES = new Set(['computer','magic','science','coastal','huge',
  'bank','media','secret','green','nation','church','communist','space',
  'illusion','outworld']);
// bank/illusion/outworld: printed as attributes on some cards.
// media/secret/green added in P2-DATA-01 from the secondary transcription.
// nation/church/communist/space added in P2-DATA-02: the secondary
// transcription prints them in italics (11 Places are Nations, Vatican City is
// a Church, ...), and the Plot "World Cup Victory" says "+10 to any Nation you
// control", so without `nation` that card had no expressible target. Only the
// qualifier is consumed; no effect data references these four terms.
const JUNK_TAGS = new Set();   // P2-DATA-01: `green` salio de aqui (es atributo real)

/* ------------------------------------------------------------------ *
 * PLOT_FX — the 18 transcribed Disasters/Assassinations, verbatim.
 * Source: research/audit_reports/plot_transcription.md (read off the
 * card faces with look_at, one image per call).
 *
 * Rules shape (identical on all 13 Disasters):
 *   "This is an Instant Attack to Destroy any <selector>. It does not
 *    require an action. Its Power is <p> against <a>, <p> against <b>.
 *    If the attack succeeds, the target is Devastated. If the die roll
 *    succeeds by more than <N>, the target is completely destroyed!"
 *
 * Two independent axes that must NOT be conflated:
 *   - `instant:false` => NOT an Instant Attack: the target player's
 *     groups may interfere or aid the victim. (epidemic, giantkudzu)
 *     This is unrelated to costing an action.
 *   - `destroyMargin:null` => the card "cannot actually destroy"; it can
 *     only leave the target Devastated. (epidemic, hurricane)
 *
 * `power` entries are tried in order and the first match wins, so
 * specific selectors must come before general ones.
 * ------------------------------------------------------------------ */
const PLOT_FX = {
  'coverofdarkness': { kind:'resource_recover', instant:false, requiresOwnTurn:true,
    t:'Play this card immediately after a Gadget or Artifact Resource has been destroyed or discarded. It\'s not destroyed after all . . . you get it!' },
  'ilied': { kind:'declared_noop', instant:false, requiresOwnTurn:true,
    t:'I Lied. Play this card immediately after you agree to sell or trade something (groups, Plot cards, whatever). You don\'t have to keep your side of the deal, but the other party does.' },
  'opportunityknocks': { kind:'declared_noop', instant:false, requiresOwnTurn:true,
    t:'Opportunity Knocks. (Texto no verificado en el repo; declarado como no-op hasta obtener fuente.)' },
  'powerforitsownsake': { kind:'declared_noop', instant:false, requiresOwnTurn:true,
    t:'Power for its Own Sake. (Texto ilegible en OCR; declarado como no-op hasta obtener fuente.)' },
  /* --- 13 DISASTERS: every one targets a Place --- */
  'atomicmonster': { kind:'disaster', target:'place', requireAttr:'coastal', instant:true, destroyMargin:6,
    power:[
      { ifNames:['japan','california'], value:24 },
      { ifAttr:'huge', value:16 },
      { value:20 } ],
    altUse:{ kind:'destroy_bonus', targetNames:['robotseamonsters','nuclearpowercompanies'], bonus:10 },
    t:'*Disaster!* This is an Instant Attack to Destroy any *Coastal* Place. It does not require an action. Its Power is 16 against a *Huge* Place, 20 against any other Place, but 24 against Japan or California. If the attack succeeds, the target is *Devastated*. If it succeeds by more than 6, the target is destroyed. Or play at any time to give +10 to any attack to destroy the Robot Sea Monsters or the Nuclear Power Companies!' },
  'earthquake': { kind:'disaster', target:'place', instant:true, destroyMargin:5,
    power:[{ ifAttr:'huge', value:12 }, { value:16 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any Place. It does not require an action. Its Power is 12 against a *Huge* Place, 16 against any other Place. If the attack succeeds, the target is *Devostated*. If the die roll succeeds by more than 5, the target is destroyed!' },
  'epidemic': { kind:'disaster', target:'place', instant:false, destroyMargin:null, power:[{ value:14 }],
    t:'*Disaster!* This is an Attack to Destroy any Place. It does not require an action. Its Power is 14. Groups may interfere to aid the victim. It cannot actually destroy the Place.' },
  'hurricane': { kind:'disaster', target:'place', requireAttr:'coastal', instant:true, destroyMargin:null,
    power:[{ ifAttr:'huge', value:16 }, { value:20 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any *Coastal* Place. It does not require an action. Its Power is 16 against a *Huge* Place, 20 against any other Place. If the attack succeeds, the target is *Devastated*. It cannot actually destroy it.' },
  'meteorstrike': { kind:'disaster', target:'place', instant:true, destroyMargin:4, power:[{ value:16 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any Place. It does not require an action. Its Power is 16. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 4, the target is destroyed!' },
  'nuclearaccident': { kind:'disaster', target:'place', instant:true, destroyMargin:4,
    power:[{ ifAttr:'huge', value:14 }, { value:18 }],
    onPlay:{ stripActionFromNames:['nuclearpowercompanies'] },
    t:'*Disaster!* This is an Instant Attack to Destroy any Place. It does not require an action. Its Power is 14 against a *Huge* Place, 18 against any other Place. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 4, the target is destroyed. The Nuclear Power Companies lose their action token when this card is played on any Place.' },
  'plagueofdemons': { kind:'disaster', target:'place', rejectAttr:'huge', instant:true, destroyMargin:5,
    requireActionFromAttr:'magic', addSummonerPower:true, power:[{ value:10 }],
    altUse:{ kind:'destroy_bonus', targetAttr:'magic', bonus:10 },
    border:'May Require Magic Action',
    t:'*Disaster!* This is an Instant Attack to Destroy any Place that is not *Huge*. It does not require an action. You must spend an action from a *Magic* group. Its Power is 10, plus the Power of the *Magic* group whose action you spend. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 5, the target is destroyed. Or play at any time to give +10 to any attack to destroy a *Magic* group.' },
  'giantkudzu': { kind:'disaster', target:'place', instant:false, destroyMargin:6, victimMayBeAided:true,
    power:[{ ifAttr:'coastal', value:30 }, { value:24 }],
    t:'*Disaster!* This is an Attack to Destroy any Place. Its Power is 30 against a *Coastal* Place, 24 against any other Place. *Any* group can use its action to aid the victim, but not the Giant Kudzu. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 6, the target is destroyed.' },
  'rainoffrogs': { kind:'disaster', target:'place', instant:true, destroyMargin:6,
    addPerRivalNamed:['froggod'], per:4, power:[{ value:10 }],
    t:'*Disaster!* This is as an Instant Attack to Destroy any Place. It does not require an action. Its Power is 10, plus 4 for each Frog God the target player has in play. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 6, the target is destroyed.' },
  'theoregoncrud': { kind:'disaster', target:'place', rejectAttr:'huge', instant:true, destroyMargin:10, power:[{ value:24 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any Place that is not *Huge*. It does not require an action. Its Power is 24. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 10, the target is destroyed!' },
  'tidalwave': { kind:'disaster', target:'place', requireAttr:'coastal', instant:true, destroyMargin:10,
    power:[{ ifAttr:'huge', value:20 }, { value:24 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any *Coastal* Place. It does not require an action. Its Power is 20 against a *Huge* Place, 24 against any other Place. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 10, the target is destroyed!' },
  'tornado': { kind:'disaster', target:'place', rejectAttr:'huge', instant:true, destroyMargin:4, power:[{ value:12 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any Place that is not *Huge*. It does not require an action. Its Power is 12. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 4, the target is destroyed!' },
  'volcano': { kind:'disaster', target:'place', rejectAttr:'huge', instant:true, destroyMargin:2, power:[{ value:18 }],
    t:'*Disaster!* This is an Instant Attack to Destroy any Place that is not *Huge*. It does not require an action. Its Power is 18. If the attack succeeds, the target is *Devastated*. If the die roll succeeds by more than 2, the target is destroyed!' },

  /* --- 5 ASSASSINATIONS: every one targets a Personality --- */
  'carbomb': { kind:'assassination', target:'personality', instant:true, power:[{ value:8 }],
    mayAddPowerFromAligns:['violent','criminal'],
    t:'*Assassination!* This is an Instant Attack to Destroy any Personality, at any time. It does not require an action. Its Power is 8. One *Violent* or *Criminal* group may use its action to add its Power to this attack.' },
  'hitandrun': { kind:'assassination', target:'personality', instant:true, power:[{ value:10 }],
    mayAddPowerFromAligns:['fanatic'],
    t:'*Assassination!* This is an Instant Attack to Destroy any Personality, at any time. It does not require an action. Its Power is 10. One *Fanatic* group may use its action to add its Power to this attack.' },
  'poison': { kind:'assassination', target:'personality', instant:true, power:[{ value:8 }],
    mayAddPowerFromAligns:['criminal','magic'], magicOnlyIfCasterHasMagic:true,
    t:'*Assassination!* This is an Instant Attack to Destroy any Personality, at any time. It does not require an action. Its Power is 8. One *Criminal* or *Magic* group may use its action to add its Power to this attack. This card is only *Magic* if used by a *Magic* group.' },
  'sniper': { kind:'assassination', target:'personality', instant:true, power:[{ value:10 }],
    mayAddPowerFromAligns:['government'],
    t:'*Assassination!* This is an Instant Attack to Destroy any Personality, at any time. It does not require an action. Its Power is 10. One *Government* group may use its action to add its Power to this attack.' },
  'witheringcurse': { kind:'assassination', target:'personality', instant:true, power:[{ value:10 }],
    mayAddPowerFromAligns:['magic'], attackIsMagic:true,
    t:'*Assassination!* This is an Instant Attack to Destroy any Personality, at any time. It does not require an action. Its Power is 10. One *Magic* group may use its action to add its Power to this attack. This attack is *Magic*.' },
};
const PLOT_FXN = {}; for (const k in PLOT_FX) { PLOT_FXN[norm(k)] = PLOT_FX[k]; }

/* ------------------------------------------------------------------ *
 * BOOST10_FX — the 15 "+10 Plots", verbatim.
 *
 * Source: the printed face of each card, read off the PNGs; the shared
 * sentence is identical on all 15, only the group qualifier changes. That
 * regularity was verified card by card (see docs/audit/INWO_SURGICAL_AUDIT.md
 * section 25.6): "Play this card at any time to give +10 Power or Resistance
 * (your choice) to any {X} group you control. If used with an action, it must
 * be played when that action is first declared, and counts only for that
 * action. If used for defense, the bonus lasts until the end of the current
 * turn and does not count toward <any Goal>."
 *
 * The OCR corpus truncates the sentence at "does not count toward", so the
 * final words are completed from the official rules, which describe the
 * family as "+10 Plots ... Does not count for any Goal." That is the only
 * place where the transcription is completed from a second source, and it is
 * recorded here rather than left silent.
 *
 * `targetAlign` is used for the nine ideologies and `targetAttr` for the six
 * official attributes; the engine matches EITHER, never both, because a card
 * names exactly one qualifier. Exactly the same AND->OR lesson as the Gnomes
 * of Zurich bonus in P1-009, inverted: here there is only one condition per
 * card, so the fields are mutually exclusive by construction.
 * ------------------------------------------------------------------ */
const BOOST10_TAIL = ' If used with an action, it must be played when that action is first declared, and counts only for that action. If used for defense, the bonus lasts until the end of the current turn and does not count toward any Goal.';
function b10(field, value, name) {
  var o = { kind:'boost10' };
  o[field] = value;
  o.t = 'Play this card at any time to give +10 Power or Resistance (your choice) to any ' +
        name + ' group you control.' + BOOST10_TAIL;
  return o;
}
const BOOST10_FX = {
  'benefitconcert':     b10('targetAlign','liberal',     'Liberal'),
  'coldfusion':         b10('targetAttr', 'science',     'Science'),
  'harmonicavirgins':   b10('targetAttr', 'magic',       'Magic'),
  'infobahn':           b10('targetAttr', 'computer',    'Computer'),
  'jihad':              b10('targetAlign','fanatic',     'Fanatic'),
  'justsayno':          b10('targetAlign','straight',    'Straight'),
  'martiallaw':         b10('targetAlign','government',  'Government'),
  'martyrs':            b10('targetAlign','peaceful',    'Peaceful'),
  'pulitzerprize':      b10('targetAttr', 'media',       'Media'),
  'savethewhales':      b10('targetAttr', 'green',       'Green'),
  'slushfund':          b10('targetAlign','conservative','Conservative'),
  'stocksplit':         b10('targetAlign','corporate',   'Corporate'),
  'terroristnuke':      b10('targetAlign','violent',     'Violent'),
  'thebigscore':        b10('targetAlign','criminal',    'Criminal'),
  'worldcupvictory':    b10('targetAttr', 'nation',      'Nation'),
};
const BOOST10_FXN = {}; for (const k in BOOST10_FX) { BOOST10_FXN[norm(k)] = BOOST10_FX[k]; }

/* ---- P1-013 / Fase 4 lote 2: familia "Power Increase" (10 cartas) ----
 * inwo_rules_extracted.txt:268-273, verbatim:
 *   "Power Increase: A Power-increasing Plot is linked to a Group of a certain
 *    type to increase its Power to the value stated on the card. They have no
 *    effect on a Group that already has Power greater than or equal to the
 *    stated value."
 * => FIJA el Poder al valor impreso (no lo suma) y es un no-op si el grupo ya
 *    tiene Poder >= ese valor. Las 10 cartas del mazo dicen, literalmente:
 *    "This card may be played at any time, and counts as the action for the
 *     group it affects. The increased Power takes effect immediately. The Power
 *     for one {X} group is increased to {N}. Link this card to your chosen {X}
 *     group. No player may have more than one {Name} in play."
 * Son las 10 ideologías, una carta cada una. The Weird Turn Pro dice 4 y las
 * otras nueve 6: NO se normaliza a 6 porque la carta impresa es la autoridad.
 * `t` es el texto impreso verbatim; `pow` es el valor que fija la regla. */
const POWERINC_HEAD = 'This card may be played at any time, and counts as the action for the group it affects. The increased Power takes effect immediately.';
const POWERINC_TAIL = ' Link this card to your chosen ';
function pinc(align, value, name, card) {
  var o = { kind: 'power_increase' };
  o.targetAlign = align;
  o.value = value;
  o.t = POWERINC_HEAD + ' The Power for one ' + name +
        ' group is increased to ' + value + '.' + POWERINC_TAIL + name +
        ' group. No player may have more than one ' + card + ' in play.';
  return o;
}
const POWERINC_FX = {
  'charismaticleader': pinc('fanatic',     6, 'Fanatic',     'Charismatic Leader'),
  'citizenshipaward': pinc('conservative', 6, 'Conservative', 'Citizenship Award'),
  'emergencypowers':   pinc('government',  6, 'Government',  'Emergency Powers'),
  'grassrootssupport': pinc('straight',    6, 'Straight',    'Grassroots Support'),
  'mobinfluence':     pinc('criminal',    6, 'Criminal',    'Mob Influence'),
  'monopoly':         pinc('corporate',   6, 'Corporate',   'Monopoly'),
  'newblood':         pinc('violent',     6, 'Violent',     'New Blood'),
  'nobelpeaceprize':  pinc('peaceful',    6, 'Peaceful',    'Nobel Peace Prize'),
  'selfesteem':       pinc('liberal',     6, 'Liberal',     'Self-Esteem'),
  'theweirdturnpro':  pinc('weird',       4, 'Weird',       'The Weird Turn Pro'),
};
const POWERINC_FXN = {}; for (const k in POWERINC_FX) { POWERINC_FXN[norm(k)] = POWERINC_FX[k]; }

/* RESISTANCE INCREASE — familia de 2 cartas (Fase 4, lote 3).
   Texto impreso verbatim (transcripcion OCR local):

   Commitment (idx 223): "The Resistance for any one group is increased to 8. Link
   this card to your chosen group. Playing this card is a free move and may be done
   at any time, even while its target group is being attacked. The target group may
   belong to any player, or may be one that has just been played from a rival's
   hand."

   Never Surrender (idx 325): mismos free-move / at any time / any player, mas
   "The Resistance for one Fanatic group is increased to 12. Link this card to your
   chosen Fanatic group."

   Las dos cartas se distinguen en TRES puntos, y por eso se guardan como datos
   distintos y no como el mismo efecto con un parametro:
   1. Commitment no dice "de una {ideologia}" => NO lleva targetAlign (vale
      cualquier grupo). Never Surrender si: targetAlign 'fanatic'.
   2. Los valores son distintos (8 y 12) y es un "increased to", no un "+N": al
      igual que Power Increase, el valor queda FIJADO, no sumado.
   3. NO se dice "No player may have more than one X in play" (a diferencia de las
      10 cartas de Power Increase), asi que no se modela unicidad. Anadir ese
      limite seria inventar una regla: la carta es la autoridad. */
function resinc(phrase, align, value, name) {
  var o = { kind: 'resistance_increase' };
  if (align) o.targetAlign = align;
  o.value = value;
  o.t = 'The Resistance for ' + phrase + ' group is increased to ' + value + '. ' +
    'Playing this card is a free move and may be done at any time, even while its ' +
    'target group is being attacked. The target group may belong to any player, or ' +
    'may be one that has just been played from a rival\'s hand. ' +
    'Link this card to your chosen ' + name + ' group.';
  return o;
}
const RESINC_FX = {
  'commitment':     resinc('any one',    null,     8, 'group'),
  'neversurrender': resinc('one Fanatic', 'fanatic', 12, 'Fanatic'),
};
const RESINC_FXN = {}; for (const k in RESINC_FX) { RESINC_FXN[norm(k)] = RESINC_FX[k]; }

/* ==== P1-015: Messiah (312) y Angst (194) ====
 * Estas dos cartas NO pertenecen a ninguna de las seis familias oficiales de Plot
 * que lista OFFICIAL_RULES_FINDINGS.md §6 (lo mismo que las "Resistance Increase"
 * del lote P1-014): son efectos de link permanente propios, deducidos del texto
 * impreso de cada carta, que es la autoridad. Se declaran aparte precisamente
 * para que quede escrito que son una lectura nuestra y no una familia del
 * reglamento.
 *
 * MESSIAH — "The new Messiah's Power and Resistance are BOTH INCREASED BY 4, plus
 * 2 more for every Church you control": por eso el efecto guarda `baseBonus` y
 * `perChurch` en vez de un valor único. El texto no dice "this is an action for...",
 * asi que el motor NO cobra ficha de grupo (a diferencia de Power Increase).
 *
 * ANGST — el coste es doble: una acción Illuminati (`illumToken:1`) y una acción de
 * grupo de la lista `requiresActionFrom`. OJO con el tercer nombre impreso: en este
 * dataset "Orbital Mind Control Lasers" está transcrito como type=resource (idx
 * 332), no como grupo, así que nunca podrá aportar una acción de grupo. Se deja el
 * nombre tal cual aparece en la carta y es el motor el que, al buscar la acción
 * dentro de la estructura del jugador, simplemente no lo encuentra. La pregunta de
 * si la transcripción es correcta queda abierta; NO se "corrige" a ojo. */
const MESSIAH_FX = {
  'messiah': {
    kind: 'messiah',
    targetSubtype: 'personality',
    baseBonus: 4,
    perChurch: 2,
    churchAttr: 'church',
    t: 'Play this card at any time except during an attack. Link it to any Personality you control. That person is hailed as the Messiah by millions worldwide! The new Messiah\'s Power and Resistance are both increased by 4, plus 2 more for every Church you control at any given time. Only one Messiah can be in play at a time.'
  }
};
const MESSIAH_FXN = {}; for (const k in MESSIAH_FX) { MESSIAH_FXN[norm(k)] = MESSIAH_FX[k]; }

const ANGST_FX = {
  'angst': {
    kind: 'angst',
    targetSubtypes: ['place', 'organization'],
    value: 1,
    illumToken: 1,
    requiresActionFrom: ['Psychiatrists', 'Intellectuals', 'Orbital Mind Control Lasers'],
    t: 'The leaders of your target group (any Place or Organization except the Illuminati) find it boring and meaningless. Their power is permanently reduced to 1. Link this card to the target. Play this card at any time except during an attack. It requires an action from your Illuminati and either the Psychiatrists, the Intellectuals, or the Orbital Mind Control Lasers.'
  }
};
const ANGST_FXN = {}; for (const k in ANGST_FX) { ANGST_FXN[norm(k)] = ANGST_FX[k]; }

/* P1-016 — CARTAS DE CANCELACION: Bodyguard (208) y Talisman of Ahrimanes (382).
   Las dos son la MISMA mecanica: "Play this card after any type of Assassination.
   It becomes an automatic failure." No reaccionan a un assassination ya
   resuelto; reactionan al QUE ESTA ANUNCIADO y AUN SIN RODAR, que es
   exactamente la ventana de la pagina 15 del manual (inwo_rules_extracted.txt:
   924-931). Hasta que esa ventana existio en el motor (P1-016) no tenian a donde
   encajar, y por eso estaban declaradas bloqueadas en el gate de cobertura.
   NO pertenecen a ninguna de las seis familias oficiales de Plot de
   OFFICIAL_RULES_FINDINGS.md seccion 6; son cartas de reaction, una categoria
   que el motor no tenia. Se declara aqui para que nadie las busque en la
   taxonomia oficial.
   La diferencia entre las dos esta en sus dos cifras y NO es un detalle: Bodyguard
   dice "+6 against any Attempt to Destroy, INCLUDING FURTHER ASSASSINATIONS"
   (una sola cifra para los dos casos), y Talisman dice "+2 against any further
   attack to destroy OR +10 against any further Assassination" (dos cifras para
   dos clases de ataque). Por eso el efecto lleva destroyBonus y
   assassinationBonus como campos separados, y el motor NO los puede sumar. */
const BODYGUARD_FX = {
  'bodyguard': {
    kind: 'bodyguard',
    destroyBonus: 6,
    t: 'Play this card after any type of Assassination. It becomes an automatic failure. ' +
       'Then link this card permanently to the card it protected. That Personality now has ' +
       'an extra +6 against any Attempt to Destroy, including further Assassinations. ' +
       'If the Personality is killed or destroyed, the Bodyguard is lost.'
  }
};
const TALISMAN_FX = {
  'talismanofahrimanes': {
    kind: 'talisman',
    destroyBonus: 2,
    assassinationBonus: 10,
    t: 'This card may be played only after any type of Assassination. It becomes an automatic ' +
       'failure. Then link this card permanently to the card it protected. That Personality ' +
       'now has an extra +2 against any further attack to destroy or +10 against any further ' +
       'Assassination. If the Personality is Killed anyway, the Talisman is lost. No more than ' +
       'one Talisman of Ahrimanes can be in play at one time'
  }
};
const BODYGUARD_FXN = {}; for (const k in BODYGUARD_FX) { BODYGUARD_FXN[norm(k)] = BODYGUARD_FX[k]; }
const TALISMAN_FXN = {}; for (const k in TALISMAN_FX) { TALISMAN_FXN[norm(k)] = TALISMAN_FX[k]; }

/* P1-024 — LAS SEIS CARTAS DE RODADERO (211, 225, 321, 403, 317, 320).
   Hermanas de P1-016 pero al otro lado del dado: las seis dicen "Play immediately
   after any die roll" / "Play this card when any Attack to Destroy succeeds",
   es decir reaccionan a un rodadero YA TIRADO y todavia sin aplicar. El motor
   (engine.js) abre S.pendingRoll justo despues de tirar y antes de comparar,
   asi que quien juegue una de estas cambia el numero o fuerza una repeticion.
   NO pertenecen a ninguna de las seis familias oficiales de Plot de
   OFFICIAL_RULES_FINDINGS.md §6: son "reacciones al rodadero", el mismoConglomerado
   que P1-016 pero en fase posterior.
   DECLARACIONES DE INTERPRETACION (no hay ruling oficial para ninguna):
   1. "Requires all Action tokens currently on your Illuminati (min 1)" se
      implementa como `illumTokenAll`: exige >=1 y GASTA TODAS
      (pl.illumTokens = 0). Es lo unico que hace que "all" signifique algo.
   2. Computer Virus necesita una DIRECCION (+2 o -2) que su texto no imprime:
      se expone como opts.rollDelta y por defecto es -2 (el jugador que gasta su
      accion es el que empeora el ataque ajeno). El resultado se recorta a 2..12
      porque un 2d6 no puede dar 1, 0 ni 13.
   3. Mistaken Identity NO tiene coste impreso, asi que no se le exige accion
      alguna: es la unica de las seis que se juega gratis.
   4. Time Warp tampoco imprime coste. El "+1 Group card" NO usa E.drawGroup()
      porque esa funcion consume el flag groupDrawn del turno; se roba con
      drawFrom() + hand.push, como exchangeForPlot().
   5. Mothers' March usa `minPower:3` (texto: "an action by any group with Power
      >= 3"), comprobado contra el Poder IMPRESO de la carta.
   6. La repeticion que fuerzan Time Warp / Mothers' March NO reabre la ventana
      ("No player may do anything else to change the strength of the re-rolled
      attack"), y solo se admite una: rollReactionAllowed() rechaza si P.reroll. */
const ROLL_FX = {
  'bribery': {
    kind: 'bribery',
    illumTokenAll: true,
    t: 'Play immediately after any die roll (by any player). That roll is changed, ' +
       'retroactively, to a 2. If it was an attack it succeeds only if the attack ' +
       'had net Power ≥ 2. Requires all Action tokens currently on your Illuminati (min 1).'
  },
  'computervirus': {
    kind: 'computervirus',
    /* "an action from any Science, Space or Computer group" es una DISYUNCION de
       tres atributos, y `requireAttr` es de un solo atributo (si se le pasa un
       array, el motor y el gate lo convierten en la cadena "science,space,computer"
       y la carta queda INJUGABLE). Por eso existe `requireAttrAny`: semantica OR. */
    requireAttrAny: ['science', 'space', 'computer'],
    t: 'Play immediately after any die roll (by any player). You may change the ' +
       'result of that roll, retroactively, by ±2. Requires an action from any ' +
       'Science, Space or Computer group.'
  },
  'murphyslaw': {
    kind: 'murphyslaw',
    illumTokenAll: true,
    t: 'Play immediately after any die roll (by any player). That roll is changed, ' +
       'retroactively, to a 12. Requires all Action tokens on your Illuminati (min 1).'
  },
  'timewarp': {
    kind: 'timewarp',
    t: 'Play immediately after any successful die roll by any other player. That ' +
       'player must roll again; however they also get to draw a Group card.'
  },
  'mistakenidentity': {
    kind: 'mistakenidentity',
    t: 'Play this card after any type of Assassination. It becomes an automatic failure.'
  },
  'mothersmarch': {
    kind: 'mothersmarch',
    minPower: 3,
    t: 'Play this card when any Attack to Destroy succeeds. The attacker must try ' +
       'the roll again immediately, at a −4 penalty. No player may do anything else ' +
       'to change the strength of the re-rolled attack. Requires an action by any ' +
       'group with Power ≥ 3.'
  },
  'fnord': {
    kind: 'fnord',
    costTopGroupOr2: true,
    t: 'Play this card immediately after any die roll you make. You may discard ' +
       'that roll and try again. This does not count as an action, but you must ' +
       'discard your top Group card, or any two Group cards from your hand.'
  }
};
const ROLL_FXN = {}; for (const k in ROLL_FX) { ROLL_FXN[norm(k)] = ROLL_FX[k]; }

/* P1-025 / P1-026 / P1-027 — la TERCERA familia de cartas de reaccion inmediata,
   la que NO reacciona a los dados sino a SUCESOS DE CARTA: un descarte, un robo
   de Plot, el momento de declarar un ataque. Es hermana de BODYGUARD/TALISMAN
   (P1-016, antes de los dados) y de ROLL_FX (P1-024, despues de los dados), y
   por eso se implementa con la misma maquinaria: una ventana `S.pendingEvent`
   que se abre SOLO si alguien tiene una carta valida para ese suceso.

   De las nueve cartas de §38 se implementan cuatro. Las otras cinco quedan
   BLOQUEADAS con motivo declarado, no por pereza:
     - 192 And STAY Dead!  : el motor no tiene mecanica de resurreccion, asi que
       "the destroyed group is gone forever" no seria observable (INJUGABLE).
     - 228 Counterspell    : un Resource no puede atacar ni ayudar a un ataque
       (esta en `pl.resources` con tokens:0 y sin nodo, y `E.addSupport` exige
       `findNode` + `tokens>=1`), asi que "any Magic Resource used to attack you"
       nunca ocurre.
     - 276 Hat Trick       : "discard this card instead, and put the other Plot
       card back into your hand" exige deshacer una Plot ya resuelta.
     - 285 I Lied          : no existen tratos que cumplir en el motor, luego el
       marcador no lo consumiria nadie.
     - 412 Vultures        : el motor no tiene el camino "jugar un grupo de la
       mano, fallar el takeover y descartarlo" (`placeUnder` lanza y la carta
       sigue en la mano). Las reglas oficiais SI tienen ese camino
       (inwo_rules_extracted.txt:226-241), asi que esto es una carencia del
       motor, no de la carta. */
const EVENT_FX = {
  'privilegedattack': {
    kind: 'privileged_attack',
    /* "Your Illuminati or a Secret group must participate or spend an Action
       token." → O el Illuminati paga una accion, O un grupo Secret la paga. */
    illumOrSecretAlign: 'secret',
    t: 'Play this card when you make any attack. That attack is now privileged: ' +
       'nobody except you and the target player may aid either side. Your ' +
       'Illuminati or a Secret group must participate or spend an Action token.'
  },
  'thesecondbullet': {
    kind: 'second_bullet',
    /* Sin coste impreso propio: el texto dice "spend THEIR action(s)", o sea las
       fichas que ya participaban en el ataque. El motor las gasta al aplicar. */
    t: 'Play immediately after you fail a roll to destroy. If any of your own ' +
       'groups still have Action tokens and were eligible to participate in the ' +
       'attack, you may spend their action(s) to add enough Power to make the ' +
       'attack succeed.'
  },
  'stealingtheplans': {
    kind: 'stealing_the_plans',
    minPower: 3,
    t: 'Play immediately after someone else discards a Plot card, whether or not ' +
       'they used it. Take the discarded Plot card and add it to your hand. ' +
       'Requires an action from a group with Power ≥ 3.'
  },
  'embezzlement': {
    kind: 'embezzlement',
    /* "Requires Plot Discard": la carta de EXIGENCIA es la que se descarta, no la
       Plot que se roba. El motor lo comprueba antes de entregar la carta. */
    requiresPlotDiscard: true,
    t: 'Play immediately when another player draws a Plot card, before he uses it ' +
       'or announces what it is. That Plot card becomes yours, but you must ' +
       'discard one other Plot card from your own hand. Requires Plot Discard.'
  }
};
const EVENT_FXN = {}; for (const k in EVENT_FX) { EVENT_FXN[norm(k)] = EVENT_FX[k]; }

/* P1-017 — DICTATORSHIP (239). Cambio de IDEOLOGIA a nivel de nodo, la primera
   carta del mazo que lo exige. Hasta ahora el motor leia las alineaciones de la
   CARTA inmutable en mas de 20 sitios, asi que "It becomes Violent, if it was not
   already" no tenia ninguna representacion posible: no existia almacenamiento de
   alineaciones por grupo. P1-017 creo nodeAligns()/nodeAttrs() y migro los 15
   sitios de lectura, y ahora la carta es ejecutable.
   NO pertenece a ninguna de las seis familias oficiales de Plot de
   OFFICIAL_RULES_FINDINGS.md §6 (como las 2 de Resistance Increase de P1-014 y
   las 2 de Messiah/Angst de P1-015): es un efecto de link deducido del texto
   impreso, que es la autoridad. Se deja escrito para que nadie lo confunda con
   una familia del reglamento.
   `addAlign` es ADICION (union), no reemplazo, porque el texto dice "if it was
   not already" y porque guardar la lista de anadidas permite que Backlash (200)
   deshaga el cambio sin conocer la carta que lo produjo.
   OJO con 'during your turn': la carta NO entra en la lista `instant` del motor,
   a diferencia de las 15 cartas "+10" y las 10 de Power Increase, que si dicen
   "may be played at any time". */
const DICTATORSHIP_FX = {
  'dictatorship': {
    kind: 'dictatorship',
    targetAttr: 'nation',
    addAlign: 'violent',
    t: 'Play this card during your turn, on any Nation which you control. This is an action for that Nation or its master. It becomes Violent, if it was not already. Link this card to the Nation.'
  }
};
const DICTATORSHIP_FXN = {}; for (const k in DICTATORSHIP_FX) { DICTATORSHIP_FXN[norm(k)] = DICTATORSHIP_FX[k]; }

const BOIL = ' This card may be played at any time. This card does not benefit groups which are suffering from the effect of any card or special ability that prevents them from getting Action tokens.';

/* L1 — TOKEN-GIFT: las 11 cartas que dicen, literalmente, "Place an Action token
 * on each of your <X> groups". Son la primera familia MASIVA del plan.md: mismo
 * efecto, distinto filtro. Por eso comparten UN solo `kind` y se distinguen solo
 * por el calificador (`giftAlign` / `giftAttr`).
 *
 * POR QUE 2 CAMPOS Y NO SOLO UNO. De las 11 cartas, DIEZ filtran por IDEOLOGIA
 * (alineacion) y UNA sola —Bank Merger (201), "your Bank groups"— por ATRIBUTO.
 * El vocabulario del mazo lo confirma: las 10 ideologias son conservative,
 * corporate, criminal, fanatic, government, liberal, peaceful, straight,
 * violent, weird; y `bank` NO es ninguna de ellas, es un atributo (§23).
 * Confundir los dos planos fue exactamente el defecto P1-018 (dos cartas decian
 * "Magic group" y el motor solo miraba c.alignments, dejando la clausula como
 * codigo muerto). Aqui los dos planos se nombran por separado.
 *
 * INTERPRETACIONES DECLARADAS (no hay ruling oficial para ninguna):
 *
 * 1) ALCANCE = la estructura de Poder COMPLETA, recursivamente, titeres
 *    incluidos. Las 11 cartas dicen "your ... groups" sin restringir; el unico
 *    alcance que el texto sostiene es "todos los grupos tuyos", y un titere bajo
 *    tu propio grupo sigue siendo tuyo. Se recorre con `walk`, la misma
 *    idoneidad que usa `firstUsableAid` y que usa el `case 'zap'`.
 *
 * 2) `tokens = 1`, no `tokens++`. Un grupo tiene UNA ficha de accion por turno y
 *    la gasta al actuar; "Place an Action token on each of your X groups" pone
 *    LA FICHA, no la multiplica. Asi se cumple de forma natural el "which does
 *    not already have one" de las 10 cartas normales, y el "even those which
 *    already have an Action token" de Bank Merger (201) queda como el
 *    recordatorio redundante que el texto impreso es: con `tokens = 1` un grupo
 *    que ya tenia ficha conserva exactamente una.
 *
 * 3) EL SUFIJO "and any other Fanatic group in play that you want to benefit!"
 *    de Full Moon (263) NO se implementa. Republicar una carta de Fanatic ajena
 *    seria un regalo gratis al enemigo con la misma ficha de este mazo; el motor
 *    solo reparte fichas a grupos propios. Queda declarado, no implementado.
 *
 * 4) "This card does not benefit groups which are suffering from the effect of
 *    any card or special ability that prevents them from getting Action tokens"
 *    se implementa con el MISMO conjunto de banderas que ya usa
 *    `firstUsableAid` para "puede actuar": devastated, paralyzed, zapped,
 *    actionStripped. Es el unico predicado de "no puede recibir fichas" que
 *    existe en el motor, y por coherencia no se inventa un segundo.
 *
 * 5) SIN COSTE IMPRESO y "may be played at any time" literal: por eso las 11 van
 *    a la lista `instant` del motor (pueden jugarse fuera de turno) y su `case`
 *    no cobra nada. No es un descuido: no hay nada que cobrar. */
/* UNLIMITED (Card Changes, 6-may-1995): la familia "Reload" cambio de las once
   cartas Limited ("una ficha a TODOS tus grupos X") a la version Unlimited: cuesta
   una accion del Illuminati y solo puede beneficiar a UN grupo X, o a dos o mas
   cuyo Poder ACTUAL sume 5 o menos; nunca a un grupo que ya tenga ficha ni a uno
   al que se le impida recibirla. Full Moon es la excepcion: "still benefits any
   number of cards" (y mantiene "whether it has one or not"), pero tambien cuesta
   la accion del Illuminati. Se aplica el texto Unlimited porque el canon elegido
   es Unlimited/Factory Set (los escaneos siguen siendo Limited). */
const UNL_RELOAD = function (label) {
  return 'Place an Action token on any one ' + label + ' group, or on two or more ' + label +
    ' groups whose current Power adds up to 5 or less. This card may not benefit a group that already has any tokens, or a group which is suffering from any effect that prevents it from getting Action tokens. This card may be played at any time. It requires an action from your Illuminati. Requires Illuminati Action';
};
const TOKEN_FX = {
  'bank merger': {
    kind: 'token_gift',
    /* "any one Bank group..." - ATRIBUTO, no ideologia (§23). */
    giftAttr: 'bank',
    unlimitedReload: true,
    t: UNL_RELOAD('Bank')
  },
  'dollars for decency': {
    kind: 'token_gift',
    giftAlign: 'straight',
    unlimitedReload: true,
    t: UNL_RELOAD('Straight')
  },
  'flower power': {
    kind: 'token_gift',
    giftAlign: 'peaceful',
    unlimitedReload: true,
    t: UNL_RELOAD('Peaceful')
  },
  'freaking the mundanes': {
    kind: 'token_gift',
    giftAlign: 'weird',
    unlimitedReload: true,
    t: UNL_RELOAD('Weird')
  },
  'full moon': {
    kind: 'token_gift',
    /* Exception Unlimited: any number of Fanatic groups. La segunda mitad
       ("and any other Fanatic group in play") sigue declarada como laguna. */
    giftAlign: 'fanatic',
    unlimitedReload: true,
    reloadAny: true,
    t: 'Place an Action token on each of your Fanatic groups, whether it has one or not, and any other Fanatic group in play that you want to benefit! This card may be played at any time. It requires an action from your Illuminati. Requires Illuminati Action'
  },
  'gang war': {
    kind: 'token_gift',
    giftAlign: 'criminal',
    unlimitedReload: true,
    t: UNL_RELOAD('Criminal')
  },
  'new federal budget': {
    kind: 'token_gift',
    giftAlign: 'government',
    unlimitedReload: true,
    t: UNL_RELOAD('Government')
  },
  'pledge drive': {
    kind: 'token_gift',
    giftAlign: 'liberal',
    unlimitedReload: true,
    t: UNL_RELOAD('Liberal')
  },
  'red scare': {
    kind: 'token_gift',
    giftAlign: 'conservative',
    unlimitedReload: true,
    t: UNL_RELOAD('Conservative')
  },
  'reload': {
    kind: 'token_gift',
    giftAlign: 'violent',
    unlimitedReload: true,
    t: UNL_RELOAD('Violent')
  },
  'tax breaks': {
    kind: 'token_gift',
    giftAlign: 'corporate',
    unlimitedReload: true,
    t: UNL_RELOAD('Corporate')
  }
};
const TOKEN_FXN = {}; for (const k in TOKEN_FX) { TOKEN_FXN[norm(k)] = TOKEN_FX[k]; }

/* L2 - ILLUM-OR-X (198, 264, 290, 295, 301, 323, 340, 345, 376).
 *
 * Nueve cartas que plan.md agrupo como "L2 ILLUM-OR-X" por compartir la formula
 * del coste. Al leer el texto impreso completo resulto que NO son una familia de
 * coste: son la familia "forzar una alineacion de forma permanente", y el coste
 * es DINAMICO (la Resistencia del objetivo), no un numero fijo. Se conservan aqui
 * las 5 DECLARACIONES que fija la auditoria (§40).
 *
 * 1) COSTE DINAMICO. El texto dice "with a total Power equal to the Resistance of
 *    the target group", no un numero. El motor calcula el coste con
 *    nodeResistance(objetivo) y lo DUPLICA si el objetivo tiene la alineacion
 *    opuesta (oppAlign). Power Corrupts (340) es la unica sin clausula "doubled",
 *    y el motivo es oficial: el glosario de reglas dice de Criminal "It has no
 *    opposite". Que la tabla OPPOSITES del motor no incluya criminal, government,
 *    corporate ni fanatic coincide con el glosario impreso, asi que la ausencia de
 *    la clausula NO es un olvido de transcripcion sino la lectura correcta.
 *
 * 2) "Add bonuses for its closeness to the Illuminati if it belongs to a rival!".
 *    Las reglas oficiales (inwo_rules_extracted.txt :563-576) distinguen DOS
 *    conceptos: "closeness to the Illuminati" da una bonificacion de DEFENSA
 *    (alineaciones compartidas con su amo, +4 cada una) y "common alignments with
 *    its master" aumentan la RESISTENCIA. El coste se calcula con la Resistencia
 *    y, SOLO si el objetivo es de un rival, se le suma su bonificacion de
 *    cercanía. Se extrajo el bloque que ya vivia dentro de computeStrength a una
 *    funcion reutilizable closenessDefenseBonus() para que la regla exista una sola
 *    vez.
 *
 * 3) "The target becomes permanently X. If it was <opposite>, that alignment is
 *    lost." Se implementa con los dos campos de nodo que ya existen/aregables:
 *    alignsAdded (sumar) y el nuevo alignsRemoved (restar) que nodeAligns filtra.
 *    OJO: tocar nodeAligns cambia el comportamiento de TODOS sus consumidores
 *    (bonificacion +/-4 de los ataques, shares, isOpposite y el caso token_gift de
 *    §39). Es deliberado y se declara.
 *
 * 4) "Keep this card, with a link to the target." La Plot NO se descarta: se
 *    guarda en pl.linkedPlots. El chequeo linkedHere que introducio P1-025 en
 *    E.playPlot ya la mantiene fuera de la pila de descarte, asi que no hace falta
 *    tocar el motor para eso.
 *
 * 5) Las nueve son "Play this card at any time", luego las nueve entran en la
 *    lista instant del motor.
 *
 * Privatization anade "and if it was a Dictatorship, it is no longer": por eso
 * lleva noDictatorship:true. Para que eso sea comprobable el motor tuvo que
 * arreglar la carta Dictatorship (239), que declaraba "The target is now a
 * Dictatorship. It gets +2 Power" pero solo guardaba el link y el +0: no ponia
 * ninguna marca de Dictatorship ni aplicaba el +2 de Poder. Auditoria §40.
 */
const FORCE_FX = {
  'assertiveness training': {
    kind: 'force_align',
    forceAlign: 'violent',
    oppAlign: 'peaceful',
    t: 'Play this card at any time. It requires action(s) by Violent group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Peaceful. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target becomes permanently Violent. If it was Peaceful, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'fundie money': {
    kind: 'force_align',
    forceAlign: 'conservative',
    oppAlign: 'liberal',
    t: 'Play this card at any time. It requires action(s) by Conservative group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Liberal. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Conservative. If it was Liberal, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'jake day': {
    kind: 'force_align',
    forceAlign: 'weird',
    oppAlign: 'straight',
    t: 'Play this card at any time. It requires action(s) by Weird group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Straight. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Weird. If it was Straight, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'kinder and gentler': {
    kind: 'force_align',
    forceAlign: 'peaceful',
    oppAlign: 'violent',
    t: 'Play this card at any time. It requires action(s) by Peaceful group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Violent. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Peaceful. If it was Violent, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'liberal agenda': {
    kind: 'force_align',
    forceAlign: 'liberal',
    oppAlign: 'conservative',
    t: 'Play this card at any time. It requires action(s) by Liberal group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Conservative. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Liberal. If it was Conservative, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'nationalization': {
    kind: 'force_align',
    forceAlign: 'government',
    oppAlign: 'corporate',
    t: 'Play this card at any time. It requires action(s) by Government group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Corporate. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Government. If it was Corporate, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'power corrupts': {
    kind: 'force_align',
    forceAlign: 'criminal',
    /* SIN oppAlign: el glosario oficial dice que Criminal no tiene opuesta. */
    t: 'Play this card at any time. It requires action(s) by Criminal group(s) with a total Power equal to the Resistance of the target group. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Criminal. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'privatization': {
    kind: 'force_align',
    forceAlign: 'corporate',
    oppAlign: 'government',
    noDictatorship: true,
    t: 'Play this card at any time. It requires action(s) by Corporate group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Government. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Corporate. If it was Government, that alignment is lost (and if it was a Dictatorship, it is no longer). Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  },
  'straighten up': {
    kind: 'force_align',
    forceAlign: 'straight',
    oppAlign: 'weird',
    t: 'Play this card at any time. It requires action(s) by Straight group(s) with a total Power equal to the Resistance of the target group, doubled if the group is currently Weird. Add bonuses for its closeness to the Illuminati if it belongs to a rival! The target group becomes permanently Straight. If it was Weird, that alignment is lost. Keep this card, with a link to the target. Alternatively, one Illuminati action will do the job. Requires Action'
  }
};
const FORCE_FXN = {}; for (const k in FORCE_FX) { FORCE_FXN[norm(k)] = FORCE_FX[k]; }

/* ==========================================================================
   L3a - BULK-POWER: "Increase/Reduce the Power of all X groups by N"
   --------------------------------------------------------------------------
   La familia se llama asi porque TODAS estas cartas hacen lo mismo: reparten
   un modificador (de Poder o de Resistencia) a un conjunto de grupos que
  Matches un filtro, sin elegir objetivo una por una. Es la unica diferencia
   real entre "Power Increase" (que elige UN grupo, §27) y esta familia: aqui el
   filtro lo decide la carta, no el jugador.

   POR QUE UNA GRAMATICA DE CLAUSULAS Y NO DOCEN `case`
   Las 8 cartas de este bloque son 17 frases del tipo "sube +2 a esto, +3 a
   aquello que cumple dos cosas a la vez". Escribirlas como `case` produciria
   8 copias de un mismo bucle con los numeros cambiados: exactamente el tipo de
   duplicacion que este motor ya sufrio con los costes. En vez de eso la carta
   DECLARA sus frases y un unico `case 'bulk_power'` las ejecuta. Anadir una
   carta nueva es anadir una entrada de datos, no tocar el motor.

   CAMPOS DE UNA CLAUSULA
     align / aligns     filtro de alineacion (una, o varias)
     match              'all' (tiene TODAS las de `aligns`, por defecto) o
                        'any' (tiene al menos una)
     attr / attrs       filtro de atributo, igual que `match` para `attrs`
     subtype            'place', 'organization'...
     notAligns          EXCLUYE si tiene cualquiera de estas (241: "Straight
                        NO Government")
     minPower/maxPower  filtro por Poder IMPRESO de la carta (339: "los
                        Conservatives con Poder de SOLO 1")
     power              delta de Poder (se negativo para "Reduce")
     resistance         delta de Resistencia
     become             alineacion que se anade (339: "become Criminal as well")
     scaleBy            {align, count:'own'} — el delta se multiplica por
                        cuantos grupos de esa alineacion controlas. Existe
                        porque 344 dice "for every Weird group you control"
                        y eso es AUTOREFERENCIAL: cada Weird se cuenta a si
                        mismo. DECLARADO ASI a proposito: el texto es explicito
                        ("si hay 5 Weird, cada uno recibe +5") y una lectura
                        que se excluyera a si mismo daria +4 y no +5.
     scope              'own' (por defecto) o 'all' (todos los jugadores)

   DECLARACIONES DE INTERPRETACION (ninguna regla oficial las resuelve)
   1) ALCANCE. Diez de estas cartas dicen "all X groups" SIN la palabra "your".
      Se aplican SOLO a los grupos del jugador que las juega. Motivo declarado:
      son Plot que se juegan en tu turno para reforzar tu propia estructura, y
      la lectura alternativa (un arma que golpea tambien a los rivales) haria
      que 251 Energy Crisis fuese objetivamente mejor que un Disaster. La
      excepcion se marca explicitamente con `scope:'all'`, y solo la usan las
      cartas cuyo texto nombra a los grupos de forma inequivocamente universal.
   2) PERMANENCIA. El efecto dura mientras el grupo siga en juego. Es lo que
      distingue estas cartas de las que dicen "for one action only", que son
      otra familia (L5). El unico mecanismo que borra un modificador es que el
      grupo salga del juego: `destroyGroup` descarta el nodo entero.
   3) "Increase the Power of all Conservative Corporate groups by 3" (204 y
      296) NO es una tercera frase que sustituya a las otras dos: es ACUMULATIVA.
      Un grupo que sea Conservative Y Corporate recibe +2 +2 +3. El texto
      apila las tres frases y el mazo las juega juntas.
   4) `maxPower` mira el Poder IMPRESO de la carta, no el actual. 339 dice
      "groups with a Power of only 1", y "su Poder" en este juego es el dato
      impreso de la carta; si miraras el actual, una carta que ya recibio un +2
      dejaria de-qualificar y el efecto seria inestable.
   5) El modificador se guarda en el NODO (`powerMods` / `resistanceMods`), no
      en la carta. Es lo que permite que dos grupos identicos se comporten
      distinto, que es exactamente como funciona el Poder en este juego: depende
      de quien lo controla y de que le han hecho.
   ========================================================================== */
const BULK_FX = {
  'Bigger Business': {
    kind: 'bulk_power',
    moves: [
      { align: 'corporate', power: 2 },
      { align: 'conservative', power: 2 },
      { aligns: ['conservative', 'corporate'], match: 'all', power: 3 }
    ],
    t: 'Increase the Power of all Corporate groups by 2. Increase the Power of all Conservative groups by 2. Increase the Power of all Conservative Corporate groups by 3.'
  },
  'Chicken in Every Pot': {
    kind: 'bulk_power',
    moves: [
      { attrs: ['bank'], power: 2 },
      { attr: 'coastal', subtype: 'place', power: 2 },
      { align: 'violent', power: -1 }
    ],
    t: 'Increase the Power of all Banks and all Coastal Places by 2. Decrease the Power of all Violent groups by 1.'
  },
  "Don't Forget to Smash the State": {
    kind: 'bulk_power',
    moves: [
      { align: 'government', power: -3 },
      { align: 'straight', notAligns: ['government'], power: -2 }
    ],
    t: 'Reduce the Power of all Government groups by 3. Reduce the Power of all Straight non-Government groups by 2.'
  },
  'Energy Crisis': {
    kind: 'bulk_power',
    moves: [
      { align: 'corporate', power: -2 },
      { attr: 'green', power: -1, resistance: -1 }
    ],
    t: 'Reduce the Power of all Corporate groups by 2. Reduce Power and Resistance of all Green groups by 1.'
  },
  'Gun Control': {
    kind: 'bulk_power',
    moves: [
      { aligns: ['violent', 'government'], match: 'all', power: 3 },
      { align: 'criminal', power: 1 }
    ],
    t: 'Increase the Power of all Violent Government groups by 3. Increase the Power of all Criminal groups by 1.'
  },
  'Law and Order': {
    kind: 'bulk_power',
    moves: [
      { align: 'conservative', power: 2 },
      { align: 'straight', power: 2 },
      { aligns: ['conservative', 'straight'], match: 'all', power: 3 }
    ],
    t: 'Increase the Power of all Conservative groups by 2. Increase the Power of all Straight groups by 2. Increase the Power of all Straight Conservative groups by 3.'
  },
  'Political Correctness': {
    kind: 'bulk_power',
    moves: [
      { align: 'liberal', power: 3 },
      { align: 'conservative', maxPower: 1, become: 'criminal' }
    ],
    t: 'Increase the Power of all Liberal groups by 3. All Conservative groups with a Power of only 1 become Criminal as well.'
  },
  'Principia Discordia': {
    kind: 'bulk_power',
    moves: [
      { align: 'weird', resistance: 1, scaleBy: { align: 'weird', count: 'own' } }
    ],
    t: 'Each Weird group in your Power Structure increases its Resistance by 1 for every Weird group you control. So, if there are a total of 5 Weird groups in your Power Structure, each one gets +5 to its Resistance.'
  }
};
const BULK_FXN = {};
for (const k in BULK_FX) { BULK_FXN[norm(k)] = BULK_FX[k]; }

function baseFromFolder(m) {
  if (m.folder === 'Illuminati') return { type: 'illuminati', subtype: null };
  return { type: 'group', subtype: 'organization' }; // Groups folder
}
/* ==== L3b - LAS CINCO CARTAS QUE plan.md APLAZO, Y POR QUE UNA QUEDA FUERA ====

   L3a (BULK_POWER) resolvio la forma "subir/bajar el Poder de TODOS los grupos
   X" con un modificador permanente en el nodo. Las cinco cartas de L3b tienen
   OTRA forma cada una, y por eso cada una recibe su propio kind: el criterio de
   plan.md §0.1 es un kind unico por mecanica, y aqui no hay ni una mecanica
   repetida. Se declara una vez por que no se fusionan:

     268 Good Polls        -> def_triple      x3 al DEFENDER, con caducidad
     418 World Hunger      -> token_wither    dos frases: apaga fichas + -2 Poder
     234 Currency Specul.  -> tripled_once    x3 a UN grupo, para su proxima accion
     355 Resistance is U.. -> res_nullify     anula la Resistencia de UN grupo
     377 Sucked Dry ...    -> (NO IMPLEMENTADA, ver el final de este bloque)

   INTERPRETACIONES DECLARADAS (no existe fallos oficial para ninguna de las
   cuatro; el texto impreso es la unica fuente):

   1. ALCANCE DE 268 ("all your groups of ANY CHOSEN alignment"). El jugador
      elige UNA alineacion, no un grupo. Pero el flujo de la UI elige un NODO,
      no una alineacion, asi que la eleccion se hace apuntando a
      CUALQUIERA de los grupos propios de esa alineacion y el motor toma la
      PRIMERA de sus `nodeAligns`. Es una decision arbitraria y por eso se
      declara: un grupo con dos alineaciones haria que "la primera" dependa del
      orden de impresion de la carta. Alternativa rechazada: un `opts.align`
      propio, que obligaria a construir un segundo flujo de seleccion en la UI
      para UNA carta.
   2. "for defense only" (268) se aplica SOLO a la defensa: en un ataque a
      CONTROL se triplica la Resistencia, y en un ataque a DESTRUIR se triplica
      el Poder con el que se defiende (`defenderPower`), porque ahi el objetivo
      se defiende con su Poder y no con su Resistencia (regla de §25). NO se
      triplica `selfDef` (la auto-defensa), declarado: es un caso que las reglas
      mencionan aparte y la carta no lo nombra.
   3. CADUCIDAD. No hace falta ningun campo nuevo en `S`: el motor ya lleva
      `S.turn`, que se incrementa en `E.beginTurn`. "Until the beginning of
      your next turn" en un turno circular es `S.turn + S.players.length`.
   4. 234 "The Power OR Resistance (your choice)" se resuelve con
      `opts.stat` ('power' por defecto). "for its next action or defense": el
      x3 se borra al GASTAR la ficha del grupo (`spendGroupToken`, que es la
      accion) y al defenderse, este ultimo solo cuando la fuerza se resuelve de
      verdad (`computeStrength(true)`) y NO en `E.previewStrength()`, que solo
      enseña numeros y no puede gastar una carta.
   5. 355 "no Resistance bonus from its masters alignments or special
      abilities" se implementa como un flag propio (`noMasterAlignDefense`) que
      `computeStrength` consulta ANTES de sumar `closenessDefenseBonus`. NO se
      toca `positionBonus`: los +5/+10 de proximidad al Illuminati que rigen son
      justo lo que la carta dice que SE CONSERVA, y `positionBonus` ya los
      calcula.
   6. 418 "cannot get new ones or use their special abilities". Lo de las fichas
      es un predicado NUEVO (`noTokens`) que hay que consultar en CUATRO sitios
      (gastar ficha, buscar grupo que pueda ayudar, TOKEN-GIFT y el reparto
      automatico de fichas de `E.beginTurn`); si se olvida el cuarto, un grupo
      verde apagado recupera su ficha al turno siguiente. Lo de "sus especiales"
      NO se implementa: el motor no tiene sistema de habilidades especiales por
      grupo, asi que no hay nada que apagar. Se declara como no-op.
   7. 418 "Groups which are Liberal and/or Nation" usa la misma gramatica de
      clausulas de L3a (`moves`), con `scope:'all'`: el texto es
      "have their Power reduced by 2" sin "your", asi que afecta a TODOS los
      jugadores (interpretacion ALCANCE de L3a, pero al reves:alli se
      restringio porque las cartas decian "all X groups" siendo cartas de
      refuerzo propio; aqui el texto es inequivoco).

   377 "Sucked Dry and Cast Aside!" NO SE IMPLEMENTA en este lote, con un motivo
   declarado y no con una prisa: sus dos frases son "Multiply the Power of one
   of your groups ... by 4 FOR ONE ACTION ONLY" y "It is THEN considered
   destroyed, but does not count toward any Goal". El unico sitio donde el motor
   sabe que un grupo ha gastado su accion es `spendGroupToken`, y ese helper se
   llama desde DENTRO de recorridos `walk` (force_align recorre la estructura
   gastando fichas) y desde el registro de ataques. `destroyGroup` hace
   `detach()`, que MUTA el array `children` por el que ese `walk` esta
   iterando: destruir ahi puede hacer que el recorrido se salte un hijo. La
   opcion de dejar el x4 sin destruir es peor: seria una carta a medias, que es
   exactamente lo que este audit existe para matar. Hace falta una cola de
   destruccion diferida (`S.pendingBurstDestroy`) con un punto de vaciado claro
   (final de `E.resolveAttack` y de `E.endTurn`), y eso es un lote propio. */
const L3B_FX = {
  'good polls': {
    kind: 'def_triple',
    mul: 3,
    alignFromTarget: true,
    untilNextTurn: true,
    t: 'Play this card at any time. Until the beginning of your next turn, the Power and Resistance for all your groups of any chosen alignment is tripled, for defense only.'
  },
  'world hunger': {
    kind: 'token_wither',
    witherAttr: 'green',
    scope: 'all',
    moves: [
      { align: 'liberal', power: -2 },
      { attr: 'nation', power: -2 }
    ],
    t: 'All Green groups lose their Action tokens and cannot get new ones or use their special abilities! Groups which are Liberal and/or Nation have their Power reduced by 2.'
  },
  'currency speculation': {
    kind: 'tripled_once',
    targetAttr: 'bank',
    mul: 3,
    stat: 'choice',
    t: 'Used this card at any time. The Power or Resistance of any one of your Bank groups is tripled for its next action or defense.'
  },
  'resistance is useless': {
    kind: 'res_nullify',
    requireActionFromAttr: 'media',
    untilCurrentTurn: true,
    t: 'For the rest of the current turn, the target groups Resistance is 0. The target also gets no Resistance bonus from its masters alignments or special abilities. But proximity to its ruling Illuminati still gives the normal +5 or +10. This card must be played by Media group, and counts as the groups action. Requires Media Action'
  }
};
const L3B_FXN = {};
for (const k in L3B_FX) {
  L3B_FXN[norm(k)] = L3B_FX[k];
}

/* ==========================================================================
   L4 - TOKEN-STRIP. Las cartas que dejan a los grupos sin ficha de accion.
   --------------------------------------------------------------------------
   Solo dos cartas de este plan: 350 Reach Out . . . y 270 Gremlins.
   203 Bigfoot, que plan.md ponia aqui, ha sido RECLASIFICADO (ver §45): es
   type=resource, de modo que su texto impreso es su HABILIDAD ESPECIAL
   permanente y no un robo de fichas, y sus dos clausulas ("puede cancelar
   CUALQUIER accion de un grupo Media" y "+3 al intentar controlar un grupo
   Green") necesitan un registro de acciones que el motor no tiene. Pasa al
   trabajo de Resources (familia L12), no a este.

   MECANICA UNICA. El efecto de las dos cartas es el mismo sin mas: poner
   tokens = 0 en cada nodo que encaje. Por eso comparten un unico `kind` y
   se distinguen solo por calificadores, exactamente como los 11 token_gift
   de L1 compartian kind con un calificador de alineacion o atributo.
   Anadir una carta a esta familia es anadir DATOS, no codigo.

   CALIFICADORES
     stripAttr      atributo exigido a los grupos (350 no exige ninguno)
     stripPlayers   'rival+own'  el rival elegido Y tus propios grupos
                    'all'        cualquiera, sin distincion
     ownToo         true        obligatoriamente los grupos del controlador
     illumAction    true        el coste es una accion del Illuminati
     canTakeResource true       la carta tiene ademas un modo de.robo de
                                 Resource (modo 'takeResource')

   DECLARACIONES DE INTERPRETACION (no existe fallo oficial para ninguna)
   1. ALCANCE DEL RIVAL. El flujo de seleccion de objetivo de la UI elige un
      NODO, no un jugador, asi que el rival se deduce con
      findOwnerPid(targetUid). 350 RECHAZA un objetivo propio, porque su
      texto dice "of any one of your rivals"; la mitad "your own groups" es
      automatica y no necesita objetivo. 270 no imprime ni "your" ni
      "rivals", asi que es 'all': el mismo autor que escribe esas dos
      frases cuando las quiere ("your own groups", "any one of your
      rivals") demuestra que cuando no las escribe es deliberado.
   2. RESOURCES INTOCABLES, por construccion. Un Resource nunca es un nodo de
      la estructura: vive solo en pl.resources. Por eso 350 ya cumple su
      "(but not the Resources)" sin tocar una linea: walk() no lo visita.
   3. MODO 2 DE 270 PENDIENTE. "cancel its action if the action was a use of
      its Power" es una ANULACION de una accion ya ejecutada, es decir un
      rollback. El motor no registra que hizo un grupo, solo que gasto una
      ficha, asi que una anulacion no tiene nada que deshacer todavia. Se
      implementara cuando exista el registro de acciones (mismo motivo por el
      que 377 Sucked Dry se aplaza en §44.6).
   4. "GADGET RESOURCE" NO SE PUEDE FILTRAR. El mazo no tiene clasificacion
      gadget/artifact: de 35 Resources, 34 tienen subtype null y 1 es
      bulk_power. El filtro por subtipo haria el modo INJUGABLE, asi que el
      modo 3 toma cualquier Resource del rival, y se declara aqui que el
      calificador impreso se ha loses a proposito en vez de fingir.
   5. "SOLO AL FINAL DE TU TURNO" DE 350 NO SE PUEDE APLICAR. El modelo de
      fases del motor tiene setup/begin/main/attack/gameover y NO tiene
      sub-fase de final de turno; E.endTurn exige phase==='main' y no hay
      ningun momento posterior dentro del turno en el que jugar una Plot. Se
      implementa lo exigible (turno propio + accion del Illuminati) y se
      declara la restriccion impresa como NO APLICADA por el motor, no como
      olvidada.
   6. NINGUNA DE LAS DOS IMPRIME "at any time", asi que ninguna entra en la
      lista instant de E.playPlot: son cartas de turno propio.
   7. ROBO DE FICHAS != INCAPACIDAD. Se pone tokens = 0 (un valor), NO se
      pone la marca noTokens. Un grupo al que le han robado la ficha puede
      volver a recibirla, que es justo lo que distingue a esta familia de
      418 World Hunger, que si deja la marca permanente.
   ========================================================================== */
const L4_FX = {
  'reach out . . .': {
    kind: 'token_strip',
    stripPlayers: 'rival+own',
    ownToo: true,
    illumAction: true,
    t: 'Reach Out . . . Remove all Action tokens from the Groups (but not the Resources) of any one of your rivals. You must also remove any remaining Action tokens from your own groups. You may play this card only at the end of your turn. It requires an action by your Illuminati. Requires Illuminati Action'
  },
  'gremlins': {
    kind: 'token_strip',
    stripAttr: 'computer',
    stripPlayers: 'all',
    canTakeResource: true,
    t: 'Gremlins do not exist! This card can be used to remove the Action token from any Computer groups, or to cancel its action if the action was a use of its Power. Alternatively, play this card to force a rival to put one Gadget Resource back in his hand.'
  }
};
const L4_FXN = {};
for (const k in L4_FX) {
  L4_FXN[norm(k)] = L4_FX[k];
}
/* ==== L5a - ATTACK BOOST: "+N to an Attack to Destroy/Control of X" ====
 *
 * plan.md lista L5 con 11 nombres, pero al medir cada carta SALEN solo
 * TRES que sean de verdad "+N a un ataque en curso" con `E.playPlot`. El resto
 * se reclasifico (ver §45 para el precedente de 203 Bigfoot, y §44 para 377):
 *
 *   189 Albino Alligators  -> NO es boost de ataque: da +10 Poder O Resistencia
 *                              a un grupo Weird tuyo, por una accion o hasta el
 *                              fin del turno. Es un delta de NODO con caducidad
 *                              => su propio lote mas adelante (L5c).
 *   205 Bimbo at Eleven    -> +5 a un ataque a destruir contra una Personality
 *                              MASCULINA y desde un grupo Media. El mazo NO tiene
 *                              campo `gender` en NINGUNA de sus 421 cartas, asi
 *                              que "male" no se puede autorizar => APLAZADO
 *                              (hallazgo de datos, ver §46).
 *   254 Faction Fight     -> exige "played along with a duplicate card for any
 *                              Group controlled by one of your rivals": necesita
 *                              combinacion de cartas + registro de duplicados
 *                              (lote L11) y su texto impreso esta TRUNCADO a
 *                              media frase ("bul the attack is") => APLAZADO.
 *   255 Fear and Loathing  -> cambia la aritmetica GLOBAL de alineaciones
 *                              (+8/-8 en vez de +4/-4). No es un boost: es una
 *                              regla permanente que modifica `computeStrength`
 *                              => su propio lote (L5b).
 *   311 Mercenaries,
 *   358 Rogue Boomer,
 *   373 Spear of Longinus -> `type=resource`: su texto es una HABILIDAD
 *                              PERMANENTE que se usa como accion mas adelante
 *                              ("Can act once per turn"), no un boost al jugarse.
 *                              Se reclassifican al lote de Resources (con 203).
 *   377 Sucked Dry...     -> sigue aplazado desde L3b (§44.6).
 *   419 World War Three   -> `subtype=goal`, ya es `kind='goal'` => lote de Goals.
 *
 * LAS TRES QUE SI SON DE ESTA FAMILIA, y por que comparten UN SOLO kind:
 * las tres son "+N a un ataque YA declarado", asi que todas empujan el mismo
 * dato (`A.boosts`) y todas necesitan las mismas tres cosas: un ataque abierto,
 * comprobar el calificador impreso y pagar el coste impreso. Solo cambian los
 * CALIFICADORES, que son DATOS (mismo patron que las 11 cartas de L1 con un
 * unico kind `token_gift`).
 *
 * DECLARACIONES DE INTERPRETACION (ningun arbitraje oficial existe para ellas):
 *
 * 1. ALCANCE DEL CALIFICADOR: se comprueba SIEMPRE, nunca se ignora. Si el
 *    ataque no encaja, la carta se RECHAZA con el motivo oficial, no se gasta y
 *    no hace nada. Es la misma disciplina que P1-017 en los nodos: el
 *    calificador se evalua contra el NODO atacante/objetivo, no contra la carta
 *    sola (un grupo que Dictatorship volvio violent sigue siendo violent).
 * 2. "Destroy the Lawyers" (391) es un CALIFICADOR POR CARTA CONCRETA, no por
 *    subtype: la carta 79 "Lawyers" es un group/organization concreto con
 *    `power:null` y `align:["criminal"]`. Por eso el campo es `targetCardId` y
 *    no `targetSubtype`.
 * 3. "to your Illuminati" (381) se comprueba contra el TIPO de la carta del
 *    atacante (`type==='illuminati'`), no contra un id: el mazo tiene 18
 *    Illuminati distintos y ningun ataque lleva un id de estos.
 * 4. "It cannot be used with Assassinations or Disasters" (415) se cumple POR
 *    CONSTRUCCION y por eso NO se declara campo: un Assassination o un Disaster
 *    NO crean `S.attack` (son ataques instantaneos de `E.playPlot`), asi que
 *    `case 'attack_boost'` solo puede alcanzarse con `A.type` 'control' o
 *    'destroy'. Un campo `noAssassination` seria decorativo.
 * 5. "a single direct attack" (381): el +10 vive EN el objeto del ataque
 *    (`A.boosts`), que muere con el. Por eso es de un solo uso sin estado que
 *    limpiar, igual que las cartas "+10" de §26 (`case 'boost10'` modo
 *    'attack'): el "+10 no se reutiliza" se cumple solo.
 * 6. Valor dependiente del objetivo (415): "+15 ... a Personality, o +10 a
 *    cualquier otro Group". El valor se elige AL JUGAR LA CARTA leyendo el
 *    subtype del nodo objetivo del ataque abierto, no en el momento de tirar los
 *    dados. Razon: la eleccion oficial es del jugador que juega la carta.
 * 7. "he cannot be returned to play by any means" (415): el ataque con exito ya
 *    destruye al objetivo, y eso lo hace `destroyGroup` (misma via que cualquier
 *    destruccion). Lo que la carta AÑADE es que ese duplicado no debe volver a
 *    jugarse nunca, y eso necesita un REGISTRO de cartas retiradas del juego
 *    que todavia no existe: la familia que lo consumiria (220 Clone, 287
 *    Imposter, 227 Counter-Revolution, 309 Media Blitz, "jugar un duplicado de un
 *    grupo destruido") es L11 y esta sin implementar. Por eso NO se declara
 *    ningun campo para esta clausula: un campo que nadie lee seria exactamente
 *    el defecto P1-026 (`A.privilege` declarado y nunca consumido). Queda
 *    declarado como PENDIENTE de L11.
 */
const L5_FX = {
  'swiss bank account': {
    kind: 'attack_boost', boostValue: 10, illumOnly: true,
    t: 'Play this card at any time to give +10 Power to your Illuminati for a single direct attack. This cannot be used for Global Power.'
  },
  "the first thing we do, let's kill all the lawyers": {
    kind: 'attack_boost', boostValue: 20, atkType: 'destroy', targetCardId: 'lawyers',
    t: "Gives a +20 to any Attack to Destroy the Lawyers. The player using this card must say solemnly, Of course, many lawyers are very nice people, and they are vital to the protection of our freedoms. Try to keep a straight face."
  },
  'whispering campaign': {
    kind: 'attack_boost', atkType: 'destroy', boostBySubtype: { personality: 15, other: 10 },
    requireActionFromAttr: 'media',
    t: 'This card requires an Action from a Media group. It gives +15 in any Attack to Destroy a Personality, or +10 in any Attack to Destroy any other Group. It cannot be used with Assassinations or Disasters. If a Whispering Campaign succeeds against a Personality, he is considered destroyed, but not dead just permanently out of public life. Thus, he cannot be returned to play by any means! Requires Media Action'
  },
  'revolution!': {
    kind: 'attack_boost', atkType: 'any', targetAttr: 'nation',
    boostValue: 10, boostVsDictatorship: 20, payNotTheAttackers: true,
    t: 'Play this card on any attack, either to destroy or control, against a Nation. It gives a +10 bonus to the attack, or a +20 bonus against a Dictatorship. Playing this card requires an action by a group other than those actually attacking the Nation. Requires Action'
  }
};
const L5_FXN = {};
for (const k in L5_FX) {
  L5_FXN[norm(k)] = L5_FX[k];
}
/* ==== L5b - ALINE-RULE (255 Fear and Loathing) ==========================

   REGLA GLOBAL DE COMBATE. No es un bonus a un ataque ni a un grupo: cambia
   la MAGNITUD con la que las alineaciones comparadas valen, y el cambio
   aplica a TODO el juego mientras la carta este en juego.

   Texto impreso (verbatim):
     "Paranoia increases worldwide. Identical alignments now give +8 on any
      attempt to control, and -8 on any attempt to destroy. The reverse is
      true for opposed alignments."

   INTERPRETACIONES DECLARADAS (no existe ruling oficial sobre la durata):

   1. LA MAGNITUD ES UNA CONSTANTE GLOBAL, no un bonus. La regla oficial
      (inwo_rules_extracted.txt:487-493) dice "+4 por cada alineacion
      identica" y "-4 por cada alineacion opuesta". Esta carta no anade una
      cifra nueva al total: SUSTITUYE el 4 por un 8. Por eso el motor solo
      necesita leer un numero del estado, `S.alignRule.mag`, en los DOS
      bucles de alineaciones de computeStrength. Los SIGNOS no cambian:
      - control: identicas +mag, opuestas -mag
      - destroy: identicas -mag, opuestas +mag   (el "the reverse is true")
   2. DIRECCION: el texto dice "+8 on any attempt to control, and -8 on any
      attempt to destroy" para las IDENTICAS, y "the reverse is true for
      opposed alignments". Es exactamente la tabla de arriba. No hay lectura
      alternativa razonable.
   3. DURACION: el texto no pone fecha. Las cartas que cadenan lo dicen
      ("for the rest of the current turn", "until the beginning of your next
      turn"). Aqui no hay plazo, asi que el efecto dura el resto de la
      partida y la carta se EXPONE en la mesa (pl.exposedPlots) en vez de
      ir al descarte: es la regla de inwo_rules_extracted.txt:223 ("A Plot is
      'in play' if it is left on the table to mark an ongoing effect"), la
      misma que usan las cartas "+10" y las Cartas de Objetivo. P1-025 ya
      saca del descarte lo que este en exposedPlots, asi que no hace falta
      tocar el descarte.
   4. SIN COMPROBACION DE UNICIDAD: al exponerse, la carta sale del mazo, y
      cada carta de este mazo es unica, asi que no puede haber una segunda
      copia en la mano. Escribir el estado dos veces seria idempotente.
   5. NO ES "at any time": el texto no lo dice, luego la carta exige turno
      propio y NO entra en la lista `instant` de E.playPlot.
   6. LIMITACION DECLARADA: los ataques instantaneos (Assassinations,
      Disasters, E.instantAttack) NO pasan por computeStrength -- calculan
      su fuerza en announcePlotInstantAttack / E.instantAttack y nunca
      Incorporaron el termino de +/-4 por alineacion. Por tanto 255 no les
      afecta. No es un olvido de esta carta: es que la alineacion nunca
      contou ahi en este motor.
   7. "any two Fanatic Groups are opposite to each other" (oficial,
      :487-493 y :370-377) sigue sin implementarse en isOpposite(); queda
      como brecha declarada desde §20 y esta carta no la arregla.

   Un campo que nadie lee seria exactamente el defecto P1-026, asi que antes
   de declararlo se comprobo que el motor lo consume en los dos bucles.  */
const L5B_FX = {
  'fear and loathing': {
    kind: 'align_rule',
    alignMag: 8,
    t: 'Paranoia increases worldwide. Identical alignments now give +8 on any attempt to control, and -8 on any attempt to destroy. The reverse is true for opposed alignments.'
  }
};
const L5B_FXN = {};
for (const k in L5B_FX) {
  L5B_FXN[norm(k)] = L5B_FX[k];
}
/* L5c - ALBINO ALLIGATORS (189) y el ULTIMO delta con caducidad por turno.
 *
 * ESTA CARTA NO ES UN BONUS SOBRE UN ATAQUE (eso es L5a, `attack_boost`): es
 * un DELTA SOBRE EL PROPIO GRUPO. El plan lo decia exactamente asi ("es un
 * DELTA sobre el grupo, no un bonus sobre un ataque") y por eso tiene su
 * propio kind. Se apoya en los dos precedentes ya pagados:
 *   - 268 Good Polls (`def_triple`) por la CADUCIDAD por turno en el NODO con
 *     un unico vaciado centralizado en `expireTurnFlags()`;
 *   - 234 Currency Speculation (`tripled`) por el consumo cuando el grupo
 *     GASTA su ficha de accion (se limpia en `spendGroupToken`).
 * Aqui se combinan las dos duraciones, y por eso el NODO lleva un SOLO campo
 * `timedBoost` con `mode` en vez de dos campos casi iguales.
 *
 * INTERPRETACIONES DECLARADAS (7). No existe ninguna regla oficial sobre esta
 * carta, asi que se declara cada lectura:
 *
 * 1) "Power or Resistance (your choice)" es ELECCION DEL JUGADOR y por eso NO
 *    es un calificador de la carta: se elige con `opts.stat` al jugarla. Un
 *    calificador en `gen_cards.js` que el motor nunca lee seria exactamente el
 *    defecto P1-026 (`A.privilege`).
 * 2) Los dos modos ("If used with an action" / "If used for defense") NO son
 *    otra eleccion: los decide el CONTEXTO, y el contexto que el motor puede
 *    observar es si hay un ataque abierto contra ese grupo. Con un ataque
 *    abierto del que el grupo es el OBJETIVO, el modo es DEFENSA. En cualquier
 *    otro caso es ACCION.
 * 3) "must be played when that action is first declared" se implementa como:
 *    en modo ACCION el grupo objetivo TIENE que conservar su ficha de accion.
 *    El motor declara y ejecuta una accion en un solo paso (`E.declareAttack`
 *    gasta la ficha y `E.resolveAttack` tira los dados), asi que no existe un
 *    instante intermedio al que "volver" a jugar la carta. La ficha disponible
 *    es la comprobacion mas fiel disponible, y si no la tiene la carta se
 *    RECHAZA con el motivo impreso en vez de quedarse colgada hasta la
 *    siguiente vez que el grupo tenga ficha.
 * 4) "counts only for that action": el delta de modo ACCION se borra en
 *    `spendGroupToken`, igual que hace `tripled` con 234. No puede sobrevivir a
 *    la accion que justifico jugarla.
 * 5) "the bonus lasts until the end of the current turn": `untilTurn=S.turn`.
 *    Es el mismo criterio que uso 355 "Resistance is Useless!" ("For the rest
 *    of the current turn"), y lovacianza `expireTurnFlags()` en el mismo sitio,
 *    de modo que las tres caducidades por turno del motor se vacian juntas.
 * 6) "does not count toward Goals" NO SE IMPLEMENTA, y se declara en vez de
 *    inventarse un campo: para cumplirlo haria falta saber QUE ATAQUE uso este
 *    bonus, es decir un registro de actuaciones, que es el mismo hueco que
 *    bloquea 377 (L3b) y el "permanently out of public life" de 415 (L5a). El
 *    grupo sigue muriendo por `destroyGroup` exactamente igual que cualquier
 *    otro, que es la parte del texto que si se cumple.
 * 7) "any Weird group you control": el filtro es la alineacion WEIRD (no un
 *    atributo). El mazo tiene 13 atributos y 10 alineaciones, y `weird` es una
 *    alineacion: 22 grupos del mazo la tienen, asi que el calificador nunca es
 *    vacio. Es el mismo contrato que `giftAlign` de L1.
 */
const L5C_FX = {
  'albino alligators': {
    kind: 'group_boost_timed',
    align: 'weird',
    value: 10,
    t: 'Play this card at any time to give +10 Power or Resistance (your choice) to any Weird group you control. If used with an action, it must be played when that action is first declared, and counts only for that action. If used for defense, the bonus lasts until the end of the current turn and does not count toward Goals.'
  }
};
const L5C_FXN = {};
for (const k in L5C_FX) {
  L5C_FXN[norm(k)] = L5C_FX[k];
}

/* ============================================================================
 * L6 - NEGAR UN EVENTO: las cartas que dicen "that card has no effect",
 * "that attack becomes a failure" o "he must return it to his hand".
 *
 * Al escribir este bloque se ha medido el `type` de las 10 cartas de L6 y el
 * resultado NO es el que plan.md asumia. Se reparte asi:
 *
 *   210 Botched Contact .................. IMPLEMENTADA (takeover_return)
 *   359 Sabotage ......................... IMPLEMENTADA (takeover_return)
 *   278 Hex ............................... IMPLEMENTADA (resource_destroy)
 *   259 Foiled! .......................... IMPLEMENTADA (force_discard_exposed)
 *   356 Revolution! ....................... ANADIDA a la familia attack_boost
 *                                            que YA existe de L5a (§46), con
 *                                            dos calificadores nuevos
 *
 *   224 Computer Security ............... se aplaza
 *   230 Cover-Up ........................ se aplaza
 *   283 Hoax ............................ se aplaza
 *   363 Secrets Man Was Not Meant to Know  se aplaza
 *   222 Combined Disasters .............. se aplaza
 *   372 Spasm of Violence ............... se aplaza
 *
 * Motivo UNICO de los cuatro aplazados, y no es de este lote: las cuatro dicen
 * "that card has no effect" sobre una Plot YA RESUELTA. Deshacer un
 * efecto ya aplicado es exactamente el hueco que ya bloqueo la carta 276 Hat
 * Trick en §38.5 ("necesita un undo transaccional de una Plot ya resuelta").
 * En este motor `E.playPlot` es monofasico: el mismo `switch` que valida la
 * carta ejecuta su efecto y solo entonces devuelve. Convertirlo en bifasico
 * (anunciar / aplicar, como ya se hizo dos veces con los ataques en §33 y §37)
 * es un refactor de las 25 ramas del switch con riesgo de regresion real, y
 * ademas habria que devolver el coste de la carta anulada ("except to discard
 * the cards and actions spent on it", inwo_rules_extracted.txt:924-931). Se
 * declara la limitacion y se sigue; no se finge una semiproximidad.
 *
 * Motivo UNICO de 222 y 372: "You must play both of the Disaster cards, as
 * well" es una combinacion de cartas en una sola jugada. El motor juega una
 * carta por llamada. Es el mismo subsystem que necesita la carta 254 Faction
 * Fight ("Played along with a duplicate card"), que ya esta declarado
 * aplazado, asi que las tres van juntas al lote de duplicados.
 *
 * INTERPRETACIONES DECLARADAS (7):
 *
 *  1. "when a rival plays a Group for an automatic takeover" se engancha en
 *     `E.autoTakeover` DESPUES de que `placeUnder` tenga exito, que es cuando
 *     el grupo esta en la mesa y por tanto "esa Group to his hand" tiene
 *     sentido. No se engancha al INTENTO fallido: en este motor un takeover
 *     fallido lanza y la carta se queda en la mano del rival, asi que devolverla
 *     seria un no-op. (La misma razon por la que 412 Vultures quedo bloqueada
 *     en §38.5.)
 *
 *  2. 210 y 359 comparten `kind` porque su efecto es IDENTICO: el grupo vuelve
 *     a la mano de quien lo puso. Solo se diferencian en el coste y en un
 *     efecto adicional. Es el mismo criterio que las 11 cartas de L1
 *     TOKEN-GIFT y las 2 de L4 TOKEN-STRIP.
 *
 *  3. 210 "pick another card for automatic takeover that turn" NO se anula el
 *     gasto del takeover: el takeover sigue CONSUMIDO por el rival y lo que se
 *     le permite es elegir OTRA carta. Se declara asi porque es lo que dice el
 *     texto, y porque 359 (que si dice "cannot make an automatic takeover that
 *     turn") es la que bloquea de verdad.
 *
 *  4. 359 "group(s) with total Power of 6 or more, at least one of which shares
 *     an alignment with the Group your rival is trying to control" se comprueba
 *     contra la CARTA que se estaba colocando, leida del nodo recien creado. Y
 *     "either your Illuminati" se paga con UNA ficha, igual que en las nueve
 *     cartas force_align de §40.
 *
 *  5. 278 "A Magic Resource" NO se puede filtrar: el mazo no tiene clasificacion
 *     de Resources (34 de 35 tienen `subtype: null`, medido en L4). Se declara
 *     y el objetivo es cualquier Resource del rival. Es el mismo motivo por el
 *     que en L4 se solto el "Gadget Resource" de la carta 270. En cambio el
 *     COSTE si es filtrable, porque "a Magic group" usa el ATRIBUTO `magic`,
 *     que si existe en el vocabulario de 13.
 *
 *  6. 259 descarta por `discardPlot()`, el unico punto por el que una Plot
 *     entra en la pila (P1-025). Consecuencia deliberada: la Plot que se ve
 *     obligada a descartar Foiled! SI puede ser robada despues por Stealing the
 *     Plans, que dice "immediately after someone else discards a Plot card".
 *     By-passing el punto unico habria creado una segunda via de descarte.
 *
 *  7. 259 dice "one exposed Goal card", asi que el filtro es `subtype==='goal'`
 *     DENTRO de `pl.exposedPlots`, no "cualquier Plot expuesta". Se comprueba
 *     al responder, no al cerrar, para que la ventana pueda seguir abierta para
 *     otro jugador igual que hace Embezzlement con su pago.
 *
 * LIMPIEZA DE OCR en los `t:`: se deshacen los cortes de linea ("privi-leged")
 * y las letras duplicadas tipicas del OCR ("nval" -> "rival", "lliluminati" ->
 * "Illuminati"). El texto impreso es el de la carta; el OCR no es la fuente.
 * ========================================================================== */
const L6_FX = {
  'botched contact': {
    kind: 'takeover_return', alsoBlocks: false, payAnyGroup: true,
    t: 'Use this card when a rival plays a Group for an automatic takeover. He must return that Group to his hand, and pick another card for automatic takeover that turn. Playing this card requires an action from one of your groups. Requires Action'
  },
  'sabotage': {
    kind: 'takeover_return', alsoBlocks: true, payPower: 6, payShareAlign: true,
    t: 'Use this card when a rival plays a Group for an automatic takeover. He must return that Group to his hand. He cannot make an automatic takeover that turn. Playing this card requires an action(s) from either your Illuminati, or group(s) with total Power of 6 or more at least one of which shares an alignment with the Group that your rival is trying to control. Requires Action'
  },
  'hex': {
    kind: 'resource_destroy', notDuringPrivileged: true, payAttr: 'magic', payMinPower: 3,
    t: 'Play this card at any time except during a privileged attack. A Magic Resource controlled by a rival is destroyed. Discard its card. This card requires an action by your Illuminati, or by a Magic group with a Power of 3 or more. Requires Magic or Illuminati Action'
  },
  'foiled': {
    kind: 'force_discard_exposed', requireActionFromAttr: 'media',
    t: 'You may force any rival to discard one exposed Goal card. This card may be used at any time, but requires an action from a Media group. Requires Media Action'
  }
};
const L6_FXN = {};
for (const k in L6_FX) {
  L6_FXN[norm(k)] = L6_FX[k];
}

/* ==== L7 - INTRUSION EN PLOTS OCULTOS ====
 *
 * Estas cuatro cartas hacen lo mismo en essence: dan acceso a las Plot cards
 * ocultas de un rival. Lo que cambia es QUE PUEDES HACER con lo que ves, y eso
 * es lo que las separa en tres `kind` distintos mas una carta que se juega
 * DENTRO de la ventana para impedirla:
 *
 *   peek_steal  (303 Logic Bomb)        robar UNA Plot oculta, y EXPONERLA
 *   peek_expose (322 Mutual Betrayal)   exponer tantas de el como tuyas
 *   peek_rob    (386 The Auditor...)    robar UNA o exponerlas TODAS
 *   peek_block  (242 Double-Cross)      la juega un RIVAL para cancelar el espionaje
 *
 * 304 March on Washington queda FUERA de este lote: "Play this card along with
 * a Plot card that requires an action or actions" es COMBINACION de cartas en
 * una sola jugada, y el motor juega una carta por llamada. Mismo subsistema que
 * ya dejo fuera a 254 Faction Fight, 222 Combined Disasters y 372 Spasm of
 * Violence. No se falsea ninguna de las dos mitades.
 *
 * INTERPRETACIONES DECLARADAS (no hay regla oficial que las resuelva):
 *
 * 1. QUE ES "UNA Plot OCULTA". En el juego fisico son las Plot cards de la
 *    mano de un rival que NO estan exposed. Aqui `pl.exposedPlots` es la lista
 *    de Plot cards dejadas sobre la mesa como marcador, y la mano es `pl.hand`,
 *    asi que "oculta" = cualquier indice de `S.players[rivalPid].hand` cuya
 *    carta sea `type==='plot'` y que no este en su `exposedPlots`.
 *
 * 2. "LOOK AT" ES UNA ELECCION, NO UN EFECTO. En el juego fisico el jugador
 *    mira el abanico con la mano. En esta version web la revelacion no puede existir tal cual
 *    (el azar y las manos rivales no se dibujan para quien las mira), y
 *    la traduccion funcional es la que declara plan.md: REVELAR LA LISTA por
 *    indice y que el jugador elija. Por eso la ventana `S.pendingPeek` no
 *    aplica nada al jugarse la carta: la aplica al CERRARSE, con la eleccion
 *    que el jugador ha hecho. Es el mismo contrato de dos pasos que las otras
 *    tres ventanas de reaccion del motor.
 *
 * 3. EL RIVAL SE ELIGE POR `opts.rivalPid`, y si no se pasa se toma el primer
 *    rival que tenga al menos una Plot oculta. Es la MISMA tecnica que 268 Good
 *    Polls (`alignFromTarget`) y que la correccion P1-034a de 278 Hex
 *    (elegir deterministamente cuando la UI no puede pasar el objetivo). No se
 *    inventa un selector de jugadores nuevo.
 *
 * 4. 303 "you must expose that card". En el juego fisico "expose" tiene
 *    dos significados: dejar la carta sobre la mesa, o simplemente hacer que
 *    el rival se entere de lo que has cogido. Aqui solo cabe el segundo: una
 *    carta no puede estar a la vez en la mano de quien la robo y expuesta
 *    sobre la mesa. Ademas el motor ya tiene `pl.exposedPlots` para el primer
 *    significado (una Plot que se deja como marcador de un efecto continuo,
 *    y P1-025 la saca de la mano del todo). Se DECLARA que la carta robada se
 *    entrega a la mano del jugador y que la exposicion se registra en el
 *    registro publico `pl.revealedBy`, porque es informacion que ya no se
 *    puede deshacer con una carta distinta y por tanto no es informacion
 *    secreta. Se declara porque el texto impreso obliga a algo y esta es la
 *    unica lectura que el motor puede sostener de verdad.
 * 5. 322 "expose any or all of them, as long as you also expose an equal
 *    number of your own Plots": se declara EXPONER COMO MINIMO una si el rival
 *    tiene Plot ocultas, porque la eleccion es del jugador y el motor no puede
 *    exigirle una decision; el limite superior es min(ocultas del rival, Plots
 *    propias sin exponer). Exponer cero de ambos lados es legal: "you MAY".
 *
 * 6. 242 Double-Cross "Your opponent loses the card which let him spy on you,
 *    and actions that powered it": el motor ya cobra el coste de la carta
 *    espia en el momento de jugarla (P1-022), asi que "pierde las acciones que
 *    la Movieron" ya es cierto y no hay que devolver nada. Perder la carta
 *    espia tambien es automatico: una carta jugada va a `S.plotDiscard` por
 *    `discardPlot` (P1-025). Lo que hace 242 es CANCELAR la ventana antes de
 *    que se revele nada, que es su unico efecto real ("He does not get to look
 *    at (or steal) any of your cards after all").
 *
 * 7. 386 "This card may only be used by the Network or a Computer group, or by
 *    a Bank group": son TRES pagadores distintos, dos por atributo (`computer`,
 *    `bank`) y uno por Illuminati (la Network, `effect.code==='network'`).
 *    El mismo patron que 278 Hex, donde el atributo filtra y el Illuminati paga
 *    un token.
 */
/* ---------------- L8a — MANIPULACION DE MAZO Y ROBO (361, 388, 411) ----------------
 *
 * Las tres cartas viven en la misma familia de motor (`deck_manip`) pero son tres
 * operaciones distintas sobre el mazo de Plot / el de Groups. Se agrupan aqui porque
 * comparten las dos piezas que hay que construir y que hasta §51 no existian:
 *
 *  A) TOP OF DECK. En este motor "la cima" es `pop()` (ver drawFrom, ~1054): el mazo
 *     se llena con unshift y se reparte con pop. 411 saca de la CIMA de SU mazo de
 *     Plot cards y las QUEMA ("removing them permanently from play" = fuera del
 *     juego, NO al descarte); 388 saca de la CIMA del mazo de Groups y las DESCARTA
 *     (al descarte, que si se rebaraja). El helper nuevo es `topOfDeck` y lo decide
 *     el llamante, porque las dos salidas son distintas.
 *
 *  B) TOKEN DE ACCION EXTRA. 388 y 411 imprimen, ambas: "For each [Group|Plot] you
 *     discard, you may place one extra Action token on one of your own Groups. No
 *     Group may get more than one extra Action token from this card." El motor ya
 *     GASTABA fichas de grupo (spendGroupToken) y las PONIA al empezar el turno
 *     (beginTurn, ~1015), pero no tenia ninguna forma de darMAS: las fichas extra
 *     eran un hueco total. Nace aqui `placeBonusAction`, y con ella la segunda
 *     ficha por grupo que exige la letra ("no more than one ... from this card").
 *
 * DECISIONES DE LECTURA (imprescindibles para no perderlas):
 *
 * 1. 361 Savings & Loan Scam: "Play this card at ANY TIME. Using this card is an
 *    action for ONE GROUP." Es decir, no es el turno de quien la juega: la gasta
 *    una ficha de grupo YA colocada, de ahi `anyTime:true` + `payGroupAction:true`
 *    y no entra en la lista `instant` por su cuenta... salvo que el gate de
 *    `E.playPlot` solo mira el KIND. Por eso la anado a la lista instant CON
 *    CONDICION (`deck_manip && anyTime`), no a pelo: si la metiera sin condicion,
 *    388 y 411 (ownTurn) quedarian jugables fuera de turno.
 *
 * 2. "Discard this card" (361) no necesita codigo propio: el final de `E.playPlot`
 *    manda toda Plot jugada al descarte (`discardPlot`, P1-025). Se cumple solo.
 *
 * 3. 388/411 imprimen "just after you place Action tokens". El motor no lleva
 *    bandera de "ya coloque las fichas de este turno", asi que lo que se exige es
 *    lo unico comprobable: fase principal y turno propio (`ownTurn:true`, que cae
 *    en el `requireOwnMain` del gate). Queda anotado en el backlog del §52.
 *
 * 4. 388: "You may ALSO discard the top card(s) from your Groups deck, as long as
 *    the TOTAL is ten or less." El techo de 10 es SUMA de mano + cima, no de cada
 *    fuente: por eso el dato es `maxTotal` y no `maxHand`/`maxDeck`.
 *
 * 5. 388: "For each GROUP you discard" cuenta los Groups descartados de la mano Y
 *    los de la cima del mazo (todos Groups de salida), y NO cuenta los Resources
 *    descartados de la mano ("Groups and/or Resources" da token; "each Group" no).
 *    Los Resources descartados van igualmente a `S.groupDiscard`, porque en el
 *    motor los Resources son fichas de grupo (`group`/`resource` se reparten del
 *    mismo `S.groupDeck`) y ese es el unico descarte que existe para ellos.
 *
 * 6. "you MAY place" = opcional, asi que `opts.bonusUids` puede venir vacio y el
 *    motor no obliga a colocar nada; lo que obliga es el techo (uno por grupo).
 */
const L8A_FX = {
  'savingsloanscam': { kind: 'deck_manip', mode: 'draw', anyTime: true, payGroupAction: true, drawPlot: 3, t: 'Play this card at any time. Using this card is an action for one group. Discard this card and draw three Plot cards from your deck. Requires Action' },
  'thebigsellout': { kind: 'deck_manip', mode: 'sellout', ownTurn: true, handTypes: ['group', 'resource'], maxTotal: 10, bonusMaxPerGroup: 1, t: 'Play this card during your own turn, just after you place Action tokens. You may pick up to ten Groups and/or Resources from your hand and discard them. You may also discard the top card(s) from your Groups deck, as long as the total is ten or less. For each Group you discard, you may place one extra Action token on one of your own Groups. No Group may get more than one extra Action token from this card. Requires Discard' },
  'voodooeconomics': { kind: 'deck_manip', mode: 'burn', ownTurn: true, burnMax: 10, bonusMaxPerGroup: 1, t: 'Play this card during your own turn, just after you place Action tokens. You must spend your Illuminati action. Discard up to ten Plot cards from the top of your deck, removing them permanently from play. For each one you discard, you may place one extra Action token on one of your own Groups, except your Illuminati. No Group may get more than one extra Action token from this card. No player may use this card more than once a game. Requires Illuminati Action and Discard' }
};
const L8A_FXN = {};

/* ---------------- L8b: ganchos de robo (233, 367) ----------------
 * Resources PASIVOS. No hacen nada en el momento de colocarse: cambian lo que
 * ocurre la proxima vez que su dueno roba. Por eso el kind es `draw_hook` y el
 * efecto viaja DENTRO del effect (`hook`), porque es lo que el motor guarda en la
 * entrada `pl.resources[]` al colocarlos.
 *   hook.deck   'plot' | 'group' | 'plotOrGroup'  -> a que mazo se aplica
 *   hook.pick   cuantas cartas de la mira y entre cuales elige (233: 3, 367: 1)
 *   hook.rest   'topOrBottom' -> donde van las que NO elige (solo 233)
 *   hook.alt    'bottom'      -> carta alternativa sin mirar (solo 367)
 * OJO: el hook NO se consume. Las dos cartas imprimen "Unique Magic Artifact" y
 * "Whenever you draw a Plot card", o sea que dura mientras el Resource este
 * enlazado. */
const L8B_FX = {
  'crystalskull': { kind:'draw_hook', hook:{ deck:'plot', pick:3, rest:'topOrBottom' },
    t:'Whenever you draw a Plot card, you may look at the top three cards in your deck and pick the one you want. You may replace the other two either on the top of the deck or on the bottom, before looking for your next card.' },
  /* 367 no tiene transcripcion secundaria (source.secondary.status =
   * 'secondary-not-found'), asi que `t:` sale del OCR. El texto impreso es legible
   * en la frase de mecanica; la linea de sabor ("The one in the museum is a fake,
   * The real one is far away, the center of nightly rituals") llega corrupta por
   * OCR y NO se transcribe aqui: `t:` es la mecanica, como en el resto de tablas. */
  'shroudofturin': { kind:'draw_hook', hook:{ deck:'plotOrGroup', pick:1, rest:null, alt:'bottom' },
    t:'Whenever you draw a Plot or Group card, you may look at the top card in the deck and, if you don\'t want it, take the bottom card instead, without looking at it.' }
};
const L8B_FXN = {};
Object.keys(L8B_FX).forEach(function (k) { L8B_FXN[k] = L8B_FX[k]; });
/* L8c — 405 Unlucky 13: "Play this card on a rival at the very beginning of his
 * turn. He can draw no Plot cards, for any reason, until after his current turn
 * ends. This requires an action. Requires Magic Action" (OCR, sin transcripcion
 * secundaria). kind 'turn_start_block': el timing ES la ventana (S.pendingTurnStart,
 * que abre E.endTurn entre turnos). P1-054 (corrige P1-050): "Requires Magic Action"
 * NO es un tipo de accion con nombre — los Action Tokens son genericos. Segun el
 * glosario, Magic es un ATRIBUTO de carta, asi que el coste se declara con el
 * patron ya existente 'requireActionFromAttr' (ver plagueofdemons). Los 9 grupos
 * con atributo magic (druids, ninjas, reformedchurchofsatan, rosicrucians,
 * stonehenge, templars, vampires, voudonistas, witch) son pagadores reales; leerlo
 * como alineacion (P1-018) era CODIGO MUERTO. Nota: los Illuminati nunca tienen
 * atributos ni alineaciones (glosario), asi que el pagador es siempre un Grupo. */
const L8C_FX = {
  'unlucky13': { kind:'turn_start_block', requireActionFromAttr:'magic',
    t:'Play this card on a rival at the very beginning of his turn. He can draw no Plot cards, for any reason, until after his current turn ends. This requires an action. Requires Magic Action' }
};
const L8C_FXN = {};
Object.keys(L8C_FX).forEach(function (k) { L8C_FXN[k] = L8C_FX[k]; });
for (const k in L8A_FX) { L8A_FXN[norm(k)] = L8A_FX[k]; }

const L7_FX = {
  'logic bomb': { kind: 'peek_steal', payMinPower: 6, t: 'Pick one rival. You may look at all his hidden Plot cards, and choose one to take for yourself but you must expose that card. Play this card at any time. It requires an action by one group with a Power of 6 or more. Requires Action' },
  'mutual betrayal': { kind: 'peek_expose', t: 'Play this card at any time. This card requires an action by one group. Pick one rival. You may look at all his hidden Plot cards. After looking, you may expose any or all of them, as long as you also expose an equal number of your own Plots. Requires Action' },
  'the auditor from hell': { kind: 'peek_rob', payAttrAny: ['computer', 'bank'], illumCode: 'network', canExposeAll: true, t: 'This card may be played at any time. Choose one rival as your target. You may look at all his hidden Plot cards, and either steal one of them, or expose them all! This card may only be used by the Network or a Computer group, or by a Bank group. It counts as an action for that group. Requires Network, Computer or Bank Action' },
  'double-cross': { kind: 'peek_block', t: 'Play this card at any time a rival uses a Plot card to look at your hidden Plot cards. Your opponent loses the card which let him spy on you, and actions that powered it. He does not get to look at (or steal) any of your cards after all!' }
};
const L7_FXN = {};
for (const k in L7_FX) { L7_FXN[norm(k)] = L7_FX[k]; }

/* ---------- L9 - EDITAR ALINEACIONES (332, 357) ----------
 * ALCANCE CORREGIDO (ver audit §60): plan.md listaba 4 cartas, pero solo 2 son
 * `align_edit`. Leyendo el texto real de cada una:
 *   332 Orbital Mind Control Lasers -> SI: anade / quita / invierte una alineacion.
 *   357 Rewriting History           -> SI, pero sobre un grupo YA DESTRUIDO.
 *   310 Media Connections           -> NO: edita el ATRIBUTO media + Global Power + LINK (era L10).
 *   280 Hidden Influence            -> NO: Global Power + LINK (era L10, doble-clasificado).
 * Las dos necesitan tres mecanismos que el motor no tenia:
 *   1. CADUCIDAD POR TURNO (solo 332): "The change lasts only for the rest of the
 *      current player's turn" -> node.alignsTmpAdded/Removed con sello alignsTmpTurn.
 *   2. VENTANA DE GADGET FUERA DE playPlot (solo 332): "at any time except during
 *      a privileged attack" -> S.pendingAlignEdit + E.useGadgetAction.
 *   3. OVERLAY RETROACTIVO POR CARTA (solo 357): el grupo destruido NO tiene nodo y
 *      destroyedByMe solo guarda cardId, luego el overlay va en S.alignRetro.
 * NO se anaden a ACTION_COST_KINDS: esa lista es para kinds cuyo gate cobra un
 * `requireActionFromAttr`, y estos dos cobran con payAttr + payMinPower. */
const L9_FX = {
  'Orbital Mind Control Lasers': {
    kind: 'align_edit', mode: 'gadget_action',
    t: 'By using the Lasers\' action, you may add, remove, or reverse an alignment of any group in play. You may do this at any time except during a privileged attack. The change lasts only for the rest of the current player\'s turn. Unique Gadget ACTION'
  },
  'Rewriting History': {
    kind: 'align_edit', mode: 'destroyed_retro', payAttr: 'media', payMinPower: 8,
    t: 'Any one alignment of any destroyed group may be retroactively added, removed, or reversed. This can affect any Goal which involves destroying a certain number of groups of some alignment! Play this card at any time. It requires an action by your luminati, or actions by Media Groups with a total Power of at least 8.'
  }
};
const L9_FXN = {};
for (const k in L9_FX) { L9_FXN[norm(k)] = L9_FX[k]; }
/* L10 — 310 Media Connections y 280 Hidden Influence. Textos verbatim:
 *   310 "The group of your choice becomes a Media group, if it was not already
 *        one, with Global Power equal to its regular Power. Link this card to
 *        the [X]. This requires action(s) from Media group(s) with a total
 *        Power of 6 or more. It may be played at any time. Requires Media Action"
 *   280 "The group of your choice now has Global Power equal to its regular
 *        Power, Link this card to the [X]. This requires an action from your
 *        Illuminati. It may be played at any time. Requires Illuminati Action"
 * kind 'link_effect', dos modos:
 *   grant_attr  (310) ademas de perder Global Power, anade el atributo `media`
 *               al NODO (no a la carta): se hace con `node.attrsAdded`, que ya
 *               existe y se lee con `hasAttr(card,attr,node)` (P1-017). El texto
 *               dice "if it was not already one", luego la adicion es idempotente.
 *   grant_global(280) solo el link + la perdida de Global Power.
 * "Global Power igual a su Poder regular" = el grupo DEJA DE CONTAR para las metas.
 * NO es un parche por consumidor: es un termino mas de `countsForGoals`
 * (engine.js:144), el gate unico por el que pasan los 7 recorridos de meta.
 * NO se anaden a `ACTION_COST_KINDS`: esa lista (P1-055) es para kinds cuyo gate
 * cobra `requireActionFromAttr`, y estos dos cobran con `payAttr`+`payMinPower`
 * (310) o `payIllum` (280).
 * `instant:true` porque las dos dicen "It may be played at any time" — sin eso
 * `requireOwnMain` las rechazaria fuera de la fase main (mismo mecanismo que P1-047). */
const L10_FX = {
  'Media Connections': { kind:'link_effect', mode:'grant_attr', grantAttr:'media',
    payAttr:'media', payMinPower:6, instant:true,
    t:'The group of your choice becomes a Media group, if it was not already one, with Global Power equal to its regular Power. Link this card to the [X]. This requires action(s) from Media group(s) with a total Power of 6 or more. It may be played at any time. Requires Media Action' },
  'Hidden Influence': { kind:'link_effect', mode:'grant_global', payIllum:true, instant:true,
    t:'The group of your choice now has Global Power equal to its regular Power, Link this card to the [X]. This requires an action from your Illuminati. It may be played at any time. Requires Illuminati Action' }
};
const L10_FXN = {};
for (const k in L10_FX) { L10_FXN[norm(k)] = L10_FX[k]; }

/* L11 - JUGAR UN DUPLICADO DESDE LA MANO (220 Clone, 227 Counter-Revolution,
 * 287 Imposter, 309 Media Blitz).
 *
 * CORRECCION DE ALCANCE respecto a plan.md: plan.md decia que el kind seria
 * `play_duplicate` y que estas 4 cartas "eran el duplicado". Es al reves: la
 * habilitadora NO es el duplicado. El duplicado es OTRA carta que el jugador juega
 * desde su mano, y la habilitadora se juega EN ESE MOMENTO ("Used this card when
 * you play, from your hand, a Nation which duplicates a group that has already been
 * destroyed"). Por eso el kind es `dup_enabler` y se consume en
 * E.playGroupFromHand (que juega LAS DOS cartas en una sola llamada), NO en
 * playPlot: jugar la habilitadora sola se rechaza.
 *
 * Hallazgo de alcance que obliga al diseno: barrido de `children.push` en todo
 * engine.js = 5 sitios, y el unico que crea un nodo desde la mano es `placeUnder`,
 * que se llama desde UN solo sitio (`E.autoTakeover`). NO existe ninguna API para
 * jugar un Grupo desde la mano a mitad de partida, asi que L11 es un punto de
 * entrada NUEVO, no un enganche.
 *
 * CAMPOS:
 *  - dupOf: 'personality' | 'group'   -> que tipo de carta puede duplicar.
 *  - needsAssassination: true         -> exige "Assassinated", no merely "destroyed".
 *  - payIllum + payAlign + payMinPower-> 227: accion del Illuminati O grupos con esa
 *    ALINEACION y Poder combinado >= N. OJO: `government` es una ALINEACION, no un
 *    atributo (P1-018), asi que el gate usa nodeAligns y NO hasAttr.
 *  - payAttr                          -> 309: una accion de un grupo con ese atributo.
 *  - payCommonAlign                   -> 287: una accion de un grupo con una
 *    alineacion EN COMUN con la Personality duplicada.
 * No se anaden a ACTION_COST_KINDS (P1-055): esas son kinds cuyo gate cobra
 * requireActionFromAttr, y estas cobran con payIllum/payAttr/payAlign/payCommonAlign.
 */
const L11_FX = {
  'Clone': { kind:'dup_enabler', dupOf:'personality', needsAssassination:true,
    t:'This card permits you to play, from your hand, a Personality which duplicates one who has been Assassinated. You may attempt to control that Personality normally. If you control the Clone Arrangers, you automatically control the new card. The original Personality no longer counts as destroyed for the goals of whoever killed it.' },
  'Counter-Revolution': { kind:'dup_enabler', dupOf:'group', payIllum:true, payAlign:'government', payMinPower:10,
    t:'Used this card when you play, from your hand, a Nation which duplicates a group that has already been destroyed. This also requires action(s) by your Illuminati, or by Government group with a combined Power of at least 10. You may now play that Nation as though it had never been destroyed. The original Nation no longer counts as destroyed for the goals of whoever destroyed it! Requires Government or Illuminati Action' },
  'Imposter': { kind:'dup_enabler', dupOf:'personality', needsAssassination:true, payAnyGroup:true,
    t:'This card permits you to play, from your hand, a Personality which duplicates one who has been Assassinated. You must also spend an action from one group with an alignment in common with the Personality. You automatically control the new card. The original Personality no longer counts as "destroyed" for the goals of whoever killed them' },
  'Media Blitz': { kind:'dup_enabler', dupOf:'group', payAttr:'media',
    t:'Use this card when you play, from your hand, a card which duplicates a Group that has already been destroyed. You must spend an action by a Media group. You may now play that Group card as though it had never been destroyed. The original Group no longer counts as destroyed for the goals of whoever destroyed it! This card cannot help a Personality who was Assassinated. Requires Media Action' }
};
const L11_FXN = {};
for (const k in L11_FX) { L11_FXN[norm(k)] = L11_FX[k]; }
/* L12.c - DATOS: familia `resource_effect` (236, 348, 378, 400, 413).
 * Generador canonico (build_cards.js es legacy y NO debe regenerar el dataset).
 * Regla 2 de plan.md: no se inventa la mecanica. Todo lo de aqui sale del texto
 * impreso (sourceText de research/audit_reports/scribd_card_text.json, que es
 * transcripcion de la carta, NO OCR) y de los precedents que el motor ya
 * escribe por su cuenta.
 *
 * LIMITE DECLARADO que se aplica a las 5 cartas, con la cita del propio motor
 * en `case 'resource_destroy'` (engine.js L4794-4800): "el mazo NO tiene
 * clasificacion de Resources: 34 de los 35 tienen subtype:null (medido en L4,
 * el mismo motivo por el que se solto el 'Gadget Resource' de 270). No se
 * inventa ninguna categoria." Por eso NO se filtra por Gadget/Artifact/Agent:
 * el requisito impreso se guarda en `printedRestrict` (declaracion textual,
 * NO usada por el motor para descartar objetivos) y se declara como limite en
 * la seccion del auditor. Es el mismo criterio que aplico 278 Hex, que imprime
 * "A Magic Resource" y filtra unicamente por el COSTE, nunca por el objetivo.
 *
 * `unique` (413) y `roll` (378) no existen como clave en ninguna otra familia;
 * son nuevas de este lote y se declaran en el commit.
 * `instant`, `mode`, `payIllum`, `payAttrAny`, `payMinPower` y
 * `notDuringPrivileged` SI son vocabulario ya usado (233/367, 357, 332, 278).
 */
const L12_FX = {
  /* 236 Deasil Engine - PLOT. "at any time", "Neither use counts as an action":
   * jugar el Plot no consume accion de ningun grupo. El objetivo es un Resource
   * de CUALQUIER bando ("make any Gadget Resource run backwards ... Its owner
   * must discard it"), y el jugador lo elige. La excepcion de la carta es real y
   * se implementa: si el objetivo es otro Deasil Engine, ambos se cancelan. */
  'deasilengine': { kind:'resource_effect', mode:'reverse', instant:true, costsNoAction:true,
    targetAnyOwner:true, cancelsPair:true, printedRestrict:'gadget',
    t:'Play this card at any time to make any Gadget Resource run backwards, destroying itself. Its owner must discard it. (But if anyone plays another Deasil Engine immediately, they cancel out!) Neither use counts as an action.' },
  /* 348 Purge - PLOT. Dos modos segun quien lo use. El IMPRESO dice "as an action
   * for the group that uses it" => la ficha la gasta el grupo objetivo, no quien
   * la juega: el mismo camino que `case 'resource_destroy'`, que paga con
   * spendGroupToken del grupo que aporta la accion. "Link this card to the
   * group" => la carta queda ligada al grupo que la uso. */
  'purge': { kind:'resource_effect', mode:'purge', instant:true, needsActionFromTarget:true,
    linksToTarget:true, targetOwnGroup:true,
    byIlluminati:'destroy_duplicate_agents',
    byOtherGroup:{ powerDelta:-1, globalPowerDelta:-1, immuneToRivalDuplicates:true },
    printedRestrict:'agent',
    t:'This card may be played at any time during your turn, as an action for the group that uses it. It can be used in two ways: Used by your Illuminati, it destroys all Agent cards currently in play which duplicate your own Illuminati group. Used by another group, it reduces the groups Power and Global Power by 1, but makes it permanently immune to duplicate Group cards played by rivals. Link this card to the group. Requires Action' },
  /* 378 Suicide Squad - RESOURCE. NO es un efecto al colocarlo: el impreso dice
   * "Can be used to destroy ...", o sea que queda una ACCION disponible mientras
   * esta en juego (patron `draw_hook` de 233/367: colocar el Resource solo registra
   * `entry.action`; la resolucion la dispara el jugador). "May be used at any
   * time except during a privileged attack" => la accion es at any time con ese
   * veto, igual que 332. El 1d6 usa el `d6()` que YA esta en engine.js L15. */
  'suicidesquad': { kind:'resource_effect', mode:'suicide_squad', instant:true,
    notDuringPrivileged:true, needsAction:true, targetAnyRivalResource:true, roll:'d6',
    on1:'target_destroyed_self_survives',
    on2to5:'both_destroyed',
    on6:'self_destroyed_target_survives',
    printedRestrict:'any_resource',
    t:'Can be used to destroy any Resource belonging to a rival. May be used at any time except during a privileged attack. Roll one die: 1: Target is destroyed. Suicide Squad survives and may be again. 2-5: Target and Suicide Squad are both destroyed. 6: Suicide Squad fails and is destroyed. Target survives. Discard any card that is destroyed.' },
  /* 400 The Weak Link - PLOT. UNICO `t:` de todo el proyecto sin transcripcion
   * secundaria: card_data_merge.json declara `sourceStatus:"secondary-not-found"`
   * y no esta en scribd_card_text.json, asi que el texto sale del OCR de la
   * imagen con los errores de escaneo corregidos ("wel"->well, "ond fourrd"->and
   * found, "Sdence"->Science, "llluminati"->Illuminati) y el flavour eliminado
   * ("The enemy treasure was well guarded . . ."), que es exactamente lo que
   * hacen las demas familias del generador (solo reglas, no narracion). El
   * hueco de fuente se conserva declarado: no se inventa una transcripcion.
   * El COSTE es el de 357 Rewriting History (`case 'align_edit'`): primero la
   * accion del Illuminati y, si no hay ficha, REUNIR Poder de grupos Science,
   * Magic o Computer hasta 6 ANTES de gastar (force_align gasta dentro del walk
   * y luego lanza, o sea gasta fichas y falla: aqui no). */
  'theweaklink': { kind:'resource_effect', mode:'weak_link', instant:true,
    notDuringPrivileged:true, payIllum:true,
    payAttrAny:['science','magic','computer'], payMinPower:6,
    targetAnyRivalResource:true, printedRestrict:'artifact_or_gadget',
    t:'Play this card at any time except during a privileged attack. It requires an action by your Illuminati, or Science, Magic or Computer groups with a combined Power of at least 6. [Destroy] a Resource Artifact or Gadget owned by a rival' },
  /* 413 Warehouse 23 - RESOURCE, Unique (el impreso lo dice, ver `t:`). Al
   * jugarla se abre su accion: mirar mano o mazo, elegir 1 Resource Artifact o
   * Gadget y jugarlo como takeover automatico gratis (patron 344 `bulk_power`
   * para el efecto inmediato + `draw_hook` para el resto). El stash de Resources
   * escondidos se registra en la MISMA entrada de pl.resources (`entry.stash`),
   * con el campo puesto DESPUES del push, que es lo que dice el comentario del
   * propio motor para `draw_hook`. */
  'warehouse23': { kind:'resource_effect', mode:'warehouse', unique:true, stash:true,
    firstPlay:{ action:'free_takeover_from_hand_or_deck', pick:1, printedRestrict:'artifact_or_gadget' },
    canHideNewResources:true, mustExposeBeforeUse:true, exposeOnce:true,
    rivalsCannotSeeInside:true, goesWithIt:true,
    t:'When you first play this card, you may immediately look through your hand or deck and choose one Artifact or Gadget Resource card, to play as a free automatic takeover. You may play any new Resources by hiding them under this card. You cant use them until you expose them, and once expose they must stay exposed, but you can expose one at any time and (if its powers allow it) use it immediately. Your rivals cannot look at or affect the cards inside Warehouse 23 except by capturing or destroying it. If it is capture or destroyed, its cards go with it. Unique' }
};
const L12_FXN = {};
for (const k in L12_FX) { L12_FXN[norm(k)] = L12_FX[k]; }

/* ---------- L13 - DEFENSA CONTRA DISASTRES (243, 410, 188, 244, 245) ----------
 * Cada carta imprime QUIEN recibe el efecto (un Place) y el motor tiene el sitio
 * exacto donde se aplica: `destroyDefenseBonus(nd, isAssa)` se suma a `defPower`
 * DENTRO de announcePlotInstantAttack, y `defPower` solo se resta al calcular
 * `str = power - defPower - pos`. Con eso se cumple la regla oficial del lote:
 * estos bonuses NO tocan `curPower`, asi que el Poder del Place para las metas
 * ni para atacar no cambia, solo su DEFENSA contra un Disaster.
 * 188 y 244 se ENLAZAN al nodo (patron de 208 Bodyguard / 382 Talisman, que
 * empujan a `pl.linkedPlots`) porque su texto dice que el efecto sigue mientras la
 * carta siga en juego. 243 y 410 NO se enlazan: su texto dice 'Gives one Place a
 * +N', que es un efecto permanente del Place, sin condicion de carta viva.
 * LIMITES DECLARADOS (no inventados):
 *  - El impreso de 188 y 244 pide proteger de 'a Disaster' pero el motor no tiene
 *    clasificacion de Disaster mas alla del kind `disaster` y sus `requireAttr`.
 *    Por eso el alcance se declara en los datos (anyDisaster / boostsDisasters)
 *    en vez de inventar un filtro que el mazo no puede verificar.
 *  - 244 Earth Magic NO imprime linea de coste. Se juega sin cobrar nada y se
 *    marca printedCostAbsent para que el tooltip lo diga (P1-074).
 *  - La excepcion de 188 ('except Earthquake or Volcano') SI es verificable: el
 *    mazo tiene `earthquake` y `volcano` como cartas de Disaster, y se compara
 *    por CLAVE NORMALIZADA (name.toLowerCase().replace(/[^a-z0-9]/g,'')) porque
 *    los nombres legibles de esas cartas no aparecen en el dataset (medido).
 *  - `requireActionFromAttr` en 188 obliga a anadir 'disaster_defence' a
 *    ACTION_COST_KINDS: el gate P1-055 del generador lanza si un kind declara
 *    coste por atributo sin gate. El cobro lo hace el case del motor, que ademas
 *    admite la via alternativa del impreso (sacrificar la carta superior). */
const L13_FX = {
  'earlywarning': { kind:'disaster_defence', mode:'static_defence',
    defenseBonus:10, freeAction:true, anyDisaster:true,
    t:'Gives one Place a +10 to defend against any Disaster. Playing this card is a free action.' },
  'volunteeraid': { kind:'disaster_defence', mode:'static_defence',
    defenseBonus:6, freeAction:true, anyDisaster:true,
    reliefPending:true, reliefUntil:'nextOwnerTurn',
    t:'Gives one Place a +6 to defend against any Disaster. If the Place is still devastated by the Disaster, it automatically gets Relief at the beginning of its owners next turn. Playing this card is a free action.' },
  'airmagic': { kind:'disaster_defence', mode:'triple_defence',
    requireActionFromAttr:'magic', orSacrificeTopPlot:true,
    triplesPower:true, onlyThisDefense:true, exceptDisasters:['earthquake','volcano'],
    t:'Play this card to help protect a Place against any Disaster, except Earthquake or Volcano. The Power of the Place is tripled for this one defense. Playing this card is an action for a Magic group. Alternatively, you may sacrifice the top Plot card from your deck, to power this card. Discard it without looking at it. Requires Magic Action or Discard' },
  'earthmagic': { kind:'disaster_defence', mode:'aid_restriction',
    anyDisaster:true, aidAttr:'magic', printedCostAbsent:true,
    t:'Play this card to help protect a Place against a Disaster. Using this card any Magic group in play use their Action tokens to oppose the attack.' },
  'earthquakeprojector': { kind:'disaster_defence', mode:'boost_attack',
    boostValue:2, oncePerTurn:true, boostsDisasters:true, boostsDestroyAttack:true,
    globalWhileInPlay:true,
    t:'This device can act once per turn. It can increase the Power of any Attack to Destroy a Place, or of any Disaster card, by 2. Gadget ACTION' }
};
const L13_FXN = {};
for (const k in L13_FX) { L13_FXN[norm(k)] = L13_FX[k]; }

/* ---------- L14 - MANIPULACION DE TURNO (364 Seize the Time!) ----------
 *
 * ALCANCE. L14 se dividio en cuatro lotes (P1-093, nota de alcance de la cabecera de
 * L14 en plan.md) porque el bloque original mezclaba tres familias de mecanica
 * distintas, contra la regla 6 del propio plan. Este lote es SOLO 364.
 *
 * 364 Seize the Time! es la unica carta con esta mecanica. Impreso verbatim (el
 * `text` de OCR esta truncado en "once in a", asi que manda `textFull`):
 *
 *   Seize the Time! Play this card at the beginning of any other players turn. It
 *   becomes your turn instead. After your turn is over, the turn passes back to the
 *   player whose turn you interrupted (unless someone won). During your special
 *   turn, all your groups get Action tokens, but you may not draw Plot or Group
 *   cards for any reason. No player may use this card more than once in a game!
 *
 * DECLARACION DE INTERPRETACION (no inventada: es el unico sentido literal posible).
 * "It becomes your turn instead" no puede implementarse como "el jugador pierde su
 * turno": la carta no dice que el rival lose nada, dice que el turno PASA a ser del
 * actor. Como el turno del rival ya estaba empezado y a medias (el momento de la
 * ventana `S.pendingTurnStart` es justo DESPUES de que el rival jugara su turno
 * entero, segun el precedente de 405 Unlucky 13), la lectura fiel es: arranca un
 * TURNO NUEVO para el actor y, cuando ese turno especial termine, el turno vuelve al
 * rival. Por eso el motor necesita recordar a quien devolverle el turno
 * (`S.returnTurnTo`) y por eso el "only once in a game" va en el JUGADOR
 * (`pl.flags.seizeTimeUsed`), no en la carta: el impreso dice "No PLAYER may use this
 * card more than once", o sea el limite es del jugador, y en un mazo normal solo hay
 * una copia de la carta asi que el flag del jugador es lo que hace falta.
 *
  * TIMING (P1-101, corregido al medir). El dato declara `instant` NO por el texto
  * ("at the beginning of any other player's turn" NO es "at any time") sino porque en
  * la lista `instant` de `E.playPlot` lo que significa es "esta carta NO requiere turno
  * propio". Al abrirse la ventana pendingTurnStart, E.endTurn ya ha movido currentPid al
  * rival que va a empezar: si la carta NO estuviera en la lista, requireOwnMain(actor)
  * lanzaria "No es tu turno" y 364 seria INJUGABLE. El timing de verdad lo valida su
  * case (ventana abierta + forPid distinto del actor), igual que 405 Unlucky 13, que
  * comparte esta misma ventana y SI esta en la lista. Anadirla es lo correcto; lo que
  * se declaraba al reves era una suposicion no medida.
  * El dato deja `instant` implicitamente (no se declara el campo) porque el case lo
  * exige de forma implicita; la declaracion de alcance real es la de este comentario.
 *
 * COSTE. El impreso NO pide ninguna accion ("Play this card at the beginning of any
 * other player's turn", sin "Requires Action"). Se declara `freeAction:true` y NO se
 * toca `ACTION_COST_KINDS`, porque ese kind no lleva `requireActionFromAttr` y la red
 * de generacion P1-055 solo exige entrada ahi a los kinds que declaran ese campo.
 *
 * "ALL YOUR GROUPS GET ACTION TOKENS". Se aplica al ARBOL DEL ACTOR en el momento de
 * robar el turno: un grupo colocado despues, dentro de ese mismo turno especial, no
 * lleva ficha. Es la lectura literal ("during your special turn, all your groups get
 * Action tokens" describe el estado del turno al que se entra, no una promesa para
 * grupos que aun no existen) y queda anotada en el backlog de la seccion 66 del audit.
 *
 * "UNLESS SOMEONE WON" y "you may not draw for any reason". El primero sale gratis:
 * el retorno del turno lo decide `E.endTurn`, que ya respeta el cierre de partida. El
 * segundo necesita `noDrawForAnyReason:true`: los flags `pl.flags.plotDrawn` y
 * `pl.flags.groupDrawn` los RESETEa `E.beginTurn` (engine.js:1187-1194), asi que no
 * sirven para vetar el robo de un turno entero; hace falta un flag propio que se
 * compruebe en el robo y se limpie al empezar el turno siguiente.
 */
const L14_FX = {
  'seizethetime': { kind:'turn_control', mode:'seize_turn',
    windowTurnStart:true, freeAction:true, illumAction:true, allFirstTurns:true,
    interruptTarget:true, allGroupsGetTokens:true,
    noDrawForAnyReason:true, oncePerGamePerPlayer:true,
    returnTurnAfter:true, unlessSomeoneWins:true,
    t:'Seize the Time! Play this card at the beginning of any other players turn. It becomes your turn instead. After your turn is over, the turn passes back to the player whose turn you interrupted (unless someone won). During your special turn, all your groups except your Illuminati get Action tokens, but you may not draw any cards for any reason, or play any Plot card. You must spend your Illuminati action to use this card. No player may use this card more than once in a game! This card may not be used until each player has finished his first turn. Requires Illuminati Action' }
};
const L14_FXN = {};
for (const k in L14_FX) { L14_FXN[norm(k)] = L14_FX[k]; }

/* ------------------------------------------------------------------ *
 * L15 (2026-10) — LAS 5 "GOAL CARDS DE COMBINACION".
 * 294 Kill for Peace · 297 Let Them Eat Cake! · 343 Power to the People ·
 * 393 The Hand of Madness · 407 Up Against the Wall.
 *
 * DECLARACION DE INTERPRETACION (el texto impreso manda):
 * Las 5 imprimen la MISMA estructura de 5 filas y solo cambian el par de
 * alineaciones. Forma canonica (294, texto impreso literal):
 *   "Destroy Violent groups, and control Peaceful groups, in any of the
 *    following combinations: Destroy 2 Violent, control 6 Peaceful /
 *    Destroy 3 Violent, control 5 Peaceful / Destroy 4 Violent, control 4
 *    Peaceful / Destroy 5 Violent, control 3 Peaceful / Destroy 6 Violent,
 *    control 1 Peaceful. This Goal cannot be combined with other Goals in any way."
 * Es decir: destruidas + controladas == 8 SIEMPRE (2+6, 3+5, 4+4, 5+3, 6+1), y
 * "in any of the following combinations" significa que basta UNA fila.
 *
 * POR QUE UN SOLO `kind:'goal'` Y NO CINCO (lectura explicita de DoD#4):
 * DoD#4 exige que un `kind` signifique un efecto IDENTICO, nunca "casi". Aqui
 * el efecto es identico: las 5 son "revelar una Goal card que pide una
 * combinacion destructiva+constructiva de 8"; lo que cambia es el PARAMETRO
 * (que par de alineaciones), y ese viaje en `effect.goalCombo`, no en el kind.
 * Ademas el motor YA identifica las Goal cards por `effect.kind==='goal'`
 * (isGoalCardIdx, engine.js:816) y `case 'goal'` prohibe jugarlas ("no se juega,
 * se revela al declarar victoria"). Cambiar el kind de estas 5 las sacaria del
 * camino de revelacion y las volveria Plot jugables: un bug de DOS sistemas.
 * Por eso el kind se mantiene y la DISTINCION vive en effect.goalCombo, que
 * el evaluador `goalComboObjective` de engine.js lee de forma DATA-DRIVEN
 * (sin ramas por nombre, a diferencia de Criminal Overlords / Hail Eris! /
 * Fratricide que si son 3 efectos distintos).
 *
 * TIMING: no se juega, se REVELA al declarar victoria (mismo camino que las
 * otras 7 Goal cards: E.declareGoalVictory). No hay coste, no hay objetivo.
 *
 * LA CLAUSULA "cannot be combined with other Goals in any way":
 * NO se evalua en el objetivo (es una restriccion de MAZO). Se implementa en
 * goalHandLimitOf (engine.js): con una de estas 5 en mano, el limite de Goal
 * cards sigue siendo 1 aunque el jugador tenga tambien `Alternate Goals` (la
 * unica carta que autoriza 2: "You may possess two Goal cards"). El jugador
 * puede tener las dos cartas en mano; el motor descarta el exceso al final del
 * turno (enforceGoalHandLimit), que es el mecanismo P1-014 ya existente.
 *
 * TEXTO: `t:` es VERBATIM de research/scribd_inwo_cards_full.html (transcripcion
 * humana completa del mazo). La salvedad de 407 Up Against the Wall se declara
 * en el audit doc (seccion L15): esa carta NO aparece en ese HTML ni en ningun
 * otro fuente de research/, asi que su `t:` esta reconstruido por simetria con
 * las otras 4 y su texto OCR queda declarado como hueco.
 * ------------------------------------------------------------------ */
const L15_FX = {
  'killforpeace': { kind:'goal', goalCombo:{destroy:'violent',control:'peaceful'},
    t:'Kill for Peace Destroy Violent groups, and control Peaceful groups, in any of the following combinations: Destroy 2 Violent, control 6 Peaceful Destroy 3 Violent, control 5 Peaceful Destroy 4 Violent, control 4 Peaceful Destroy 5 Violent, control 3 Peaceful Destroy 6 Violent, control 1 Peaceful This Goal cannot be combined with other Goals in any way.' },
  'letthemeatcake': { kind:'goal', goalCombo:{destroy:'liberal',control:'conservative'},
    t:'Let Them Eat Cake! Destroy Liberal groups, and control Conservative groups, in any of the following combinations: Destroy 2 Liberal, control 6 Conservative Destroy 3 Liberal, control 5 Conservative Destroy 4 Liberal, control 4 Conservative Destroy 5 Liberal, control 3 Conservative Destroy 6 Liberal, control 1 Conservative This Goal cannot be combined with other Goals in any way.' },
  'powertothepeople': { kind:'goal', goalCombo:{destroy:'conservative',control:'liberal'},
    t:'Power to the People Destroy Conservative groups, and control Liberal groups, in any of the following combinations: Destroy 2 Conservative, control 6 Liberal Destroy 3 Conservative, control 5 Liberal Destroy 4 Conservative, control 4 Liberal Destroy 5 Conservative, control 3 Liberal Destroy 6 Conservative, control 1 Liberal This Goal cannot be combined with other Goals in any way.' },
  'thehandofmadness': { kind:'goal', goalCombo:{destroy:'peaceful',control:'violent'},
    t:'The Hand of Madness Destroy Peaceful groups, and control Violent groups, in any of the following combinations: Destroy 2 Peaceful, control 6 Violent Destroy 3 Peaceful, control 5 Violent Destroy 4 Peaceful, control 4 Violent Destroy 5 Peaceful, control 3 Violent Destroy 6 Peaceful, control 1 Violent This Goal cannot be combined with other Goals in any way.' },
  'upagainstthewall': { kind:'goal', goalCombo:{destroy:'government',control:'violent'},
    t:'Up Against the Wall Destroy Government groups, and control Violent groups, in any of the following combinations: Destroy 2 Government, control 6 Violent Destroy 3 Government, control 5 Violent Destroy 4 Government, control 4 Violent Destroy 5 Government, control 3 Violent Destroy 6 Government, control 1 Violent This Goal cannot be combined with other Goals in any way.' }
};
const L15_FXN = {};
for (const k in L15_FX) { L15_FXN[norm(k)] = L15_FX[k]; }

/* ------------------------------------------------------------------ *
 * L19 (2026-10) — 354 Reorganization.
 *
 * IMPRESO VERBATIM (research/scribd_inwo_cards_full.html):
 *   "Reorganization You may completely reorganize your entire Power Structure.
 *    You may play this card at any time during your own turn. It requires an
 *    action from your Illuminati. Requires Illuminati Action"
 *
 * TIMING — lectura deliberada: el impreso dice "at any time DURING YOUR OWN turn",
 * no "at any time". Es la misma diferencia que L8a dibujo para 388/411 (deck_manip
 * con `anyTime:true`) frente a 361 (deck_manip sin el): un "at any time" se juega
 * FUERA de turno, un "during your own turn" no. Por eso 354 NO entra en la lista
 * `instant` de la cabecera de E.playPlot y no lleva veto de `S.attack`: el gate
 * `requireOwnMain` ya garantiza el turno propio y el main phase. Es exactamente el
 * criterio que P1-017 documento para 239 Dictatorship ("Play this card during your
 * turn"), otra carta del mismo tipo de timing.
 *
 * COSTE: "an action from your Illuminati" = `pl.illumTokens--`. No es un coste por
 * atributo, asi que NO se toca ACTION_COST_KINDS (P1-055): el gate lo cobra el propio
 * case, que es la via que ya usan `payIllum` y 268/234.
 *
 * EFECTO: "completely reorganize your entire Power Structure" = el jugador decide,
 * grupo por grupo, cual es el nuevo maeastre. NO es un efecto automatico: por eso el
 * case exige `opts.moves` con al menos un movimiento, y la UI ofrece un selector
 * (DoD#6: si la carta necesita objetivo, el objetivo se ELIGE, nunca se elige solo).
 * La validacion y el desmontaje los comparte con `E.organize` (Bermuda Triangle),
 * que ya hacia exactamente esto pero gratis y solo para esa faccion: el cuerpo se
 * extrajo a `applyStructureMoves()` para que no haya dos copias del mismo codigo
 * que puedan divergir (el precedente es P1-014, que centralizo
 * `enforceGoalHandLimit` por exactamente eso). El comportamiento de `E.organize` no
 * cambia: mismo orden de validacion, mismos mensajes, mismos errores.
 * ------------------------------------------------------------------ */
const L19_FX = {
  'reorganization': { kind:'structure_reorg',
    ownTurnOnly:true, movesRequired:true, payIllum:true, freeMoving:true,
    t:'Reorganization You may completely reorganize your entire Power Structure. You may play this card at any time during your own turn. It requires an action from your Illuminati. Requires Illuminati Action' }
};
const L19_FXN = {};
for (const k in L19_FX) { L19_FXN[norm(k)] = L19_FX[k]; }

/* ------------------------------------------------------------------ *
 * L20 (2026-10) — 408 Upheaval!
 *
 * IMPRESO VERBATIM (research/scribd_inwo_cards_full.html):
 *   "Upheaval! Worldwide riots continue for a third week, with no sign of abatement
 *    Each player must choose one group from their Power Structure and discard it.
 *    These do not count as destroyed for anyones victory conditions. This card may
 *    be played at any time. It requires an action by your Illuminati.
 *    Requires Illuminati Action"
 *
 * TIMING — "This card may be played at any time" es un "at any time" DE VERDAD, sin
 * "during your own turn". Es la diferencia que L19 dejo escrita para 354 y que aqui
 * se aplica al reves: 354 NO entra en la lista `instant` de la cabecera de
 * E.playPlot, 408 SI. Por eso 408 se puede jugar en el turno del rival.
 *
 * COSTE: "an action by your Illuminati" = `pl.illumTokens--`. No es coste por
 * atributo, luego NO se toca ACTION_COST_KINDS (P1-055).
 *
 * `anyTime:true` viaja en el dato para que la intencion sea legible desde el
 * generador y para el glosario de la UI, aunque la puerta que decide es la lista
 * `instant`. Es el mismo criterio que L8a uso para 361 (`anyTime:true`) frente a
 * 388/411 (mismo kind, sin el).
 *
 * EFECTO — dos puntos que el motor implementa de forma explicita:
 *   (1) "EACH player must CHOOSE one group": la eleccion es de CADA jugador, no solo
 *       del que juega la carta. El case exige `opts.choices` con un uid por jugador.
 *   (2) "These do not count as destroyed for ANYONE'S victory conditions": cada retiro
 *       va por `destroyGroup(..., {noCountAsDestroyed:true})`, que apaga los tres
 *       registros de destruccion (`destroyedByMe`, `destroyedIlluminati` y el robo de
 *       Plot de Servants of Cthulhu). Ver P1-120.
 * ------------------------------------------------------------------ */
const L20_FX = {
  'upheaval': { kind:'global_discard',
    anyTime:true, payIllum:true, allFirstTurns:true, choosePerPlayer:true,
    noDestroyCount:true, discardLeavesPuppetsToHand:true,
    t:'Upheaval! Worldwide riots continue for a third week, with no sign of abatement Each player must choose one group from their Power Structure and discard it. These do not count as destroyed for anyones victory conditions. This card may be played at any time, but only after all players have completed their first turns. It requires an action by your Illuminati. Requires Illuminati Action' }
};
const L20_FXN = {};
for (const k in L20_FX) { L20_FXN[norm(k)] = L20_FX[k]; }


/* P1-055 — kinds cuyo gate en engine.js COBRA un `requireActionFromAttr`
 * ("debes gastar la acción de un grupo tuyo con el atributo X"). Lista cerrada a
 * propósito: un kind nuevo con ese coste debe registrarse aquí Y traer su gate, para
 * que "carta que declara coste" y "gate que lo cobra" no puedan separarse en
 * silencio. Antes de P1-055 el campo tenía dos ortografías casi idénticas
 * (`requireActionFromAttr` y `requiresActionFromAttr`), cada una con SUS
 * consumidores, y nada impedía que una carta declarase una y su kind leyese la otra:
 * el coste quedaba gratis sin error — la clase exacta que produjo P1-054.
 *   disaster              → gate genérico en computeStrength (engine.js ~2703)
 *   res_nullify           → engine.js ~3849
 *   attack_boost          → engine.js ~4023
 *   force_discard_exposed → engine.js ~4311
 *   turn_start_block      → engine.js ~4387 (L8c) */
/* ------------------------------------------------------------------ *
 * L18 (2026-10) - FLECHAS DE CONTROL.
 * 298 Lets Get Organized / 299 Let's Get REALLY Organized.
 *
 * DECLARACION DE INTERPRETACION (el texto impreso manda):
 * 298: "Play this card during your turn, on any Group card that has fewer than
 *      three outgoing control arrows. This is an action for that group or its
 *      master. You must control the target. The target group gains an extra
 *      control arrow, on either the end or the side of the card. Place this card
 *      underneath it, with an arrow showing, to provide the new arrow.
 *      Duplicates of this card may not be used on the same group."
 * 299: "Play this card during your turn, on any Group card that has one or two
 *      outgoing control arrows. ... The target group now has three outgoing
 *      control arrows. Place this card underneath it to provide the new arrows,
 *      or link this card to it to indicate that there are now three arrows."
 *
 * QUE ES UNA "FLECHA DE CONTROL SALIENTE" EN ESTE MOTOR: una flecha LIBRE, o
 * sea una que el grupo todavia puede gastar en controlar a otro grupo. El motor
 * ya tiene exactamente esa magnitud y la usa para todo lo demas (P1-023):
 *   LIBRE = maxChildren(nodo) - nodo.children.length
 * con maxChildren = 4 para la raiz del Illuminati y 3 para cualquier otro grupo.
 * Es la UNICA magnitud por grupo que puede valer 0, 1, 2 o 3, y es la que el
 * impreso puede describir: un grupo recien capturado tiene 3 libres; uno que ya
 * controla 2 grupos tiene 1; uno que controla 3 no tiene ninguna.
 *   298 "fewer than three outgoing control arrows"  -> LIBRE < 3  -> LIBRE + 1
 *   299 "one or two outgoing control arrows"        -> LIBRE 1 o 2 -> LIBRE = 3
 * Asi las dos cartas hablan del MISMO numero y la aceptacion del lote es
 * literalmente comprobable: 0 -> 1 con 298; 1 o 2 -> 3 con 299; 3 no acepta
 * ninguna (298: 3<3 falso; 299: 3 no esta en {1,2}).
 *
 * COMO SE IMPLEMENTA SIN ROMPER NADA: las flechas extra viven en
 * S.l18extra[uid] (registro POR JUEGO, indexado por uid) y maxChildren las
 * suma. Es el mismo molde que S.alignRetro (P1-011): un overlay que el motor
 * consulta, no un campo nuevo en el nodo. Asi E.moveGroup / E.organize / los
 * ataques no tienen que saber nada (mover un grupo conserva su uid) y colocar,
 * mover y tomar control heredan las flechas gratis por usar maxChildren.
 *
 * POR QUE NO ES requireActionFromAttr: el coste impreso es "This is an action
 * for that group or its master", o sea la ficha del PROPIO objetivo (o de su
 * master, que es el Illuminati si el objetivo cuelga de la raiz). Eso no es "un
 * grupo tuyo con el atributo X", asi que estas cartas NO declaran
 * requireActionFromAttr y NO se anaden a ACTION_COST_KINDS (si lo declararan,
 * el guard de gen_cards.js lo rechazaria por no tener gate).
 *
 * POR QUE UN SOLO kind CON DOS mode: las dos cartas hacen lo mismo (una accion
 * de un grupo propio sobre un grupo propio que cambia sus flechas salientes y
 * coloca la carta debajo) y solo se distinguen en la cifra de su condicion y en
 * su efecto; mode es el parametro, igual que goalCombo en L15.
 *
 * TIMING: "during YOUR turn" NO es "at any time", asi que NO entran en la lista
 * instant de E.playPlot. El unico requisito de tiempo es requireOwnMain.
 *
 * 299 Y EL DUPLICADO: solo 298 imprime "Duplicates of this card may not be used
 * on the same group". El motor aplica el veto a las DOS porque 299 es
 * idempotente (volver a ponerla no cambiaria el numero de flechas) y dejar una
 * carta idempotente sin veto seria un agujero. Se declara como extension.
 * ------------------------------------------------------------------ */
const L18_FX = {
  'letsgetorganized': { kind:'control_arrows', mode:'gain_one',
    ownTurnOnly:true, targetGroup:true, mustControl:true,
    actionOfTargetOrMaster:true, noDuplicates:true,
    t:'Lets Get Organized Play this card during your turn, on any Group card that has fewer than three outgoing control arrows. This is an action for that group or its master. You must control the target. The target group gains an extra control arrow, on either the end or the side of the card. Place this card underneath it, with an arrow showing, to provide the new arrow. Duplicates of this card may not be used on the same group. Requires Action' },
  'letsgetreallyorganized': { kind:'control_arrows', mode:'reach_three',
    ownTurnOnly:true, targetGroup:true, mustControl:true,
    actionOfTargetOrMaster:true, noDuplicates:true,
    t:'Lets Get REALLY Organized Play this card during your turn, on any Group card that has one or two outgoing control arrows. This is an action for that group or its master. You must control the target. The target group now has three outgoing control arrows. Place this card underneath it to provide the new arrows, or link this card to it to indicate that there are now three arrows. Requires Action' }
};
const L18_FXN = {};
for (const k in L18_FX) { L18_FXN[norm(k)] = L18_FX[k]; }

/* ------------------------------------------------------------------ *
 * L16 (2026-10) — CARTAS DE ACCION MULTIPLE. 4 cartas, 4 kinds DISTINTOS.
 * 207 Blood, Toil, Tears and Sweat · 253 Exposed! · 362 Scandal ·
 * 379 Sweeping Reforms.
 *
 * POR QUE 4 kinds Y NO UNO (lectura explicita de DoD#4): las 4 comparten la
 * FAMILIA de coste ("accion de grupo(s) Media con un Poder minimo"), pero sus
 * EFECTOS no tienen nada en comun: descartar UNA NWO, descartar TODAS, exponer un
 * grupo Secret, o vaciar de fichas a los grupos de una alineacion. DoD#4 exige que
 * un kind signifique un efecto IDENTICO, nunca "casi", asi que un kind unico
 * seria una mentira del dataset. Precedente de varios kinds en una misma familia:
 * L5a/L5b/L5c y L2/L3.
 *
 * EL COSTE: se reutiliza SIN COPIAR el bloque `else if(eff.payAttr)` de
 * `case 'force_align'` (engine.js:4181-4207, L10), que ya es el molde oficial de
 * "Poder COMBINADO de grupos tuyos con el atributo X" y ya dice CUANTO Poder
 * falta cuando no se puede pagar. Las 4 declaran `payAttr:'media'` +
 * `payMinPower`, y NO declaran `requireActionFromAttr`: el guard de
 * gen_cards.js:2450 solo salta si se DECLARA ese alias, asi que las 4 quedan
 * fuera de `ACTION_COST_KINDS` sin tocar la lista (mismo criterio que L18).
 * 207 y 379 combinan el Poder de VARIOS grupos; 253 y 362 piden UN SOLO grupo
 * con Poder >= N (`paySingle:true`, precedente engine.js:5777-5790, que ademas
 * ya trae `eff.payAttr||'media'` como default).
 *
 * LAS NWO: `nwoColor` (arriba) es lo que permite preguntar si una carta en juego
 * es una NWO. 207 y 379 la usan para sus dos filtros (`nwoColor` presente).
 *
 * TIMING: las 4 son "at any time" EXCEPTO 362, que dice literalmente "at any time
 * except during an attack" -> 362 NO entra en la lista `instant` de la cabecera
 * de `E.playPlot` y ademas veta `S.attack` (precedente literal en engine.js:4278 y
 * 4310).
 *
 * TEXTO: `t:` es VERBATIM de research/scribd_inwo_cards_full.html.
 * ------------------------------------------------------------------ */
const L16_FX = {
  'bloodtoiltearsandsweat': { kind:'nwo_discard_one',
    payAttr:'media', payMinPower:4, combined:true,
    anyTime:true, chooseNwo:true, payAnyPlayer:false,
    t:"Blood, Toil, Tears and Sweat Discard any one New World Order card now in play. This requires the action(s) of Media groups with a combined Power of at least 4. This card may be played at any time. Requires Media Action" },
  'sweepingreforms': { kind:'nwo_discard_all',
    payAttr:'media', payMinPower:6, combined:true,
    /* "These groups may belong to more than one player!" — el unico sitio del
     * mazo donde el coste de una carta se paga con grupos de un RIVAL. */
    anyTime:true, chooseNwo:false, payAnyPlayer:true,
    t:"Sweeping Reforms Discard all New World Order cards now in play. This requires the action(s) of Media groups with a combined Power of at least 6. These groups may belong to more than one player! This card may be played at any time. Requires Media Action" },
  'exposed': { kind:'secret_expose',
    payAttr:'media', payMinPower:4, paySingle:true,
    anyTime:true, chooseSecret:true, counterable:true, permanentAttrLoss:'secret',
    t:"Exposed! Watch them scatter like cockroaches Play this card at any time. It requires the action of any Media group with a Power of 4 or more. One Secret group is now exposed. Unless this card is immediately countered, that group permanently loses its Secret status! Requires Media Action" },
  'scandal': { kind:'token_strip_aligned',
    payAttr:'media', payMinPower:2, paySingle:true,
    /* "at any time except during an attack" */
    anyTimeExceptAttack:true, chooseRival:true, chooseAlign:true,
    alignMustMatchPayer:true, stripAllTokens:true, notInstant:true,
    t:"Scandal You may play this card at any time except during an attack. It requires an action by a Media group which Power of 2 or more. Choose a rival, and remove all Action tokens from his Groups of any one alignment. The alignment must be shared by the Media group that uses the card. Requires Media Action" },
};
const L16_FXN = {};
for (const k in L16_FX) { L16_FXN[norm(k)] = L16_FX[k]; }

/* ------------------------------------------------------------------ *
 * L22 — NEGAR EL PLOT INMEDIATAMENTE ANTERIOR.
 * ------------------------------------------------------------------
 * DECLARACION DE INTERPRETACION (leer antes de tocar nada):
 * Las tres cartas de esta familia se juegan INMEDIATAMENTE DESPUES de que
 * otro jugador juegue una Plot card, y anulan esa Plot ("That card has no
 * effect. Both cards are discarded"). El mazo NO tenia ningun registro del
 * ultimo Plot jugado, asi que L22 introduce el subsistema de ventana
 * S.pendingNegation (ver engine.js). El Plot se ANUNCIA pero su efecto y su
 * coste NO se aplican hasta que la ventana se resuelve.
 *
 * DoD#4 exige un kind por efecto. Aqui hay DOS efectos y no tres cards:
 *  - plot_negate_prev     : anula CUALQUIER Plot. La comparten Hoax y Secrets
 *                          Man Was Not Meant to Know; lo que cambia es el
 *                          COSTE (dos ramas distintas, ver costMode).
 *  - plot_negate_computer : anula solo Plot que "concerns Computers or is used
 *                          on a Computer group" (Computer Security).
 *
 * INTERPRETACION DECLARADA de "concerns Computers or is used on a Computer
 * group": se implementa como (a) la Plot cuyo effect declara payAttr
 * "computer", o (b) la Plot cuyo texto impreso menciona "computer"
 * (/computer/i), o (c) la Plot cuyo objetivo era un grupo Computer. No hay
 * forma de distinguir mas sin ambigüedad el reglamento, asi que se declaran
 * las tres lecturas y se acepta cualquiera de ellas.
 *
 * TIMING: "may be played immediately after any other Plot card is played"
 * (Hoax, Secrets Man) y "It may be played at any time, as long as it used
 * immediately after the other card is played" (Computer Security). Ninguna
 * exige turno propio: son cartas de REACCION y se juegan por
 * E.resolveNegation(), nunca por E.playPlot(), asi que NO entran en la lista
 * `instant` de E.playPlot.
 *
 * COSTES (verbatim):
 *  - Hoax: "action(s) by group(s) with a total power of at least 6" — Poder
 *    COMBINADO de grupos propios, SIN atributo exigido (cualquier grupo), y
 *    ademas "You must also discard your own top undrawn Plot card" (costMode
 *    power6 + topDiscard:1).
 *  - Secrets Man: "you must either spend all Action tokens on your Illuminati
 *    (minimum of 1!), or discard your top two undrawn Plot cards without
 *    looking at them!" — dos costes alternativos (costMode
 *    illumAllOrDiscard2, con altCost:"topDiscard"). El precedent de
 *    illumTokenAll es case "mothersmarch" (engine.js:4772).
 *  - Computer Security: "costs an action from the Network or any Computer
 *    group" — The Network es un ILLUMINATI (effect.code === "network",
 *    precedent engine.js:5713) y hay 16 grupos con atributo "computer" en el
 *    mazo, luego las dos ramas son alcanzables.
 *
 * "18 and a Half Minute Gap" pertenece a esta misma familia por su clausula
 * temporal. (HUECO CERRADO en L30: la transcripcion completa salio del scribd
 * y vive en L30_FX.)
 * ------------------------------------------------------------------ */
const L22_FX = {
  'hoax': { kind:'plot_negate_prev',
    costMode:"power6", payMinPower:6, combined:true,
    topDiscard:1, discardsBoth:true, negateAnyPlot:true, reaction:true,
    t:'This card may be played immediately after any other Plot card is played, for any purpose. That card is canceled. Both cards are discarded. Use of this card requires action(s) by group(s) with a total power of at least 6. You must also discard your own top undrawn Plot card. Requires Action and Discard' },
  'secretsmanwasnotmeanttoknow': { kind:'plot_negate_prev',
    costMode:"illumAllOrDiscard2", illumTokenAll:true, altCost:"topDiscard",
    topDiscard:2, discardsBoth:true, negateAnyPlot:true, reaction:true,
    t:'This card may be played immediately after any other Plot card is played, for any purpose. That card has no effect. Both cards are discarded. To use this card, you must either spend all Action tokens on your Illuminati (minimum of 1!), or discard your top two undrawn Plot cards without looking at them! Requires Discard or All Illuminati Actions' },
  'computersecurity': { kind:'plot_negate_computer',
    costMode:'groupOrIllum', payAttr:'computer', illumCode:'network',
    discardsBoth:true, reaction:true,
    t:'This card completely negates any Plot card that concerns Computers or is used on a Computer group. It may be played at any time, as long as it used immediately after the other card is played. Using this card costs an action from the Network or any Computer group. Requires Network or Computer Action' }
};
const L22_FXN = {};
for (const k in L22_FX) { L22_FXN[norm(k)] = L22_FX[k]; }
/* L23 - RECURSO QUE DA UN BONO A UN ATAQUE YA DECLARADO.
 *
 * DECLARACION DE INTERPRETACION. Estas TRES cartas son Resources y las tres hacen
 * EXACTAMENTE lo mismo: usan su ACCION mientras un ataque ya esta declarado y
 * empujan un "+N" a ese ataque. Es el mismo criterio argumental que L5a (tres Plots
 * que empujan A.boosts comparten un unico kind porque solo cambian los CALIFICADORES,
 * que son datos), asi que aqui hay UN SOLO kind res_attack_bonus y los tres
 * calificadores viajan en el dato.
 *
 * LO QUE NO SE IMPLEMENTA, y por que (todo declarado en el audit):
 *  - "or to any Disaster" (Spear of Longinus). Un Disaster es un ataque instantaneo
 *    que NO pasa por computeStrength, luego no hay A.boosts que empujar: haria
 *    falta tocar el motor de Disasters, que es otro lote.
 *  - "Any attack aided by the Spear is considered Magic" (Spear of Longinus).
 *  - Las clausulas "cancel the action of ..." (Bigfoot, Loch Ness) y los valores
 *    negativos del Weather Satellite son de otro lote, no de esta familia.
 *
 * El printed de cada una es el de research/scribd_inwo_cards_full.html, VERBATIM.
 * El OCR de cards.js de estas tres esta manchado y truncado, asi que NO se copia. */
const L23_FX = {
  'mercenaries': { kind:'res_attack_bonus', mode:'atk_type_bonus',
    oncePerTurn:true, boostByAtkType:{destroy:4,control:1},
    needsOpenAttack:true,
    t:'This small, elite corps specializes in covert wet work and things that go BOOM Can act once per turn, giving +4 to any Attempt to Destroy, or +1 to any Attempt to Control. ACTION' },
  'spearoflonginus': { kind:'res_attack_bonus', mode:'any_destroy',
    unlimited:true, anyAttacker:true, boostValue:1, atkType:'destroy',
    countsMagic:true, needsOpenAttack:true,
    t:'This artifact, both sacred and cursed, can be used as often as you wish! It can give +1 to any Attack to Destroy (by any player), or to any Disaster. Any attack aided by the Spear is considered Magic, and magical defenses may help against it. Unique Magic Artifact' },
  'thelibraryatalexandria': { kind:'res_attack_bonus', mode:'target_attrs',
    unlimited:true, atkType:'control', boostValue:5,
    targetAttrsAny:['science','magic','computer'],
    needsOpenAttack:true,
    t:'Sure, they burned down the building, but the books were already checked out. Its the greatest storehouse of knowledge ever known, and its been guarded and enlarged, in deepest secrecy, for more than a thousand years. Give a +5 on any attempt to control any Science, Magic or Computer group. Unique' }
};
const L23_FXN = {};
for (const k in L23_FX) { L23_FXN[norm(k)] = L23_FX[k]; }
/* L24 - COMBINAR DOS ATAQUES DEL MISMO TIPO SOBRE EL MISMO OBJETIVO.
 *
 * Cartas: 251 Combined Disasters y 380 Spasm of Violence. Sus textos impresos son
 * LA MISMA FRASE con el nombre del tipo de ataque cambiado, asi que comparten un
 * unico kind (DoD#4 se cumple limpio: mismo dato de estado, mismos calificadores
 * salvo `comboType`, que es DATO).
 *
 * IMPRESO (verbatim de research/scribd_inwo_cards_full.html):
 *   251 'you may combine two Disasters on the same target! You must play both of
 *        the Disaster cards, as well. Pick one Disaster to be the main one, and
 *        follow all the instructions on its card. Add the Power (but none of the
 *        other effects) of the other Disaster.'
 *   380 '... two Assassinations on the same target! ... Pick one of the
 *        Assassinations to be the main one ... Add the Power (but none of the
 *        other effects) of the other Assassination.'
 *
 * DECLARACION DE INTERPRETACION (es lo que el motor implementa):
 *  - 'Pick one to be the MAIN one, and follow ALL the instructions on its card' ->
 *    el ataque combinado se evalua con el efecto de la carta MAIN: sus clausulas
 *    `power`, su `destroyMargin`, su restriccion de objetivo y su coste son los
 *    suyos. La carta SEGUNDA solo aporta Poder.
 *  - 'Add the Power (but none of the other effects) of the other Disaster' -> se
 *    suma `plotPowerFor(secondaryEff, tc, 10, nd)`, es decir SOLO el valor de su
 *    clausula `power` evaluada contra el mismo objetivo. NO se suman sus extras
 *    (addSummonerPower, mayAddPowerFromAligns, onPlay, altUse) ni su margen.
 *  - 'You must play both of the Disaster cards, as well' -> el motor exige las DOS
 *    cartas en tu mano, de kind `comboType`, DISTINTAS entre si, y las dos salen
 *    de la mano al resolverse.
 *  - 'on the same target' -> un unico `targetUid` compartido por las dos; no hay
 *    forma de combinarlas sobre objetivos distintos porque solo hay un objetivo.
 *  - TIMING: no son 'at any time'. El impreso no lo dice, luego NO entran en la
 *    lista `instant` de E.playPlot: exigen su propio turno (`requireOwnMain`).
 *
 * LO QUE NO SE IMPLEMENTA (declarado, no es deuda oculta):
 *  - El uso alternativo (P1-021) de la carta MAIN y de la carta SEGUNDA se ignora:
 *    el combinado es un ataque nuevo, no un ataque en curso al que se le anada un
 *    bonus, asi que `altUse` no aplica.
 *  - El margen de destruccion es el de la MAIN (es lo que dice el impreso:
 *    'follow all the instructions on its card').
 *  - March on Washington, Ketchup is a Vegetable y Faction Fight quedan FUERA del
 *    lote: los tres tambien se juegan 'junto con' otra carta, pero su efecto es
 *    distinto (sustituir una accion / volver el ataque privilegiado con +5 / dar
 *    +5 y volverlo Universal) y meterlos aqui violaria DoD#4.
 */
const L24_FX = {
  'combineddisasters': { kind:'combo_attack', comboType:'disaster', needsTwoOfType:true, sameTarget:true, mainFullInstructions:true, secondaryPowerOnly:true, mustPlayBoth:true, notInstant:true, t:"By playing this card, you may combine two Disasters on the same target! You must play both of the Disaster cards, as well. Pick one Disaster to be the main one, and follow all the instructions on its card. Add the Power (but none of the other effects) of the other Disaster." },
  'spasmofviolence': { kind:'combo_attack', comboType:'assassination', needsTwoOfType:true, sameTarget:true, mainFullInstructions:true, secondaryPowerOnly:true, mustPlayBoth:true, notInstant:true, t:"By playing this card, you may combine two Assassinations on the same target! You must play both of the Assassination cards, as well. Pick one of the Assassinations to be the main one, and follow all the instructions on its card. Add the Power (but none of the other effects) of the other Assassination." }
};
const L24_FXN = {};
for (const k in L24_FX) { L24_FXN[norm(k)] = L24_FX[k]; }

/* ================= L25 - MODIFICAR EL PRIVILEGIO DE UN ATAQUE EN CURSO =================
 * Las 3 cartas de esta familia escriben el MISMO dato de estado: el booleano
 * `S.attack.privilege` del ataque en curso. Por eso comparten UN SOLO kind con
 * `mode` por carta, que es exactamente el criterio que L5a y L23Jmearon para
 * `attack_boost` y `res_attack_bonus`: "un kind compartido es legitimo cuando el
 * DATO DE ESTADO es el mismo y solo cambian los calificadores, que son datos".
 *
 * LO QUE YA EXISTIA (medido, no supuesto):
 *  - `E.declareAttack` inicializa `S.attack` con `privilege:false` (engine.js:2689).
 *  - `case 'privileged_attack'` (346 Privileged Attack) la pone a true (engine.js:6183).
 *  - `E.addSupport` la LEE de verdad desde P1-026 (engine.js:2797): con el ataque
 *    privilegiado solo el atacante y el defensor pueden participar. O sea que el
 *    privilegio ya tiene efecto en el motor y L25 lo USA en las dos direcciones.
 *  - `E.togglePrivilege` concede/quita el privilegio al declarar el ataque y es el
 *    UNICO sitio que consume `illuEff(pid).privilegedPerTurn` (engine.js:2763-2770).
 *
 * TIMING: las tres se juegan CON un ataque ya declarado, igual que 346 (que esta en
 * la lista `instant` por el mismo motivo). Por eso van las tres ahi y el motor se
 * salta `requireOwnMain`: quien las juega no es necesariamente quien tiene el turno.
 *
 * INTERPRETACIONES DECLARADAS (con motivo):
 * 1. "interference itself is an action for each group that interferes" (194 y 226) es la
 *    UNICA clausula de coste de las dos. Se implementa como "necesitas al menos una
 *    ficha de accion de un grupo tuyo" (1 grupo que interfiere = 1 ficha). NO se puede
 *    pedir mas: el texto no dice cuantas y la faccion podria ser un Illuminati entero.
 * 2. "Playing this card is a free action" se cumple por construccion: jugar la Plot no
 *    cobra nada; lo que se gasta es la ficha de la INTERFERENCIA.
 * 3. "on either side" (194) y "You may totally negate the privilege of a privileged
 *    attack" (226) no ponen ninguna restriccion de bando: cualquier jugador puede
 *    quitarle el privilegio a cualquier ataque, incluido el suyo propio.
 * 4. 226 "the privilege may not be reinstated" se implementa con `S.attack.
    privilegeLocked`, que el guard de `case 'privileged_attack'` lee para rechazar
 *    volver a privilegiar ESE ataque. Es la unica forma de que la frase signifique algo.
 * 5. 253 Ketchup "The attack becomes Privileged" NO consume el cupo `privilegedUsed` ni
 *    exige `privilegedPerTurn`: esas reglas son de las cartas de Privileged Attack, y
 *    Ketchup no las imprime. DECLARADO, no accidental.
 * 6. 253 exige un ataque a DESTRUIR y objetivo Government porque es lo que imprime.
 */
const L25_FX = {
  'interference': { kind:'attack_privilege', mode:'revoke', anyTime:true, eitherSide:true, needsPrivilege:true, costActionOneGroup:true, noReinstate:false, t:"You may interfere with a privileged attack, on either side. No other players may interfere unless they use other Plot cards or special abilities. Playing this card is a free action, but interference itself is an action for each group that interferes." },
  'deepagent': { kind:'attack_privilege', mode:'revoke', anyTime:true, eitherSide:true, needsPrivilege:true, costActionOneGroup:true, noReinstate:true, permanentRevoke:true, t:"You may totally negate the privilege of a privileged attack. The attack continues, but the privilege may not be reinstated! Playing this card is a free action, but interference itself is an action for each group that interferes." },
  'ketchupisavegetable': { kind:'attack_privilege', mode:'grant_plus', anyTime:true, needsPrivilege:false, atkType:'destroy', targetAlign:'government', boostValue:5, grantPrivilege:true, noPrivilegeQuota:true, t:"Infiltrating government positions, your agents have deliberately announced stupid policies, undermining public trust. Play this card along with any Attack to Destroy any Government group. The attack becomes Privileged, and you get a +5 bonus." }
};
const L25_FXN = {};
for (const k25 in L25_FX) { L25_FXN[norm(k25)] = L25_FX[k25]; }

/* =============================================================================
 * L26 - HACER QUE UN RIVAL PIERDA PLOT CARDS
 * -----------------------------------------------------------------------------
 * Las tres imprimen "Play this card at any time. It requires an action by ..." y
 * las tres hacen que un rival se quede con menos Plot cards en la mano. Es UNA
 * sola familia (regla 6 del plan): un unico camino de motor ("valida at any time
 * + cobra el coste impreso + aplica el modo de perdida"), y lo que cambia es el
 * COMO se pierde la carta, que es justo lo que el impreso distingue:
 *
 *   187 Agent in Place      mira las ocultas del rival y el jugador descarta una
 *   266 George the Janitor  el rival elige una oculta y el jugador decide A CIEGAS
 *   395 The Internet Worm   quema la cima del mazo de Plot sin que nadie la vea
 *
 * DECLARACIONES (mismo formato numerado que L25):
 * 1. "Pick one rival" NO es eleccion de objetivo de jugador en 395. El mazo de Plot
 *    es GLOBAL (P1-025), asi que "the top three undrawn cards in HIS Plot deck" se
 *    cumple solo: hay una sola cima que quemar y no hay destino que elegir. Por eso
 *    395 no abre ventana de espionaje y por eso tampoco entra en PEEK_KINDS.
 * 2. 187 y 266 SI abren ventana de espionaje, asi que sus kinds van en PEEK_KINDS y
 *    se saltan `requireOwnMain` por la misma via que 303/322/386 ("at any time").
 * 3. 266 tiene DOS ETAPAS en la MISMA ventana: "That rival must now pick one of his
 *    hidden Plot cards. Now you decide (without looking) whether he must expose
 *    that card, or expose all his other hidden Plots." El impreso exige que el
 *    dueno decida SIN MIRAR, asi que la eleccion del rival se guarda como POSICION
 *    dentro de `data.cards` y NO se proyecta en `publicState` para el dueno.
 * 4. "Computer group(s) with a TOTAL Power of 3 or more" (395) NO es lo mismo que
 *    "one group with a Power 4 or more" (187), aunque los dos se declaren con
 *    `payMinPower`. Se distinguen por el kind, no por el campo: 187 busca UN grupo
 *    con `power>=payMinPower`; 395 SUMA los Poderes IMPRESOS de varios y no gasta
 *    hasta saber que llega. Es el mismo criterio que ya usa `force_align` (§50).
 * 5. "or by your Illuminati" (395) es el Illuminati GENERICO, sin codigo: por eso
 *    declara `payIllum:true` y no `illumCode` (que es el patron de 386, donde el
 *    impreso SI nombra un Illuminati concreto). El orden de pago es el de 386:
 *    primero los grupos por atributo, despues el Illuminati.
 * 6. El grupo que paga lo elige el MOTOR, no el jugador (mismo criterio que 303,
 *    322 y 386): el impreso dice "requires an action by one group", no "by a group
 *    of your choice".
 * ========================================================================== */
const L26_FX = {
  'agentinplace': { kind:'peek_discard', mode:'any_one_hidden', anyTime:true, payMinPower:4, discardOne:1,
    t:"Play this card at any time. This card requires an action by one group with a Power 4 or more. Pick one rival. You may look at all his hidden Plot cards, and pick one for him to discard!" },
  'georgethejanitor': { kind:'peek_choice', mode:'blind_expose', anyTime:true, payAnyGroup:true, stages:2, pickCount:1,
    t:"Boss? Their dumpster was full. I got as much as I could Play this card at any time. It requires an action by one group. Pick a rival. That rival must now pick one of his hidden Plot cards. Now you decide (without looking) whether he must expose that card, or expose all his other hidden Plots." },
  'theinternetworm': { kind:'deck_burn', mode:'illum_or_attr_power', anyTime:true, payAttrAny:['computer'], payMinPower:3, payIllum:true, burnCount:3,
    t:"All the dataits lost! Lost! Pick one of your rivals to suffer your wrath. The top three undrawn cards in his Plot deck are discarded. No one may look at them. Play this card at any time. It requires an action by your Illuminati, or by Computer group(s) with a total Power of 3 or more." }
};
const L26_FXN = {};
for (const k26 in L26_FX) { L26_FXN[norm(k26)] = L26_FX[k26]; }

/* L29 — P1-157/P1-158: las dos ultimas cartas del backlog mecanico.
 * Crop Circles (232): busqueda de mazo en draw phase, coste de accion de un
 * grupo Magic. Fnord (258) va en ROLL_FX (reacciona a rodaderos propios). */
const L29_FX = {
  'Crop Circles': {
    kind: 'cropcircles',
    requireActionFromAttr: 'magic',
    t: 'Play this card when you are entitled to draw either Plot or Group cards. ' +
       'You have 30 seconds to look through one deck and choose as many cards as ' +
       'you are currently entitled to draw. You must reshuffle the deck afterward. ' +
       'This costs an action from a Magic group. [Requires Magic Action]'
  }
};
const L29_FXN = {};
for (const k29 in L29_FX) { L29_FXN[norm(k29)] = L29_FX[k29]; }

/* L30 — P1-160: Forgery, Payoff y 18 and a Half Minute Gap. Textos verbatim de
 * research/scribd_inwo_cards_full.html. 18 and a Half Minute Gap CIERRA el hueco
 * de texto declarado en la familia L22 (ver comentario de arriba): la
 * transcripcion completa salio del scribd. */
const L30_FX = {
  'Forgery': {
    kind: 'resource_forge',
    t: 'Hah! You have been deceived by a clever duplicate—but we have the real thing! This card lets you make an automatic takeover of a Resource card from your hand, duplicating any Unique Resource already in play. Your Resource is the real one. The owner of the other one must discard it.'
  },
  'Payoff': {
    kind: 'dup_payoff',
    t: 'Play this card immediately when a rival plays a duplicate card for any Group you control. You have bought the loyalty of the dissident faction that your rival was courting. He must discard his duplicate Group card.'
  },
  '18 and a Half Minute Gap': {
    kind: 'plot_negate_steal',
    stealToHand: true,
    costMode: 'illumAllGap',
    gapDiscard: true,
    t: 'Play this card immediately after someone else plays a Plot card. That card has no effect. Instead, add it to your own hand! You must spend all the Action tokens now on your Illuminati (minimum 1!), and discard the top undrawn card from both your Plot and Groups decks. Requires Discards and All Illuminati Actions'
  }
};
const L30_FXN = {};
for (const k30 in L30_FX) { L30_FXN[norm(k30)] = L30_FX[k30]; }

/* L31 — P1-161: familia robo-extra + PMM. Textos verbatim de
 * research/scribd_inwo_cards_full.html. Fraternal Orders y Pentagon son Groups
 * con habilidad; Perpetual Motion Machine es Resource ligada; Let's You and Him
 * Fight y Senate Investigating Committee son Plots (Lyhf en cualquier momento,
 * Senate al comienzo del turno del rival). Hitler's Brain sigue como HUECO DE
 * TEXTO (no aparece en el scribd). */
const L31_FX = {
  'Fraternal Orders': {
    kind: 'fraternal_draw',
    t: "You think they look silly with their hats and their motor scooters. If you knew what those hats really meant, you'd never laugh at anything, ever again. By spending this group's action, you may draw another Group card at any time."
  },
  'Pentagon': {
    kind: 'corporate_extra_draw',
    t: 'Each Corporate group directly controlled by the Pentagon lets you draw one extra Plot card each turn.'
  },
  'Perpetual Motion Machine': {
    kind: 'linked_token_source',
    t: 'It works. It really works. And 27 scientists have gone mad, so far, trying to build another one. The group linked to this card device gets one extra Action token at the beginning of each turn.'
  },
  "Let's You and Him Fight": {
    kind: 'feud_pick',
    t: "You instigate a feud among the agents of the enemy, and they obligingly eliminate each other. Pick a rival and draw two Groups randomly from his hand. Choose one for him to discard; the other is returned to his hand. (For purposes of this card, Resources count as Groups.) If your victim has only one Group card, he loses it. Play this card at any time. It requires an action by your Illuminati. Requires Illuminati Action"
  },
  'Senate Investigating Committee': {
    kind: 'turn_start_lock',
    t: "Play this card at the beginning of any other player's turn. He may draw cards and place Action tokens, but can do nothing else. This card requires the action of a Government group with a Power of at least 5. It cannot affect the Discordians! No player can be hit by more than one Senate Investigating Committee in a single game. If someone tries a second time, the card has no effect and is discarded. Requires Government Action"
  }
};
const L31_FXN = {};
for (const k31 in L31_FX) { L31_FXN[norm(k31)] = L31_FX[k31]; }

/* L32 — P1-162: familia tokens-acciones (Brazil, England, Hawaii, Russia,
 * Center for Weird Studies, Market Manipulation, Power Grab, Weather
 * Satellite). Textos verbatim de research/scribd_inwo_cards_full.html.
 * Germany y Blitzkrieg quedan como HUECOS DE TEXTO (#7 y #8): el scribd no
 * los trae y el OCR de cards.js esta truncado a mitad de frase. */
const L32_FX = {
  'Brazil': {
    kind: 'controller_token_if',
    controllerAlign: 'corporate',
    t: 'The natural resources of Brazil give one extra Action token to the group that controls it, if that group is Corporate.'
  },
  'Hawaii': {
    kind: 'controller_token_if',
    controllerAlign: 'corporate',
    t: 'The traditional vacation spot for the worlds middle class, Hawaii gives one extra Action token EACH TURN to the group that controls it, if that group is Corporate.'
  },
  'England': {
    kind: 'self_tokens_double',
    t: 'Though Englands power is reduced today, her influence is still felt everywhere. England gets two action tokens every turn.'
  },
  'Russia': {
    kind: 'communist_bonuses',
    t: 'Russia has +4 for direct control of any Communist group, and a +2 for any attempt to control or destroy a Communist group. However, any Communist group gets a +4 for direct control of Russia!'
  },
  'Center for Weird Studies': {
    kind: 'weird_refuel',
    t: 'Home of the High Energy Cheese lab, the Bozon Control Project, and other things they dont teach in Physics class. Once per turn, on your turn, you may discard any Plot card from your hand and add an extra Action token to any of your Groups or Resources which has already used its action. This does not let a group use its Power twice in the same attack.'
  },
  'Market Manipulation': {
    kind: 'market_strip',
    t: 'This card may be used at any time. Remove the Action tokens from any Corporative group (if you choose) and any or all Bank groups. This does not count as an action.'
  },
  'Power Grab': {
    kind: 'extra_takeover',
    t: 'Play this card on your turn, immediately after your automatic takeover. You may make another automatic takeover of any Group or Resource. You turn ends immediately; you get new Action tokens, but you may do nothing else. Ends Turn'
  },
  'Weather Satellite': {
    kind: 'disaster_mod',
    t: 'Real weather satellites dont just report the weather. They change it. You may increase by 10, or decrease by 4, the power of any Hurricane, Rain of Frogs, or Tornado. You may increase by 4, or decrease by 2, the power of any other Attack to Destroy (including Disasters) against any Place except Space ones. The Satellite gets two Action tokens, but may not use them in the same attack.'
  }
};
const L32_FXN = {};
for (const k32 in L32_FX) { L32_FXN[norm(k32)] = L32_FX[k32]; }

/* L33 — P1-164: familia destruccion-proteccion. Textos verbatim de
 * research/scribd_inwo_cards_full.html. World War Three NO entra aqui: su kind
 * 'goal' ya lo declara L15_FX y pisarlo rompe el censo de 12 Goal cards
 * (test P1-010); su modificador de guerra se detecta via goalCardsExposed.
 * Huecos de texto #9-#13 (arkofthecovenant, annualconvention, coverofdarkness,
 * opportunityknocks, theholygrail) siguen sin FX. */
const L33_FX = {
  'Texas': {
    kind: 'plot_cache',
    t: 'You wouldnt believe whats hidden in the miles and miles of Texas plains. Theyre counting on that. You may place one Plot card (except a Goal) under Texas. It does not count against your limit, and cannot be exposed. You may use it at any time, but only for something involving Texas. You may switch it with another card, but only on your turn. If Texas is captured or destroyed, the Plot is lost.'
  },
  'And Stay Dead!': {
    kind: 'stay_dead',
    t: 'Play this card immediately after any Group has been destroyed or discarded by any player. It requires an action from a Magic group. The destroyed group is gone forever no card or special ability can revive it. Requires Magic Action'
  },
  'Counterspell': {
    kind: 'counterspell',
    t: 'Suddenly the candles flared brilliantly, and the servitors scattered. Too late! The altar exploded, and the roof began to sag Play this card when any Magic Resource is used to attack you or help an attack on you, in any way. You must use either the action of a Magic group or your Illuminati. That Resource is destroyed! Discard the card. Requires Magic or Illuminati Action'
  },
  'Head in a Jar': {
    kind: 'head_jar',
    t: 'Play this card when one of your Personalities is killed. It takes precedence over any enemy attempt to capture or permanently eliminate the destroyed card. Link this card to the Personality. It remains in play, but can never control any group that it didnt control before it went in the jar. It gets a +10 to defend against any further Assassinations. It can Attack to Destroy, or aid attacks with its Power, but its doing all its business by telephone'
  },
  'Cyborg Soldiers': {
    kind: 'cyborg_link',
    t: 'Link this card to any Violent group. The Power of that group is doubled. If that group is destroyed, the Cyborg Soldiers are also lost.'
  },
  'Hidden City': {
    kind: 'hidden_city',
    t: 'Control of the Hidden City gives your Illuminati +2 to their Power and Global Power. The Hidden City may be attacked using any Disaster card; it is not Huge or Coastal. It can be defended, in all ways, as though it were a Place with a Power of 10. It cannot be Devastated. If it is destroyed, another Hidden City may be played by any player.'
  },
  'Necronomicon': {
    kind: 'necro_link',
    t: 'Creepy old book. I thought it was just a story, but its realNO! It touched me!! Link this card to a Violent or Magic group. That groups Power is doubledbut if it ever rolls an 11 or 12 on any action, it is destroyed. The Necronomicon is not destroyed, just unlinkedThe destroyed group counts toward your victory conditions only if you are the Servants of Cthulhu!'
  },
  'Sucked Dry and Cast Aside!': {
    kind: 'sucked_burst',
    t: 'Multiply the Power of one of your groups, except the Illuminati, by 4for one action only. It is then considered destroyed, but does not count toward any Goal.'
  }
};
const L33_FXN = {};
for (const k33 in L33_FX) { L33_FXN[norm(k33)] = L33_FX[k33]; }

/* L34 — P1-165: familia ataque. Textos verbatim de research/scribd_inwo_cards_full.html.
 * Huecos de texto declarados (#14-#16): batf, cia, factionfight (solo OCR manchado).
 * Vultures queda SIN referente: este motor no descarta al fallar el takeover de un
 * Group desde la mano (applyAttackResult handTarget), asi que su reaccion no aplica. */
const L34_FX = {
  'Clone Arrangers': {
    kind: 'clone_revive',
    t: "Gives +4 on any attack to control a Personality (by replacing them with a clone). As its action, this group may restore to life any just-killed Personality card. Other groups cannot interfere in any way. The restored Personality may be placed on any open control arrow of any of your groups. If you control the Clone Arrangers, you automatically control the new card. The original Personality no longer counts as destroyed for the goals of whoever killed it."
  },
  "Angel's Feather": {
    kind: 'angel_reroll',
    t: "This item must be linked to a Peaceful group. Any failed Attack to Control made by the group, or any successful attack of any kind made against any Peaceful group you control, is re-rolled. The second roll counts. Unique Magic Artifact"
  },
  'Censorship': {
    kind: 'censor_boost',
    t: "This isn't a freedom-of-speech issue. This is a decency issue. We're closing you down. This card may be played by any Straight, Conservative or Government group which makes (or aids) an attack against a Media group. It gives an extra +15 Power to that attack and makes it Privileged."
  },
  'Death Mask': {
    kind: 'mask_join',
    t: "Whoever wears it can see a slightly different world through its staring eyeholes — and when the mask is removed, the different world is the true one. Link the Death Mask to any Magic group. That group can now use its action to enter any attack after the dice are rolled (if it could have entered normally, that is). If its Power is enough to change the result, that's what happens. Unique Magic Artifact"
  },
  'Eat the Rich!': {
    kind: 'rich_boost',
    t: "Carefully orchestrating the media, you create an insane groundswell of anger, blaming the wealthy and powerful for everything. This card may be played by any Media group which makes an Attack to Destroy against a Group with a Power of 6 or more, or aids that attack. It gives an extra +10 to that attack and makes it Privileged."
  },
  'Hammer of Thor': {
    kind: 'thor_boost',
    t: "This mystic artifact can act once per turn. Its action can be used to increase the Power of any Government or Violent group by 2, either to make any attack or to defend against an Attack to Destroy. Unique Magic Artifact"
  },
  'Read My Lips': {
    kind: 'lips_undo',
    t: "A public figure appears on national TV and talks his way out of everything! Play this card after a successful Attack to Control or Destroy any of your Personalities, except for an Assassination. The attack becomes a failure."
  },
  'Rogue Boomer': {
    kind: 'rogue_boost',
    t: "The commander of a nuclear missile sub is on your payroll. Gives +5 to any attempt to control any Nation, through intimidation. Or can be used once to give a +10 to any attempt to destroy any Place or to aid any Disaster! — but must then be discarded."
  },
  'Sweepstakes Prize': {
    kind: 'sweepstakes_link',
    t: "You may already be a winner! One of your Personalities has become unbelievably rich. Link this card to them. They now have a permanent +4 bonus on any direct Attack to Control they make. No player may have more than one Sweepstakes Prize in play."
  },
  'The Bronze Head': {
    kind: 'bronze_keep',
    t: "Its first recorded owner was Roger Bacon. He said it foretold the future. It does that and much more! If you play a Group card from your own hand, and fail in your attempt to take it over, this card is not discarded. Return it to your hand. Unique Magic Artifact"
  }
};
const L34_FXN = {};
for (const k34 in L34_FX) { L34_FXN[norm(k34)] = L34_FX[k34]; }

/* L35 (P1-166) — familia buffs estaticos y duales: 8 Plots/Resources sin mecanica.
 * Transcripcion de research (card_catalog + scribd). Toda la familia es pasiva:
 * los recursos colocan (no-op de colocacion con validacion de anfitrion) y sus
 * efectos viven en ganchos del motor (curPower/nodeResistance/
 * destroyDefenseBonus/computeStrength/countControlled/beginTurn). Solidarity,
 * The Corporate Masters y A Thousand Points of Light son PLOTS de un solo uso. */
const L35_FX = {
  'Clipper Chip': {
    kind: 'clipper_chip',
    t: "All Government groups in your Power Structure gain the ability to listen in on phone conversations worldwide. Only for legitimate law enforcement, of course. Increase the Power of all your Government groups by 2. You are also totally immune to the Phone Phreaks. If you ever have no Government groups, you must discard this Resource. No player may have more than one Clipper Chip in play at a time."
  },
  'Midas Mill': {
    kind: 'midas_mill',
    t: "Gold! Gold from sea water! Gold to fuel the plots of the Illuminati! The Power and Global Power of your Illuminati are both increased by 2. Or link the Mill to any Coastal group, and give it Global Power equal to its regular Power. Unique Gadget Artifact"
  },
  'Book of Kells': {
    kind: 'kells_boost',
    t: "This powerful grimoire increases the regular and Global Power of the owning Illuminati by 1. Or, if linked to a Magic group, it gives that group an extra Action token each turn. The group can make no Attack to Destroy on any turn it gets an extra token! Unique Magic Artifact"
  },
  'Celebrity Spokesman': {
    kind: 'spokesman_link',
    t: "Play this card any time except during an attack. Link any Personality you control to any Organization that is not Secret or Government, and has no opposed alignments. The Power of the Personality is increased to 4. The bonus is lost if either card is captured or destroyed."
  },
  'The Corporate Masters': {
    kind: 'corporate_double',
    t: "Any Corporate group with a Power of 4 or more counts double toward your total number of groups."
  },
  'A Thousand Points of Light': {
    kind: 'light_no_opposed',
    t: "Paranoia is reduced, and good feelings increase to a thoroughly unnatural extent. Opposed alignments now have no effect either on attempts to control or attempts to destroy."
  },
  'Solidarity': {
    kind: 'solidarity_x2',
    t: "Double the Resistance of all groups."
  },
  'Flying Saucer': {
    kind: 'saucer_def',
    t: "Linked to a Personality, the Flying Saucer gives him +10 against any Attack to Destroy or Assassination. It is captured or destroyed if he is. Left unlinked, as property of the Illuminati, the Flying Saucer lets you make one extra automatic takeover each turn. This may only be used for a Resource. If you make this extra takeover, you must discard your top undrawn Plot card in exchange. Unique Gadget Artifact"
  }
};
const L35_FXN = {};
for (const k35 in L35_FX) { L35_FXN[norm(k35)] = L35_FX[k35]; }

/* L36 — familia acciones de Resource (P1-167). Recursos con accion propia
 * (Bigfoot, Hallucinations, Loch Ness, Frog God) y Plots de tokens
 * (Mass Murder, Miracle Diet Plan) + el instantaneo Are We Having Fun Yet?.
 * Textos verbatim de cards.js (los recortes de OCR del pie se recortan). */
const L36_FX = {
  'Bigfoot': {
    kind: 'bigfoot_cancel',
    t: "Bigfoot Bigfoot has the power to distract any Media group by showing himself in public. By using his action, Bigfoot can cancel any action taken by any Media group. Bigfoot also gives a +3 on any attempt to control a Green group. Unique"
  },
  'Hallucinations': {
    kind: 'hallu_cancel',
    t: "Hallucinations You control a powerful telepath. Unfortunately, shes totally insanebut she can act once per turn, to project her madness into the mind of any Personality and cancel their action, or to give +3 on any attempt to destroy them. ACTION"
  },
  'Loch Ness Monster': {
    kind: 'ness_cancel',
    t: "Loch Ness Monster I saw it! It was there! Call the papers! Call the National Guard! Sell my stocks! By using Nessies action, you can cancel the action of any Coastal Place, or add +4 to any attempt to destroy a Coastal Place, or add +4 to the power of a Disaster aimed at such a place. Unique"
  },
  'The Frog God': {
    kind: 'froggod_interfere',
    t: "The Frog God The idols are both frightening and silly, and no one knows why the Masters keep them around You may interfere with a privileged attack, on either side. No other players may interfere unless they use other special cards. Interference is an action for each group that interferes, and use of this card is an action for the Frog God. Magic Artifact"
  },
  'Are We Having Fun Yet': {
    kind: 'arewe_cancel',
    t: "Are We Having “Boss, this secret society stuff is getting ofd. Can't we [8 take a vacation or start a band or something?” Play this card at any time. It requires an action by group(s) with total Power greater than that of the target. One action or special-ability use of the target is canceled"
  },
  'Mass Murder': {
    kind: 'massmurder_tokens',
    t: "Mass Murder A shocking news story distracts all media, and by the time it runs its course, the public has forgotten all aboutwhat WAS that issue, anyway? Remove all Action tokens from any or all Media groups in play (your choice), and cancel any just-taken actions by Media groups. Play this card at any time. It requires an action by your Illuminati, or by Media group(s) with Power 5. Requires Media or Illuminati Action"
  },
  'Miracle Diet Plan': {
    kind: 'miracledietplan',
    t: "Miracle Diet Plan Over 2,000,000 copies sold! Get your today! This card may be played at any time except during an attack, and counts as an action for a Media group. Triple the Power of the next action of any one Science group you now control. And remove the Action token(s) from any rival group (except an Illuminati), as the weird chemicals in your diet pills turn their minds to jelly Requires Media Action"
  }
};
const L36_FXN = {};
for (const k36 in L36_FX) { L36_FXN[norm(k36)] = L36_FX[k36]; }

/* L37 — familia reactivas (P1-168). Cover-Up reactivo, notas Ark/Grail, Serum,
 * Soulburner, Hitler's Brain y Backlash. Textos verbatim de cards.js. */
const L37_FX = {
  'Cover-Up': {
    kind: 'coverup_react',
    t: "Play this card at any time a Secret group has been successfully attacked. That attack becomes a failure It requires an action from another Secret group or Alternatively, you can use this card to nuliify an Exposed! card, pulling the group back into hiding, if it 1s played immediately. This is a free action. May Require Secret or Illuminati Action"
  },
  'Ark of the Covenant': {
    kind: 'ark_note',
    t: "White down the name of one of your groups and put it under this card. If that group is destroyed, 3 reveal the note. The group that destroyed it is also destroyed, unless it was an Illuminati. In that case, its oamer must choose one group to lose. The destroyed enemy group counts for your Goals, and you may put the name of another group in the Ark. You may change the name in the Ark during your Unique Magic Artifact"
  },
  'The Holy Grail': {
    kind: 'grail_note',
    t: "Write down the name of a Place and put it under this card. This is the secret location of the Holy Grail. You may not change it, If the Grail's site is destroyed or Devastated by an attack, reveal the note. The attack becomes an automatic failure. The Grail continues to protect that Place If the Grail's site is coptured, the Grail vanishes"
  },
  'Immortality Serum': {
    kind: 'serum_link',
    t: "By the way. If you join us, you cen live forever. This card may be used for ane Personality, Keep it unlinked until it is used. The link remains if the Personality is captured from you. You may use it to take control of any just-played Personality, including one from another player's hand! No die roll is required. Link the card to that Personality. Now nothing can kill that Personality, including destruction of a Place he's linked to, He also has +5 against ordinary attacks to destroy. You may also link it to a Personality you control"
  },
  'Soulburner': {
    kind: 'soulburner_hook',
    t: "Whenever a rival captures one of your groups, you may immediately draw a Plot card from his deck, or expose all his hidden Plots, If a rival destroys one of your groups, you may take two Plot cards from his deck, or expose all his hidden Plots and force him to discard a Plot of your choice"
  },
  "Hitler's Brain": {
    kind: 'brain_draw',
    t: "Was he Illuminated himself? You're not cleared for that. But the evil brain lies plotting, twisting the souls around it Draw an extra Plot card, or hide all your exposed Plots, any time you destroy a group. You may not take control of any Peaceful group while you have"
  },
  'Backlash': {
    kind: 'backlash_undo',
    t: "This card may be played at any time. It requires an action by some group with at least one alignment in common with the target, other than Fanatic! Any one change in the target's alignment, Power, or Resistance due to a Plot card is undone and retums to its original value. Remove the link, and discard that Plot card. This does not affect changes made by"
  }
};
const L37_FXN = {};
for (const k37 in L37_FX) { L37_FXN[norm(k37)] = L37_FX[k37]; }

/* L38 — familia ataques y takeovers (P1-169). Plots de ataque instantaneo
 * (Annual Convention), ataque privilegiado Media (Bimbo at Eleven), token
 * post-captura (Blitzkrieg), takeover automatico de Resource (The Stars Are
 * Right), sustituto de acciones (March on Washington) y bono con duplicado
 * (Faction Fight, texto OCR truncado: solo se implementa la clausula +5). */
const L38_FX = {
  'Annual Convention': {
    kind: 'annual_strike',
    t: "“Tragically, the organization's yearly meeting was in the path of the destruction : Play this card immediately after a Place has been destroyed or Devastated. It is an Instant Attack to Destroy any Organization in play. The Power of the attack is 12 if the affected Place was completely destroyed, or 9 if it was merely devastated. Groups capable of Mogic or Weird Sdence can interfere either for or against the attack. Other groups cannot aid either side."
  },
  'Bimbo at Eleven': {
    kind: 'bimbo_strike',
    t: "Bimbo at Eleven This card gives +5 on an Attack to Destroy any male Personality. The attack must come from a Media group. The attack becomes Privileged except for Media groups any Media group can interfere on either side! If the attack succeeds, the target is considered permanently disgraced and out of public life. Thus, he cannot be returned to play by any means!"
  },
  'Blitzkrieg': {
    kind: 'blitz_token',
    t: "Play this card after you take control of any Group Place an Action token on the newly-captured Group, so that it can act during the same turn it was"
  },
  'The Stars are Right': {
    kind: 'stars_takeover',
    t: "The Stars are Right Play this card on your turn. You may spend your Illuminati action, or the action(s) of Magic groups with a Power of at least 4, to make an automatic takeover of any Resource from your hand. Requires Magic or Illuminati Action"
  },
  'March on Washington': {
    kind: 'march_substitute',
    t: "March on Washington Play this card along with a Plot card that requires an action or actions. This card substitutes for any one action of a Power of 6 or less, from any Alignment or Attribute, though not an Illuminati action. However, you must discard the top undrawn Plot card from your own deck. You may March On Washington only once per turn."
  },
  'Faction Fight': {
    kind: 'faction_boost',
    t: "Played along with a duplicate card for any Group controlled by one of your rivals, this gives an extra +5 bonus to the attack, and makes that attack Using this card is not an action, bul the attack is"
  }
};
const L38_FXN = {};
for (const k38 in L38_FX) { L38_FXN[norm(k38)] = L38_FX[k38]; }

/* L39 — familia especiales (P1-170). Eliza, Unmasked!, Nice Idea. It's Mine Now.
 * corruption (sin subsystem Relief), opportunityknocks/vultures (sin ruta de
 * takeover fallido desde mano, §52) y coverofdarkness (efecto OCR cortado, §42)
 * quedan sin mecanica con motivo declarado. */
const L39_FX = {
  'Eliza': {
    kind: 'eliza_link',
    t: "Eliza can be linked to any Computer group, or to the Network. That group may take an extra action each turn! But if that extra action ever results in a roll of 11 or 12, Eliza has crashed. Discard this card and expose all your hidden Plot cards. No group may have more than one Eliza. Gadget"
  },
  'Unmasked!': {
    kind: 'unmasked_illum',
    t: "Play this card at any time, along with an Illuminati card from your hand. The new card becomes your Illuminati group, changing your powers and goals! The old card is discarded. If you already had an Agents card for the new Illuminati type, that card is lost."
  },
  "Nice Idea. It's Mine Now.": {
    kind: 'niceidea_steal',
    t: "This card may be used on any rival who has an exposed Goal card. It may be used only on your turn, and requires an action from your Illuminati Take his Goal card and put it in front of you, exposed. It's yours now Requires Illuminati Action"
  }
};
const L39_FXN = {};
for (const k39 in L39_FX) { L39_FXN[norm(k39)] = L39_FX[k39]; }

/* L70 - deltas Unlimited (canon del dueno: Unlimited / Factory Set,
 * Card_Changes.html 6-may-1995). Ver docs/audit/CARD_EDITION_DELTAS.md. */
const L70_FX = {
  'China': {
    kind: 'controller_token_if',
    controllerAlign: 'corporate',
    destroyPenalty: { value: -20 },
    t: 'The natural resources of China give one extra Action token to the group that controls it, if that group is Corporate. China has endured for thousands of years, and will likely be here for thousands more. Any attempt to destroy it, even a Disaster, has a penalty of -20.'
  },
  'Video Games': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { attr: 'computer' }, value: 3 }] },
    computerBoost: 1,
    t: 'Gives +3 on any attempt to control Convenience Stores or any Computer group. Gives +1 Power to all your other Computer groups!'
  },
  'Orbit One': {
    kind: 'combo_bonus',
    disasterImmune: { except: ['nuclearaccident', 'meteorstrike'] },
    orbitExtra: true,
    t: 'Each Science group directly controlled by Orbit One lets you draw one extra Plot card per turn. Orbit One is not affected by any Disaster cards except Nuclear Accident and Meteor.'
  },
  'Nephews of God': {
    kind: 'nephews',
    t: 'The leaders of this group hide inhuman cleverness behind a mask of slack-jawed imbecility. Each turn, roll 2 dice before you draw any cards. If you roll a 6 or less, you may draw one extra card from either of your decks.'
  }
};
const L70_FXN = {};
for (const k70 in L70_FX) { L70_FXN[norm(k70)] = L70_FX[k70]; }



/* L40 - reglas oficiales finales (P1-171). Textos de docs/audit/CARD_RESEARCH.md
 * (fuente secundaria local). I Lied sigue bloqueada (sin subsistema de tratos);
 * Cover of Darkness sigue con efecto truncado por OCR (solo flavor). ENTRAN en
 * BLOCKED_CARDS: Power for Its Own Sake (sin fuente local: solo el fragmento OCR
 * "including your llluminati group 3"; el texto jugado en L40 se retiro) y
 * Opportunity Knocks (exige ataque unico FUERA DE TURNO contra la carta del
 * descarte: requireOwnMain veta acciones fuera de turno y no hay camino de
 * ataque con objetivo en el descarte — subsistema ausente). */
const L40_FX = {
  'Vultures': {
    kind: 'vultures_grab',
    t: "Vultures Play this card after a rival plays a Group from his own hand, fails to take it over, and discards it. Place the discarded Group card in your own hand!"
  },
  'Tax Reform': {
    kind: 'tax_reform',
    t: "Tax Reform The IRS can now tax one Plot card from each player, at the beginning of its own turn, drawing from their decks."
  },
  'Hat Trick': {
    kind: 'hat_trick',
    t: "Hat Trick Play this card immediately after you use a Plot card. Discard this card instead, and put the other Plot card back into your hand. Using this card requires an action from a group. Requires Action"
  },
  "An Offer You Can't Refuse": {
    kind: 'offer_refuse',
    t: "An Offer You Can't Refuse Play this card at the beginning of your turn. You may draw not from your own deck, but from the deck of a rival! Or you may take one card each from two rivals' Plot decks. To do this, you must give up your chance to draw any Group cards this turn. Draw No Group Cards This Turn"
  },
  'Corruption': {
    kind: 'corruption_relief',
    t: "Corruption Play this card after Relief has come to a Devastated area. Corrupt local officials steal the supplies, and no new relief may be attempted for that area until after the next turn of the person playing this card."
  },
  'Xanadu': {
    kind: 'xanadu_loyal',
    t: "Xanadu Is it a piace... Xanadu is the ultimate vacation spot where all desires are fulfifed. Once one of your servants has visited Xanadu, he'll be loyal forever, just for the chance to go bock . If a card duplicating one of your Groups is played, it gives no bonus to an attempt to Control or Destroy your group."
  }
};
const L40_FXN = {};
for (const k40 in L40_FX) { L40_FXN[norm(k40)] = L40_FX[k40]; }

/* L41 — FAMILIA "bonos de ataque de los GRUPOS" (kind atk_bonus). Un solo kind
 * consume el motor (`groupAttackBonus` en engine.js) y cada carta solo aporta
 * DATOS: `scope` ('self' = solo el grupo atacante, 'owner' = todos los ataques de
 * su dueno), `clauses` (cada una con atkType + calificador `vs` + value) y `pick`
 * ('sum' por defecto; 'best' cuando el texto da un valor UNICO aunque casen dos
 * calificadores, p.ej. "+4, o +8 si es las dos cosas").
 * Calificadores `vs`: align/notAlign/aligns(+match), attr/notAttr/attrs(+match),
 * cardId. Todo verbatim de research/scribd_inwo_cards_full.html y del OCR; las
 * interpretaciones van declaradas en cada carta.
 * INTERPRETACIONES:
 *   - "direct control" (Al Gore, Democrats, Girlie Magazines) = el GRUPO es el
 *     atacante de un ataque a control; mismo criterio que Russia (L32), que ya
 *     modela su "+4 for direct control of any Communist group" como bono de
 *     ataque a control.
 *   - "Gives +N on any attempt to ..." (owner) = bono de TODOS los ataques del
 *     dueño mientras controla la carta, lo ejerza el grupo que lo ejerza.
 *   - "the Nuclear Power Plants" (Anti-Nuclear Activists): en el dataset el grupo
 *     nuclear es `nuclearpowercompanies` (Nuclear Power Companies); no existe
 *     otro grupo nuclear, asi que el calificador apunta ahi. */
const L41_FX = {
  'Al Gore': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'self', atkType: 'control', vs: { attr: 'green' }, value: 8 }],
    t: 'Al Gore Personality Has +8 for direct control of any Green group.'
  },
  'Gordo Remora': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'self', atkType: 'destroy', vs: { align: 'weird' }, value: 10 }],
    t: 'Gordo Remora Personality He mobilizes hate and fear against fringe groups — anything for a ratings point! Gordo gets a +10 bonus if he makes a direct attack to destroy a Weird group.'
  },
  'Anti-Nuclear Activists': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'owner', atkType: 'destroy', vs: { attr: 'science' }, value: 6 },
      { scope: 'owner', atkType: 'destroy', vs: { cardId: 'nuclearpowercompanies' }, value: 10 },
      { scope: 'owner', atkType: 'control', vs: { attr: 'green' }, value: 4 }
    ],
    pick: 'best',
    t: 'Anti-Nuclear Activists Gives +6 on attempt to destroy any Science group, or +10 against the Nuclear Power Plants. Give +4 on any attempt to control any Green group.'
  },
  'F.B.I.': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'self', atkType: 'destroy', vs: { align: 'criminal' }, value: 10 },
      { scope: 'owner', atkType: 'destroy', vs: { align: 'criminal' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { align: 'criminal' }, value: 2 }
    ],
    pick: 'best',
    t: 'F.B.I. Has +10 to directly destroy a Criminal group. Gives +4 on any attempt to destroy a Criminal group, or +2 on any attempt to control a Criminal group.'
  },
  'Madison Avenue': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'self', atkType: 'control', vs: { attr: 'media' }, value: 10 },
      { scope: 'owner', atkType: 'any', vs: { attr: 'media' }, value: 2 }
    ],
    pick: 'best',
    t: 'Madison Avenue Has +10 for direct control of any Media group, or gives +2 on any attempt to control or destroy any Media group.'
  },
  'L-4 Society': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'owner', atkType: 'any', vs: { attrs: ['science', 'space'], match: 'any' }, value: 4 },
      { scope: 'self', atkType: 'control', vs: { attr: 'space' }, value: 8 }
    ],
    pick: 'best',
    t: 'L-4 Society Gives +4 to any attempt to control or destroy any Science or Space group, or +8 for direct control of any Space group.'
  },
  'Republicans': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'self', atkType: 'control', vs: { align: 'government', notAttr: 'nation' }, value: 5 }],
    t: 'Republicans The Republicans have an extra +5 for direct control of any Government group that is not a Nation.'
  },
  'Semiconscious Liberation Army': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'owner', atkType: 'destroy', vs: {}, value: 3 }],
    t: 'Semiconscious Liberation Army Gives +3 on any attempt to destroy any group.'
  },
  'United Nations': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'owner', atkType: 'control', vs: { attr: 'nation' }, value: 6 }],
    t: 'United Nations Gives +6 on any attempt to control any Nation.'
  },
  'Telephone Psychics': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'self', atkType: 'control', vs: { cardId: 'ronaldreagan' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'nancyreagan' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'tabloids' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { attr: 'media', maxPower: 2 }, value: 6 }
    ],
    pick: 'best',
    t: 'Telephone Psychics +6 for direct control of either Ronald or Nancy Reagan, for the Tabloids, or for any Media group with a Power of 1 or 2.'
  }
};
const L41_FXN = {};
for (const k41 in L41_FX) { L41_FXN[norm(k41)] = L41_FX[k41]; }

/* L42 — FAMILIA "bonos de DEFENSA de los GRUPOS" (kinds def_bonus y combo_bonus).
 * El calificador `vsAtk` mira el BANDO ATACANTE (atacante o ayudantes, "made by,
 * or aided by"). `mode`: 'resist' (ataques a control), 'power' (a destruir) o
 * 'both'. combo_bonus lleva las mitades atk/def de la MISMA carta (Black
 * Activists y Trekkies tienen ambas). Las cuatro cartas son el texto impreso
 * COMPLETO: no queda ninguna habilidad fuera de estos kinds.
 * INTERPRETACION declarada (Secular Humanists): "-3 Power" a los ataques
 * enemigos es equivalente a +3 de defensa (mismo delta en el total), asi que se
 * modela como bono de defensa 'both'. */
const L42_FX = {
  'Antiwar Activists': {
    kind: 'def_bonus',
    clauses: [{ scope: 'owner', mode: 'resist', vsAtk: { align: 'government' }, value: 4 }],
    t: 'Antiwar Activists Gives all groups in your Power Structure an extra +4 Resistance against any attack made by (or aided by) a Government group.'
  },
  'Black Activists': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { align: 'liberal' }, value: 2 }] },
    def: { clauses: [{ scope: 'owner', mode: 'both', vsAtk: { align: 'liberal' }, value: 4 }] },
    t: 'Black Activists Gives +2 to any attempt to control any Liberal group. Gives +4 to your defense against any attack made, or aided, by a Liberal group.'
  },
  'Secular Humanists': {
    kind: 'def_bonus',
    clauses: [{ scope: 'owner', mode: 'both', excludeSelf: true, vsAtk: { aligns: ['straight', 'conservative'], match: 'any' }, value: 3 }],
    t: 'Secular Humanists While you control this group, all Straight or Conservative groups will be so distracted that any attacks they make against your other groups will be at -3 Power.'
  }
};
const L42_FXN = {};
for (const k42 in L42_FX) { L42_FXN[norm(k42)] = L42_FX[k42]; }

/* L43 — free_interfere: ayudar u oponerse SIN alineacion comun, cuando el ataque
 * es de/hacia el tipo declarado. Se combina con atk_bonus via combo_bonus (Big
 * Media y Junk Mail tienen ambas mitades en su texto). El caso de Junk Mail
 * "may attack any Secret group directly" no necesita mecanica: declareAttack no
 * exige alineacion comun para atacar (solo flecha abierta), asi que esa frase ya
 * se cumple por construccion. */
const L43_FX = {
  'Big Media': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'any', vs: { attr: 'media' }, value: 4 }] },
    fi: { side: 'both', vs: { attr: 'media' } },
    t: 'Big Media Gives +4 to any attempt to control or destroy other Media. May aid oppose any attack made by, or against, any other Media group.'
  },
  'Junk Mail': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { attr: 'secret' }, value: 6 }] },
    fi: { side: 'target', vs: { attr: 'secret' } },
    t: 'Junk Mail This group may attack any Secret group directly, or aid or oppose any attack on a Secret group. Gives a +6 to any attempt to take control of a Secret group.'
  }
};
const L43_FXN = {};
for (const k43 in L43_FX) { L43_FXN[norm(k43)] = L43_FX[k43]; }

/* L44 — piezas sueltas que cierran cartas enteras:
 * - atk_flip (mitad 'flip' de combo_bonus): "+N, rather than the normal -4" —
 *   anula TODAS las penalizaciones por alineaciones compartidas y pone el valor
 *   neto (groupAttackFlip en engine.js).
 * - noGoalOnDestroy: destruir la carta no cuenta para Goals (Media Sensation).
 * - noDestroy: la carta no puede ser destruida (Joggers) — lo lee destroyGroup.
 * - Los atk_bonus ya aplican a Instant Attacks (announcePlotInstantAttack), asi
 *   que Urban Gangs ("including Assassinations") queda completa con un
 *   atk_bonus atkType:'destroy'.
 * FUERA por rigor: Tobacco Companies (le falta el alignment Government en el
 * dataset para que el -4 exista que anular) y TV Preachers ("net +6" sobre
 * tipteres, no sobre toda la estructura del dueno). */
const L44_FX = {
  'The Mafia': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'any', vs: { align: 'criminal' }, value: 2 }] },
    flip: { clauses: [{ scope: 'self', atkType: 'destroy', vs: { align: 'criminal' }, value: 4 }] },
    t: 'The Mafia Has a +4, rather than the normal -4, to destroy any Criminal group directly. Also gives its owner a +2 on any attempt to control or destroy any Criminal group.'
  },
  'International Communist Conspiracy': {
    kind: 'combo_bonus',
    atk: {
      pick: 'best',
      clauses: [
        { scope: 'owner', atkType: 'control', vs: { attr: 'communist' }, value: 3 },
        { scope: 'owner', atkType: 'control', vs: { puppetOfAttr: 'communist' }, value: 3 }
      ]
    },
    t: 'International Communist Conspiracy +3 on any attempt to control any Communist group, or any puppet of a Communist group. The International Communist Conspiracy also has a +4, rather than a -4, for direct control of any Fanatic Communist group.'
  },
  'Urban Gangs': {
    kind: 'atk_bonus',
    clauses: [{ scope: 'owner', atkType: 'destroy', nonInstant: true, vs: {}, value: 2 }],
    t: 'Urban Gangs Gives +2 on any attempt to destroy another group, including Assassinations.'
  },
  'Joggers': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'assassination', vs: {}, value: 2 }] },
    noDestroy: true,
    t: 'Joggers No one ever suspects a harmless jogger. This group gives a +2 on any Assassination attempt. This group may not be destroyed.'
  },
  'Media Sensation': {
    kind: 'no_goal_destroy',
    noGoalOnDestroy: true,
    t: 'Media Sensation Personality Write in any name from todays headlines. Any number of Media Sensations may be in play, as long as the names are different and dont duplicate any regular Personality card. Destroying a Media Sensation does not count toward any Goal they come and go too fast.'
  }
};
const L44_FXN = {};
for (const k44 in L44_FX) { L44_FXN[norm(k44)] = L44_FX[k44]; }

/* L45 — pasivas de poder y de inmunidad (kinds attack_immune, power_grant,
 * power_per_count, aid_power via combo_bonus). Los helpers viven en engine.js
 * (attackImmuneBlocked, grantPowerBonus, ppcSelfBonus y el aid en addSupport).
 * LIMITACION declarada: attack_immune solo se aplica a ataques normales
 * (declareAttack); los Instant Attacks no tienen nodo atacante identificable. */
const L45_FX = {
  'Goldfish Fanciers': {
    kind: 'attack_immune',
    vsAtk: { align: 'fanatic' },
    t: 'Goldfish Fanciers Your entire Power Structure is completely immune to attacks by Fanatic groups. No, were really not going to explain why.'
  },
  'A.M.A.': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'any', vs: { attr: 'science' }, value: 5 }] },
    fi: { side: 'both', vs: { attr: 'science' } },
    aid: { clauses: [{ vs: { attr: 'science' }, value: 5 }] },
    t: 'A.M.A. The A.M.A. has 5 for a direct attack on any Science group, or gives a +5 bonus when it uses its Power to aid any Science group against an attempt to control or destroy. May aid or oppose any attack made by, or against, any Science group.'
  },
  'Loan Sharks': {
    kind: 'power_per_count',
    eachOf: { align: 'criminal' },
    v: 1,
    t: 'Loan Sharks The Loan Sharks get +1 Power for every other Criminal group in your Power Structure.'
  },
  'Moral Minority': {
    kind: 'power_per_count',
    eachOf: { align: 'straight' },
    v: 1,
    t: 'Moral Minority The power of the Moral Minority is increased by 1 for every other Straight group in your power structure.'
  },
  'Recording Industry': {
    kind: 'power_grant',
    clauses: [
      { vs: { attr: 'media', subtype: 'personality' }, value: 2 },
      { vs: { subtype: 'personality', notAttr: 'media' }, value: 1 }
    ],
    t: 'Recording Industry Increase the Power of all your Media Personalities by 2, and all your other Personalities by 1.'
  }
};
const L45_FXN = {};
for (const k45 in L45_FX) { L45_FXN[norm(k45)] = L45_FX[k45]; }

/* L46 — acciones de grupo y pasivas de mano/privilegio:
 * - group_action: el grupo gasta SU ficha y E.useGroupAction ejecuta el efecto
 *   (la UI ofrece el boton con el patron pendbar).
 * - hand_limit_bonus: +N al limite de Plot en mano mientras se controle.
 * - combo_bonus con breakPrivilege + fi.onlyPrivileged: "can interfere in any
 *   privileged attack... making that attack no longer privileged".
 * Israel ademas tiene atk_bonus (control del Mossad). LIMITACION: el fi de
 * Moonies/Israel es 'any privileged attack' (sin calificador). */
const L46_FX = {
  'Conspiracy Theorists': {
    kind: 'hand_limit_bonus',
    v: 1,
    t: 'Conspiracy Theorists While you control this group, you may have one extra Plot card in your hand at all times.'
  },
  'Silicon Valley': {
    kind: 'group_action',
    act: 'extra_plot_draw',
    t: 'Silicon Valley On your turn, you can use Silicon Valleys action to draw an extra Plot card.'
  },
  'Psychiatrists': {
    kind: 'group_action',
    act: 'discard_exposed',
    exceptGoal: true,
    t: 'Psychiatrists By using its action, this group may force a rival to discard any one exposed Plot except a Goal.'
  },
  'Templars': {
    kind: 'group_action',
    act: 'discard_exposed',
    pickChoice: true,
    t: 'Templars By using this groups action, you may force any rival to discard one exposed Plot card of your choice.'
  },
  'Society for Creative Anarchism': {
    kind: 'group_action',
    act: 'discard_groups_top',
    t: 'Society for Creative Anarchism By using this groups action, you may force a rival to discard the top card from his Groups deck.'
  },
  'Moonies': {
    kind: 'combo_bonus',
    fi: { onlyPrivileged: true },
    breakPrivilege: true,
    t: 'Moonies As their action, the Moonies can interfere in any privileged attack, regardless of alignments, making that attack no longer privileged.'
  },
  'Religious Reich': {
    kind: 'combo_bonus',
    fi: { onlyPrivileged: true, side: 'attacker', vs: { aligns: ['straight', 'conservative'], match: 'any' } },
    breakPrivilege: true,
    t: 'Religious Reich This group can interfere in any privileged attack made by, or with the help of, any Straight or Conservative group. If it does so, that attack is no longer privileged.'
  },
  'Israel': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { cardId: 'mossad' }, value: 8 }] },
    fi: { onlyPrivileged: true },
    breakPrivilege: true,
    t: 'Israel Gives +8 on any attempt to control the Mossad. Israel can interfere in any attack, regardless of alignment, even if it was privileged. The privilege is negated.'
  }
};
const L46_FXN = {};
for (const k46 in L46_FX) { L46_FXN[norm(k46)] = L46_FX[k46]; }

/* L47 — mirar/exponer la mano del rival (Post Office, Phone Company) y la
 * tirada de Places (Flat Earthers). Handlers en E.useGroupAction:
 *   look_hand        — mirar es FREE MOVE (sin ficha); con opts.expose se usa
 *                      la segunda frase del impreso y gasta la ficha.
 *   places_roll_draw — Flat Earthers: 2d6 <= Places controlados. */
const L47_FX = {
  'Post Office': {
    kind: 'group_action',
    act: 'look_hand',
    what: 'group',
    count: 2,
    t: 'Post Office During your turn, you may draw any two Group cards randomly from the hand of a rival, and look at them. This is a free move. At any time, the Post Office may use its action to draw any two Group cards randomly from the hand of a rival and show them to all players!'
  },
  'Phone Company': {
    kind: 'group_action',
    act: 'look_hand',
    what: 'plot',
    count: 2,
    t: 'Phone Company During your turn, you may draw any two hidden Plot cards randomly from the hand of a rival, and look at them. This is a free move. At any time, the Phone Company may use its action to draw any two hidden Plot cards randomly from the hand of a rival and expose them!'
  },
  'Flat Earthers': {
    kind: 'group_action',
    act: 'places_roll_draw',
    t: 'Flat Earthers For their action, you may roll 2 dice. If your roll is equal to or less than the number of Places you control, the Flat Earthers weird alternate geology has led them to a gold strike, and you may draw as many Plot cards as the number you rolled.'
  }
};

const L47_FXN = {};
for (const k47 in L47_FX) { L47_FXN[norm(k47)] = L47_FX[k47]; }

/* L48 — pasivas de alineacion/poder de grupo (6 cartas):
 *   puppet_align — los titeres del grupo con el efecto leen sus alineaciones
 *                  modificadas (Ross Perot, Saturday Morning Cartoons).
 *   align_swap   — el atacante de su dueño cambia un par de alineaciones
 *                  (Wall Street: Corporate <-> Government).
 *   vsList en fi — calificadores alternativos (Dinosaur Park: Corporate O Science).
 *   scope 'parent' — el grupo con el efecto es TIETE del atacante (S.F.F.).
 *   grant.excludeSelf / attack_immune.notAttr — Princess Di. */
const L48_FX = {
  'Science Fiction Fans': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'any', vs: { attr: 'computer' }, value: 2 },
      { scope: 'owner', atkType: 'control', vs: { align: 'weird' }, value: 2 },
      { scope: 'parent', atkType: 'any', vs: { attr: 'computer' }, value: 6 }
    ] },
    t: 'Science Fiction Fans Gives +2 to any attempt to control or destroy any Computer group. Gives its master +6 to any such attempt. Gives +2 to any attempt to control any Weird group.'
  },
  'Princess Di': {
    kind: 'combo_bonus',
    grant: { clauses: [{ scope: 'owner', align: 'liberal', excludeSelf: true, value: 1 }] },
    immune: { vsAtk: { aligns: ['peaceful', 'liberal'], match: 'any', notAttr: 'media' } },
    t: 'Princess Di All your other Liberal groups get +1 Power. Princess Di, and her puppets, are immune to attack by your rivals Peaceful or Liberal groups except for Media.'
  },
  'Ross Perot': {
    kind: 'puppet_align',
    add: ['straight', 'conservative'],
    remove: ['weird', 'liberal'],
    t: 'Ross Perot Any group controlled by Perot immediately becomes Straight and Conservative, losing any Weird or Liberal alignments it had. This is a permanent change, but the alignments will revert to normal if the group gets another master.'
  },
  'Saturday Morning Cartoons': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { align: 'violent' }, value: 2 }] },
    puppet_align: { add: ['violent'] },
    t: 'Saturday Morning Cartoons Gives +2 to any attempt to control any Violent group. The Cartoons also have the power to make other groups violent. Any puppet of the Cartoons becomes Violent.'
  },
  'Wall Street': {
    kind: 'combo_bonus',
    align_swap: { swap: ['corporate', 'government'] },
    def: { clauses: [{ scope: 'self', mode: 'resist', vsDef: { isPuppetOf: true }, value: 10 }] },
    t: 'Wall Street Always has the option to treat any Corporate group as though it was Government, or vice versa, when it makes or aids an attack. Any puppet of Wall Street has an extra +10 Resistance.'
  }
};
const L48_FXN = {};
for (const k48 in L48_FX) { L48_FXN[norm(k48)] = L48_FX[k48]; }

/* L49 — acciones de mover/quitar ficha (combo con ga) + inmunidades:
 *   act strip_token  - S.M.O.F. (Weird rival).
 *   act move_free    - Offshore Banks (propios), Phone Phreaks (cualquiera).
 *   act reorg        - Elders of Zion (move + coste Illuminati).
 * LIMITACION declarada (reorg): un movimiento por uso; reorganizar la estructura
 * entera son N usos de la misma accion (el impreso lo permite, la UI no tiene
 * modo multi-movimiento). */
const L49_FX = {
  'S.M.O.F.': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'control', vs: { align: 'weird' }, value: 2 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'sciencefictionfans' }, value: 4 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'trekkies' }, value: 4 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'wargamers' }, value: 4 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'comicbooks' }, value: 4 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'tradingcardgames' }, value: 4 }
    ] },
    ga: { act: 'strip_token', attr: 'weird' },
    t: 'S.M.O.F. Has +2 for any attempt to control any Weird group. Has an extra +4 for direct control of SF Fans, Trekkies, Wargamers, Comic Books or Trading Card Games. Once per turn, on the owning players turn, SMOF can remove the Action token from one Weird group owned by any rival. This is a free action.'
  },
  'Offshore Banks': {
    kind: 'combo_bonus',
    immune: { vsAtk: { aligns: ['government', 'corporate', 'criminal'], match: 'any' }, onlyDestroy: true },
    ga: { act: 'move_free', own: true },
    t: 'Offshore Banks This group is immune to any Attack to Destroy by Government, Corporate or Criminal groups! The Offshore Banks are used to reorganizing phony corporations often twice a day. You may move any group you control to any other legal position in your Power Structure once per turn, on your turn, as a free action.'
  },
  'Phone Phreaks': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'any', vs: { attr: 'computer' }, value: 6 }] },
    ga: { act: 'move_free', anyGroup: true },
    t: 'Phone Phreaks Gives +6 on any attempt to control or destroy any Computer group. By using this groups action, you may move any group belonging to any player except puppets of rival Illuminati groups to any other control arrow in their same Power Structure, at any time except during an attack.'
  },
  'Elders of Zion': {
    kind: 'combo_bonus',
    ga: { act: 'reorg', illumCost: true },
    t: 'Elders of Zion An ancient and subtle brotherhood, the Elders know well the art of conspiracy. They can reorganize your entire Power Structure. This must take place on your turn, and requires their action and an action from your Illuminati.'
  }
};
const L49_FXN = {};
for (const k49 in L49_FX) { L49_FXN[norm(k49)] = L49_FX[k49]; }

/* L50 — inmunidades condicionales, doble poder violento (KKK) y proteccion del
 * master (Intellectuals). Piezas: attack_immune.protects, grant.vs.masterOf,
 * kkk_double, master_protect (comprueba en declareAttack). */
const L50_FX = {
  'Empty Vee': {
    kind: 'combo_bonus',
    immune: { vsAtk: { align: 'straight' }, protects: { attr: 'media' } },
    grant: { clauses: [{ scope: 'owner', vs: { subtype: 'personality' }, value: 1 }] },
    t: 'Empty Vee This group, and all other Media groups in your Power Structure, are totally immune to attacks from Straight groups. Each Personality you control gets +1 to its own Power.'
  },
  'Robot Sea Monsters': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'destroy', vs: { align: 'corporate' }, value: 4 },
      { scope: 'owner', atkType: 'destroy', vs: { align: 'government' }, value: 4 },
      { scope: 'owner', atkType: 'destroy', vs: { attr: 'coastal' }, value: 4 },
      { scope: 'self', atkType: 'destroy', vs: { cardId: 'japan' }, value: 10 },
      { scope: 'self', atkType: 'destroy', vs: { cardId: 'california' }, value: 10 }
    ], pick: 'best' },
    t: 'Robot Sea Monsters Gives +4 to any attempt to destroy any Corporate or Government group, or any Coastal Place, including with a Disaster except in Space. Has +10 to any direct attempt to destroy Japan or California.'
  },
  'KKK': {
    kind: 'kkk_double',
    t: 'KKK If the KKK makes or aids an attempt to destroy any Peaceful group, all Violent groups in that attack, on both sides, have doubled Power.'
  },
  'Intellectuals': {
    kind: 'combo_bonus',
    mp: { masterMedia: true },
    grant: { clauses: [{ scope: 'owner', vs: { masterOf: true }, value: 1 }] },
    t: 'Intellectuals A Media group which controls the Intellectuals cannot be captured, or destroyed except by a Disaster or Assassination, and its own Power is increased by 1.'
  }
};
const L50_FXN = {};
for (const k50 in L50_FX) { L50_FXN[norm(k50)] = L50_FX[k50]; }

/* L51 — masivas con piezas existentes + dos piezas menores:
 *   ignoreDiscordian (Deprogrammers) y def.vsDef.masterOf (Local Police). */
const L51_FX = {
  'California': {
    kind: 'power_grant',
    clauses: [{ scope: 'owner', vs: { attr: 'media' }, value: 1 }],
    t: 'California All your Media groups have +1 Power.'
  },
  'Cycle Gangs': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'destroy', nonInstant: true, vs: {}, value: 2 },
      { scope: 'owner', atkType: 'disaster', vs: { notAttr: 'space' }, value: 4 }
    ], pick: 'best' },
    t: 'Cycle Gangs Gives a +2 on any attempt to destroy another group, or a +4 to any Disaster you play (except in Space).'
  },
  'Telephone Psychics': {
    kind: 'atk_bonus',
    clauses: [
      { scope: 'self', atkType: 'control', vs: { cardId: 'ronaldreagan' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'nancyreagan' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'tabloids' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { attr: 'media', maxPower: 2 }, value: 6 }
    ],
    pick: 'best',
    t: 'Telephone Psychics +6 for direct control of either Ronald or Nancy Reagan, for the Tabloids, or for any Media group with a Power of 1 or 2.'
  },
  'Hillary Clinton': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'control', vs: { cardId: 'billclinton' }, value: 2 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'democrats' }, value: 2 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'congressionalwives' }, value: 2 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'billclinton' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'democrats' }, value: 6 },
      { scope: 'self', atkType: 'control', vs: { cardId: 'congressionalwives' }, value: 6 }
    ] },
    t: 'Hillary Clinton Gives +2 to any attempt to control Bill Clinton, Congressional Wives, or Democrats. +6 to take direct control of any of these groups.'
  },
  'Deprogrammers': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'destroy', vs: { align: 'weird' }, value: 4 },
      { scope: 'owner', atkType: 'destroy', vs: { align: 'fanatic' }, value: 4 },
      { scope: 'owner', atkType: 'destroy', vs: { aligns: ['weird', 'fanatic'], match: 'all' }, value: 8 }
    ], pick: 'best' },
    ignoreDiscordian: true,
    t: 'Deprogrammers Gives a +4 to any attempt to destroy a Weird or Fanatic group, or +8 if the target is both Weird and Fanatic. Discordias immunity to Straight groups does not extend to the Deprogrammers.'
  },
  'Local Police Departments': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'destroy', vs: { align: 'criminal' }, value: 4 }] },
    grant: { clauses: [{ scope: 'owner', vs: { masterOf: true }, value: 1 }] },
    def: { clauses: [{ scope: 'self', mode: 'resist', vsDef: { masterOf: true }, value: 3 }] },
    noDestroy: true,
    t: 'Local Police Departments Gives +4 to any attempt to destroy a Criminal group. This groups master gets +1 Power and +3 Resistance. This group cannot be destroyed.'
  }
};
const L51_FXN = {};
for (const k51 in L51_FX) { L51_FXN[norm(k51)] = L51_FX[k51]; }

/* L52 — Count Dracula (+10 Resistencia al controlarlo, indestructible salvo
 * Magic, muerto permanente) y Pollsters (anula penalizaciones de alineacion
 * cuando su dueno esta en el ataque). LIMITACION: "Magic group or card" se
 * modela solo por el atributo del atacante. */
const L52_FX = {
  'Count Dracula': {
    kind: 'combo_bonus',
    def: { clauses: [{ scope: 'self', mode: 'resist', vsAtk: {}, value: 10 }] },
    immune: { vsAtk: { notAttr: 'magic' }, onlyDestroy: true },
    stayDead: true,
    t: 'Count Dracula Dracula has +10 on any direct attempt to control The Count cannot be destroyed unless a Magic group or card is used. But if destroyed, he is permanently dead nothing can bring him back.'
  },
  'Pollsters': {
    kind: 'pollster_shield',
    t: 'Pollsters If the Pollsters are involved in an attack, you may ignore any bonuses or penalties for the alignments of the attacker and defender, if they work against you. Of course, those bonuses or penalties which help you will still count.'
  }
};
const L52_FXN = {};
for (const k52 in L52_FX) { L52_FXN[norm(k52)] = L52_FX[k52]; }

/* L53 — hooks de resultado (engine.resolveAttack):
 *   tokenOnFail        - Ninjas: recupera su ficha tras un intento fallado.
 *   undergroundnewspapers - su dueno roba una Plot al ayudar a destruir un
 *                          Corporate/Straight/Government.
 * LIMITACION declarada (Lawyers): "defend against any attack involving either a
 * Government or a Corporate group" se modela con dos clausulas (atacante o
 * ayudantes de ese alineamiento); "involving" incluye AYUDANTES, no al defensor.
 */
const L53_FX = {
  'Ninjas': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'assassination', vs: {}, value: 4 },
      { scope: 'owner', atkType: 'destroy', nonInstant: true, vs: {}, value: 2 }
    ] },
    def: { clauses: [{ scope: 'self', mode: 'power', vsAtk: {}, value: 10 }] },
    tokenOnFail: true,
    t: 'Ninjas Gives a +4 on any Assassination attempt, and a +2 on any nonInstant Attack to Destroy. Any attempt to destroy the Ninjas is at a -10 penalty, and any failed attempt to control or destroy them gives them an Action token.'
  },
  'Underground Newspapers': {
    kind: 'undergroundnewspapers',
    t: 'Underground Newspapers Whenever this group helps to destroy a Corporate, Straight or Government group, draw an extra Plot card.'
  },
  'Lawyers': {
    kind: 'combo_bonus',
    def: { clauses: [
      { scope: 'owner', mode: 'both', vsAtk: { align: 'government' }, value: 4 },
      { scope: 'owner', mode: 'both', vsAtk: { align: 'corporate' }, value: 4 }
    ] },
    t: 'Lawyers Any group in your Power Structure gets a +4 defense bonus against any attack made or aided by a Government or Corporate group. You do not have to pay taxes to the IRS.'
  }
};
const L53_FXN = {};
for (const k53 in L53_FX) { L53_FXN[norm(k53)] = L53_FX[k53]; }

/* L54 — power_if_card (Church of Elvis): el Poder del grupo depende de otra
 * carta en juego. `power` base, y `alt` si `cardId` esta en juego (y `ctrl`
 * si la controla el dueño). South American Nazis: atk + grant con piezas ya
 * existentes.
 * INTERPRETACION declarada (Church of Elvis): "Power becomes 4 if Elvis is in
 * play, or 8 if you control him" se modela como alt=4/ctrl=8 sobre el Poder
 * impreso 1; los boosts normales de Poder siguen sumando despues. */
const L54_FX = {
  'Church of Elvis': {
    kind: 'power_if_card',
    cardId: 'elvis',
    alt: 4,
    ctrl: 8,
    t: 'Church of Elvis He isnt dead! I saw him last week at the gas station! Praise Elvis! Power of this group becomes 4 if Elvis is in play, or 8 if you control him.'
  },
  'South American Nazis': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'control', vs: { align: 'weird', attr: 'science' }, value: 6 }] },
    grant: { clauses: [{ scope: 'owner', vs: { align: 'weird', attr: 'science' }, value: 3 }] },
    t: 'South American Nazis Has a +6 for direct control of any Weird Science group, and gives +3 Power to any Weird Science group it controls!'
  }
};
const L54_FXN = {};
for (const k54 in L54_FX) { L54_FXN[norm(k54)] = L54_FX[k54]; }

/* L55 — EFF (defensa doblada de Computer) y Comic Books (Resistance 0).
 * Piezas engine:
 *   eff_shield: si el dueno del DEFENSOR controla EFF y el objetivo es Computer,
 *               los opposes se doblan (regla impresa "total Power spent by all
 *               defending groups is doubled").
 *   comics_zero: si el ATACANTE es Comic Books (o lo ayuda) y el objetivo es
 *               Weird en un ataque a control, su Resistance pasa a 0.
 * INTERPRETACION declarada (EFF): "helps to defend" se modela como dueño del
 * defensor con EFF en juego; no exige que el EFF gaste ficha. */
const L55_FX = {
  'EFF': {
    kind: 'eff_shield',
    t: 'EFF Has +4 for direct control of any Computer group. If the EFF helps to defend a Computer group against attack, the total Power spent by all defending groups is doubled.'
  },
  'Comic Books': {
    kind: 'comics_zero',
    t: 'Comic Books If the Comic Books attack to control a Weird group, or help the attack, the targets printed Resistance becomes 0 against that attack, and it gets no Resistance bonus for the Weirdness of its own master.'
  }
};
const L55_FXN = {};
for (const k55 in L55_FX) { L55_FXN[norm(k55)] = L55_FX[k55]; }

/* L56 — AADA (+4 al destruir Violent, +4 al ayudar) y Fiendish Fluoridators
 * (+5 al destruir Straight/Conservative y roba una Plot al hacerlo).
 * Piezas existentes: atk_bonus, aid_power.
 * Pieza nueva: draw_on_destroy — hook en applyAttackResult: al destruir un
 * grupo que casa `vs`, el dueno del efecto roba una Plot.
 * NOTA (AADA): se descarta la lectura "en vez de la penalizacion" porque no
 * esta en el texto recuperado; se mapea +4 directo + +4 de ayuda. */
const L56_FX = {
  'American Autoduel Association': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'destroy', vs: { align: 'violent' }, value: 4 }] },
    aid: { clauses: [{ vs: { align: 'violent' }, value: 4 }] },
    t: 'American Autoduel Association Gives +4 on any attempt to destroy any Violent group. It can also aid any such attack, with a +4 bonus.'
  },
  'Fiendish Fluoridators': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'destroy', vs: { aligns: ['straight', 'conservative'], match: 'any' }, value: 5 }] },
    drawOnDestroy: { vs: { aligns: ['straight', 'conservative'], match: 'any' } },
    t: 'Fiendish Fluoridators Gives +5 to any attempt to destroy a Straight or Conservative group. When you do destroy one, draw a Plot card!'
  }
};
const L56_FXN = {};
for (const k56 in L56_FX) { L56_FXN[norm(k56)] = L56_FX[k56]; }

/* L57 — puras con piezas existentes (0 piezas nuevas):
 *   Margaret Thatcher  +10 al controlar England.
 *   Girlie Magazines   +5 al control directo de un Straight.
 *   Federal Reserve    +6 contra Bank, +2 contra Nation o Corporate.
 * FUERA declarado: Vampires (solo mapea el +4; la transformacion en Vampiro y
 * la muerte permanente no tienen pieza). */
const L57_FX = {
  'Margaret Thatcher': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { cardId: 'england' }, value: 10 }] },
    t: 'Margaret Thatcher Gives +10 on any attempt to control England.'
  },
  'Girlie Magazines': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'control', vs: { align: 'straight' }, value: 5 }] },
    t: 'Girlie Magazines Has +5 for direct control of any Straight group.'
  },
  'Federal Reserve': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'any', vs: { attr: 'bank' }, value: 6 },
      { scope: 'owner', atkType: 'any', vs: { attr: 'nation' }, value: 2 },
      { scope: 'owner', atkType: 'any', vs: { align: 'corporate' }, value: 2 }
    ] },
    t: 'Federal Reserve Gives a +6 on any attack against any Bank, and a +2 on any attack against any Nation or Corporate group.'
  }
};
const L57_FXN = {};
for (const k57 in L57_FX) { L57_FXN[norm(k57)] = L57_FX[k57]; }

/* L58 — puppet de X (ICS e ICC) con calificadores nuevos en vsMatchQ:
 *   masterCard : el MASTER del objetivo es una de esas cartas.
 *   masterAlign / masterAttr: el MASTER del objetivo tiene esas
 *                            alineaciones / atributos.
 * Mas el flip de la ICC (+4 en vez de -4 contra Fanatic Communist). */
const L58_FX = {
  'International Cocaine Smugglers': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'control', vs: { cardId: 'punkrockers' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'cyclegangs' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'urbangangs' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'hollywood' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { cardId: 'manuelnoriega' }, value: 4 },
      { scope: 'owner', atkType: 'control', vs: { masterCard: ['punkrockers', 'cyclegangs', 'urbangangs', 'hollywood', 'manuelnoriega'] }, value: 4 }
    ], pick: 'best' },
    t: 'International Cocaine Smugglers Gives +4 on any attempt to control the following groups, or any of their puppets: Punk Rockers, Cycle Gangs, Urban Gangs, Hollywood, Manuel Noriega.'
  },
  'International Communist Conspiracy': {
    kind: 'combo_bonus',
    atk: { clauses: [
      { scope: 'owner', atkType: 'control', vs: { attr: 'communist' }, value: 3 },
      { scope: 'owner', atkType: 'control', vs: { masterAttr: ['communist'] }, value: 3 }
    ] },
    t: 'International Communist Conspiracy +3 on any attempt to control any Communist group, or any puppet of a Communist group. The International Communist Conspiracy also has a +4, rather than a -4, for direct control of any Fanatic Communist group.'
  }
};
const L58_FXN = {};
for (const k58 in L58_FX) { L58_FXN[norm(k58)] = L58_FX[k58]; }

/* L59 — pieza nueva contraAtk: bonus para los ATACANTES que casen `vs`
 * contra la carta que la lleva (Tobacco: Green +4 a destruirla; Trekkies:
 * Media +4 a controlarla). Mas Democrats (puro). */
const L59_FX = {
  'Democrats': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'control', vs: { align: 'government', notAttr: 'nation' }, value: 4 }] },
    t: 'Democrats The Democrats have an extra +4 for direct control of any Government group that is not a Nation.'
  },
  'Tobacco Companies': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'control', vs: { align: 'government' }, value: 8 }] },
    counterAtk: { clauses: [{ atkType: 'destroy', vs: { attr: 'green' }, value: 4 }] },
    t: 'Tobacco Companies The Tobacco Companies have a +8, not the normal -4, for direct control of any Government group! Any Green group gets a +4 to destroy the Tobacco Companies.'
  },
  'Trekkies': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'self', atkType: 'control', vs: { attr: 'media' }, value: 4 }] },
    counterAtk: { clauses: [{ atkType: 'control', vs: { attr: 'media' }, value: 4 }] },
    t: 'Trekkies Any Media group gets a +4 on any attack to control the Trekkies, the Trekkies also get a +4 on any direct attack to control any Media group'
  }
};
const L59_FXN = {};
for (const k59 in L59_FX) { L59_FXN[norm(k59)] = L59_FX[k59]; }

/* L60 — dos piezas nuevas de accion de grupo (useGroupAction):
 *   hide_exposed — esconde hasta N Plots expuestas propias (free move).
 *   give_token   — da su ficha a otro grupo propio que cumpla `attr`.
 * Mas Fast Food Chains (+6 a destruir un Green) y NASA (+4 a controlar Space). */
const L60_FX = {
  'Fast Food Chains': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'destroy', vs: { attr: 'green' }, value: 6 }] },
    ga: { act: 'hide_exposed', count: 2 },
    t: 'Fast Food Chains Gives +6 on any attempt to destroy a Green group. The owner of this card can automatically hide two exposed Plots on his turn; no action is required.'
  },
  'NASA': {
    kind: 'combo_bonus',
    atk: { clauses: [{ scope: 'owner', atkType: 'control', vs: { attr: 'space' }, value: 4 }] },
    ga: { act: 'give_token', attr: 'government' },
    t: 'NASA Gives +4 to any attempt to control any Space group. NASA can give its Action token to any other Government group you control, as long as that group currently has no token. It may do this at any time except during an attack.'
  }
};
const L60_FXN = {};
for (const k60 in L60_FX) { L60_FXN[norm(k60)] = L60_FX[k60]; }

/* L61 — OPEC (opec_roll) e Italy (free_defend). */
const L61_FX = {
  'OPEC': {
    kind: 'opec_roll',
    t: 'OPEC As oil prices vary, OPECs power also varies. At the beginning of your turn, roll 2 dice, subtracting 2 from the total, to set its power for that turn. If you also control either Texas or the Multinational Oil Companies, OPEC gets +1 power for each.'
  },
  'Italy': {
    kind: 'combo_bonus',
    freeDefend: { vs: { align: 'weird' }, scope: 'owner' },
    t: 'Italy Italys Power can be used to defend any Weird group you control, as a free move . . . no Action token required.'
  }
};
const L61_FXN = {};
for (const k61 in L61_FX) { L61_FXN[norm(k61)] = L61_FX[k61]; }

/* L62 — Gun Lobby: resistencia absoluta contra ciertos atacantes y robo de Plot
 * cuando atacan a un Conservativo/Violento propio (aunque el ataque falle). */
const L62_FX = {
  'Gun Lobby': {
    kind: 'combo_bonus',
    resOverride: { vsAtk: { aligns: ['liberal', 'weird', 'communist'], match: 'any' }, value: 10 },
    drawWhenAttacked: { vs: { aligns: ['conservative', 'violent'], match: 'any' } },
    t: 'Gun Lobby Resistance is 3 normally. Against any Liberal, Weird or Communist group, resistance is 10! Any time a Conservative or Violent group in your Power Structure is attacked whether succeeds or fails you may draw a Plot Card as soon as the attack is over, if you still control the Gun Lobby.'
  }
};
const L62_FXN = {};
for (const k62 in L62_FX) { L62_FXN[norm(k62)] = L62_FX[k62]; }

/* L63 — Gay Activists: invertir una alineacion de cualquier grupo hasta fin de
 * turno. Reusa la capa TEMPORAL de nodeAligns (alignsTmpAdded/alignsTmpRemoved
 * con sello de turno), asi que caduca sola. */
const L63_FX = {
  'Gay Activists': {
    kind: 'combo_bonus',
    ga: { act: 'reverse_align' },
    t: 'Gay Activists This group can, as its action, reverse any one alignment of any group in play. It may do this at any time except during an attack. The effect lasts only until the end of the current turn.'
  }
};
const L63_FXN = {};
for (const k63 in L63_FX) { L63_FXN[norm(k63)] = L63_FX[k63]; }

/* L64 — piezas nuevas:
 *   structure_guard — mientras el dueno controle la carta, los ataques que
 *     casen `vsAtk` (atacante o ayudantes) contra OTROS grupos de su estructura
 *     se rechazan; `controlOnlyDestroy` limita ademas el ataque contra la propia
 *     carta a destruir (Reformed Church of Satan).
 *   hidden_plot — accion de grupo: liga una Plot de la mano al grupo, fuera del
 *     alcance de exposicion (Fidel Castro).
 * LIMITACION (Fidel Castro): "si la Plot se usa puedes ligar otra" exige
 * marcado de consumo; se documenta como pendiente. */
const L64_FX = {
  'Reformed Church of Satan': {
    kind: 'combo_bonus',
    structureGuard: { vsAtk: { align: 'straight' }, controlOnlyDestroy: true },
    def: { clauses: [{ scope: 'self', mode: 'both', vsAtk: { align: 'straight' }, value: 8 }] },
    t: 'Reformed Church of Satan While you control it, no Straight group can attack, or help attack, any part of your power structure except this group! They can attack only to destroy, not to control.'
  },
  'Fidel Castro': {
    kind: 'combo_bonus',
    ga: { act: 'link_hidden_plot' },
    t: 'Fidel Castro Link this card to one hidden Plot (put is upside-down on the table). Nothing can expose that Plot while Fidel remains in play.'
  }
};
const L64_FXN = {};
for (const k64 in L64_FX) { L64_FXN[norm(k64)] = L64_FX[k64]; }

/* L65 — Punk Rockers: si usa su Poder en un ataque (en cualquier bando), ningun
 * grupo Weird o Liberal puede AYUDAR al objetivo (lado defensor). */
const L65_FX = {
  'Punk Rockers': {
    kind: 'punk_ban_aids',
    t: 'Punk Rockers If this group uses its Power in an attack (on either side), no Weird or Liberal groups may aid the target in any way. (The attacker or defender may still be Weird or Liberal; this is not affected.)'
  }
};
const L65_FXN = {};
for (const k65 in L65_FX) { L65_FXN[norm(k65)] = L65_FX[k65]; }

/* L66 — Imelda Marcos: "Whenever Imelda uses her Power against a Government
 * group or Bank, you may choose to roll 1 die. If the result is 1 through 5, her
 * Power for the attack is 5. On a 6, she is destroyed, and counts as a destroyed
 * group for the target of the attack."
 * Pieza imeldaRoll: fija el Poder del ataque en 5 (1-5) o marca la muerte de la
 * atacante (6). LIMITACION declarada: la eleccion del jugador no existe en el
 *motor headless, asi que el roll se ejerce siempre que el objetivo casa `vsList`
 * y el Poder actual sea menor que 5. */
const L66_FX = {
  'Imelda Marcos': {
    kind: 'combo_bonus',
    imeldaRoll: { vsList: [{ align: 'government' }, { attr: 'bank' }], power: 5 },
    t: 'Imelda Marcos Whenever Imelda uses her Power against a Government group or Bank, you may choose to roll 1 die. If the result is 1 through 5, her Power for the attack is 5. On a 6, she is destroyed, and counts as a destroyed group for the target of the attack.'
  }
};
const L66_FXN = {};
for (const k66 in L66_FX) { L66_FXN[norm(k66)] = L66_FX[k66]; }

/* L67 - International Weather Organization: +6 a defender sus Places contra
 * cualquier Disaster y +4 de Poder a cualquier Disaster contra un rival
 * (excepto en Space). La mitad de Disaster usa atkType disaster. */
const L67_FX = {
  'International Weather Organization': {
    kind: 'combo_bonus',
    disasterResist: { onlyPlaces: true, value: 6 },
    atk: { clauses: [{ scope: 'owner', atkType: 'disaster', vs: { notAttr: 'space' }, value: 4 }] },
    t: 'International Weather Organization All Places you control get a +6 to defend against any Disaster but any Disaster you visit upon a rival, except in Space, has +4 Power.'
  }
};
const L67_FXN = {};
for (const k67 in L67_FX) { L67_FXN[norm(k67)] = L67_FX[k67]; }

/* L68 - Survivalists: +3 a resistir cualquier Disaster (disasterResist de L67)
 * y Relief automatico del master y sus titeres (reliefAuto). */
const L68_FX = {
  'Survivalists': {
    kind: 'combo_bonus',
    disasterResist: { value: 3 },
    reliefAuto: {},
    t: 'Survivalists This group gives your whole power structure a +3 to resist any Disaster. The master of the Survivalists, and any puppets it has, automatically get Relief the turn after any Devastation. This is a free action.'
  }
};
const L68_FXN = {};
for (const k68 in L68_FX) { L68_FXN[norm(k68)] = L68_FX[k68]; }

/* L69 - FAMILIA RELIEF (Red Cross, Center for Disease Control, Boy Sprouts).
   Cierra la familia A del roadmap: las 3 cartas que quedaban tras L67 (IWO) y
   L68 (Survivalists).
   REGLA OFICIAL que las sostiene, inwo_rules_extracted.txt:690-694 (WDH v1.2,
   "Devastation and Relief"): "Relief restores a Devastated Place to normal...
   To give Relief, spend actions with a total Power three times the printed
   Power of the Devastated Place. These actions can be spent at any time by one
   or more players, as long as they are all spent at the same time."
   Piezas (ninguna existia):
     reliefController  - el controlador DIRECTO de la carta recibe Relief al
                         acabar el turno en que queda Devastado (Red Cross).
                         DISTINTA de reliefAuto (L68): alli el destinatario es
                         el master + sus titeres; aqui es UN nodo concreto.
     ga.act 'bring_relief' + ga.free - "As its action ... bring Relief to one
                         Devastated Place". `free:true` = la accion de la carta
                         cubre el coste entero, no se aplica el 3x. Boy Sprouts
                         NO lleva esa frase: gasta su accion dentro de la regla
                         general y por eso no declara `free`.
     reliefPower       - Poder distinto "a efectos de Relief" (Boy Sprouts = 12).
     reliefDraw        - roba una Plot al AYUDAR a traer Relief (Boy Sprouts).
     destroyPenalty    - penalizacion a cualquier intento de destruirla
                         (Red Cross = -15). Se lee del NODO en
                         destroyDefenseBonus(), como el destroyBonus de L13.
     bioRisk           - guerra biologica del CDC: si el ataque a destruir un
                         Place FALLA, la destruye el dueno del Place.
   El "+15 (!!)" del CDC NO lleva pieza nueva: viaja como clausula `atk` normal
   (scope self, atkType destroy, vs subtype place), que groupAttackBonus ya
   ejecuta. Lo unico que hizo falta es el calificador `vs.subtype` en
   vsMatchQ, que no existia. */
const L69_FX = {
  'Red Cross': {
    kind: 'combo_bonus',
    disasterResist: { value: 6 },
    destroyPenalty: { value: -15 },
    reliefController: {},
    ga: { act: 'bring_relief', free: true },
    t: 'Red Cross The Red Cross gives your whole Power Structure a +6 to resist any Disaster. The group that directly controls the Red Cross automatically gets Relief at the end of the turn it is Devastated. As its action, the Red Cross can also bring Relief to one Devastated Place. The Red Cross has such a good reputation that any attempt to destroy it suffers a -15 penalty.'
  },
  'Center for Disease Control': {
    kind: 'combo_bonus',
    ga: { act: 'bring_relief', free: true },
    atk: { clauses: [{ scope: 'self', atkType: 'destroy', vs: { subtype: 'place' }, value: 15 }] },
    bioRisk: {},
    t: 'Center for Disease Control As its action, the CDC can supply Relief to one Devastated location each turn. If the CDC makes a direct attack to destroy a Place, it can use biological warfare and get a +15 (!!) to its attack. If the attack fails, the CDC is automatically destroyed by the owner of the Place that it attacked.'
  },
  'Boy Sprouts': {
    kind: 'combo_bonus',
    reliefPower: { value: 12 },
    reliefDraw: {},
    ga: { act: 'bring_relief' },
    t: 'Boy Sprouts Whenever the Boy Sprouts help to bring Relief to any Devastated location, you may draw a Plot card. For purposes of bringing Relief, they have a Power of 12.'
  }
};
const L69_FXN = {};
for (const k69 in L69_FX) { L69_FXN[norm(k69)] = L69_FX[k69]; }

const L71_FX = {
  'Dan Quayle': {
    kind: 'group_action',
    act: 'cancel_media_action',
    t: 'Dan Quayle Personality P-O-T-A-TAww, come on, guys, lets go golfing. Nobody could be this dumbcould they? Danny has the power to distract any Media group by making an incredibly stupid public remark. By using his action, he can cancel any action taken by any Media group.'
  },
  'Elvis': {
    kind: 'group_action',
    act: 'cancel_media_action',
    t: 'Elvis Personality It was him! It was him! Elvis has the power to discard any Media group by making a brief public appearance. By using his action, Elvis can cancel any action taken by any Media group! Elvis also has +6 for direct control of the Church of Elvis. Elvis has left the building.'
  },
  'Dentists': {
    kind: 'group_action',
    act: 'cancel_personality_action',
    t: 'Dentists Youre not doing anything this week, Senator. Those wisdom teeth have to come out right now. By using their own action, the Dentists can cancel the Action(s) of any Personality.'
  }
};
const L71_FXN = {};
for (const k71 in L71_FX) { L71_FXN[norm(k71)] = L71_FX[k71]; }

const L71B_FX = {
  'Supreme Court': {
    kind: 'group_action',
    act: 'cancel_government_action',
    t: 'By using its action, the Supreme Court can cancel one action of any other Government group.'
  },
  'Moonbase': {
    kind: 'combo_bonus',
    disasterImmune: { except: ['earthquake', 'meteorstrike'] },
    atk: { clauses: [{ scope: 'owner', atkType: 'any', vs: { attr: 'space' }, value: 4 }] },
    t: 'Moonbase Place Moonbase is not affected by any Disaster cards except Earthquake and Meteor. Moonbase gives a +4 on any attempt to control or destroy any Space group. If a Personality is linked to Moonbase, any Assassination attempt against that Personality is at -6. However, if Moonbase is destroyed, all Personalities there are killed. Power: 3 Resistance: 6 Space, Science, Computer'
  },
  'Paranoids': {
    kind: 'combo_bonus',
    def: { clauses: [{ scope: 'owner', mode: 'both', value: 2 }] },
    noTokens: true,
    noDestroyUnlessPower: true,
    t: 'Paranoids The Paranoids give your whole Power Structure a +2 to defend against any attack or Assassination (but not against Disasters). Theyre the only ones, except for the Secret Masters themselves, who really understand what is going on However, this group gets no Action tokens and can do nothing, unless something gives it Power! And it cannot be destroyed unless it has Power. Power: 0 Resistance: 6'
  },
  'Stonehenge': {
    kind: 'combo_bonus',
    immune: { vsAtk: { attr: 'magic' } },
    t: 'Stonehenge Place If Stonehenge is in your Power Structure, you are immune to all attacks from Magic groups, Plots or Resources. Power: 3 / 3 Resistance: 4 Magic'
  },
  'MI-5': {
    kind: 'group_action',
    act: 'hide_exposed',
    count: 99,
    t: 'MI-5 The British intelligence agencies have been hiding things in plain sight since the First World War at least. As this groups action, you may negate one attempt to expose all of your Plot cards. Or you may turn all your exposed Plot cards face-down again.'
  }
};
const L71B_FXN = {};
for (const k71b in L71B_FX) { L71B_FXN[norm(k71b)] = L71B_FX[k71b]; }

























const ACTION_COST_KINDS = ['disaster','res_nullify','attack_boost','force_discard_exposed','turn_start_block','disaster_defence','cropcircles'];


function plotSub(name) {
  const n = norm(name);
  if (n.startsWith('newworldorder') || /(^| )nwo( |$)/.test(n)) return 'nwo';
  return null;
}
function ocrFor(name, id) {
  return OCR[norm(name)] || OCR[norm(id)] || null;
}
function mergeFor(name, id) {
  return mergeCards[norm(name)] || mergeCards[norm(id)] || null;
}
function mergeValue(row, field) {
  const entry = row && row[field];
  if (!entry || typeof entry !== 'object') return undefined;
  if (field === 'alignments') return Array.isArray(entry.values) ? entry.values : undefined;
  return Number.isInteger(entry.value) ? entry.value : undefined;
}
function statProvenance(row, field, currentValue) {
  if (!row) return null;
  const conflict = row.conflicts && row.conflicts[field];
  if (conflict) {
    return {
      status: 'secondary-conflict-not-overwritten',
      confidence: 'medium',
      source: row.source || null,
      raw: conflict.raw || null,
      value: currentValue === undefined ? null : currentValue,
      conflict: {
        runtime: conflict.runtime === undefined ? null : conflict.runtime,
        secondary: conflict.secondary === undefined ? null : conflict.secondary,
        reason: conflict.reason || 'secondary-conflict-not-overwritten'
      }
    };
  }
  const entry = row[field];
  if (!entry || typeof entry !== 'object') return null;
  const result = {
    status: entry.status || 'secondary',
    confidence: entry.confidence || 'medium',
    source: row.source || null,
    raw: entry.raw === undefined ? null : entry.raw,
    value: currentValue === undefined ? null : currentValue
  };
  if (Array.isArray(entry.values)) result.values = entry.values.slice();
  return result;
}
function applySecondaryStats(rec) {
  const row = mergeFor(rec.name, rec.id);
  if (!row) return;
  const filled = [];
  if (rec.power == null) {
    const value = mergeValue(row, 'power');
    if (value !== undefined) { rec.power = value; filled.push('power'); }
  }
  if (rec.resistance == null) {
    const value = mergeValue(row, 'resistance');
    if (value !== undefined) { rec.resistance = value; filled.push('resistance'); }
  }
  if (!rec.alignments || rec.alignments.length === 0) {
    const value = mergeValue(row, 'alignments');
    if (value !== undefined) { rec.alignments = value; filled.push('alignments'); }
  }
  rec.source.secondary = { status: row.sourceStatus || 'secondary', action: row.action || null, source: row.source || null };
  if (row.referenceText) rec.referenceText = row.referenceText;
  const provenance = {};
  for (const field of ['power', 'resistance', 'alignments']) {
    const entry = statProvenance(row, field, rec[field]);
    if (entry) provenance[field] = entry;
  }
  if (Object.keys(provenance).length) {
    rec.statProvenance = provenance;
    const conflictFields = Object.entries(provenance)
      .filter(([, entry]) => entry.status === 'secondary-conflict-not-overwritten')
      .map(([field]) => field);
    const confirmedFields = Object.entries(provenance)
      .filter(([, entry]) => entry.status === 'runtime-confirmed-secondary')
      .map(([field]) => field);
    rec.statEvidence = {
      fields: Object.keys(provenance),
      filled,
      confirmed: confirmedFields,
      conflicts: conflictFields,
      source: row.source || null,
      action: row.action || null
    };
    rec.statConfidence = 'medium';
    if (filled.length) {
      rec.estimated = true;
      rec.statSource = 'secondary';
    } else if (conflictFields.length) {
      rec.statSource = 'secondary-conflict';
    } else if (confirmedFields.length) {
      rec.statSource = 'runtime-confirmed-secondary';
    }
  }
  if (row.conflicts) rec.statConflicts = row.conflicts;
}
/* Split the merged tag list into the two distinct card-face fields:
 *   rec.alignments -> the official TEN (bottom-left)
 *   rec.attributes -> the italic attributes (bottom-right)
 *   rec.junkTags    -> OCR garbage, kept for evidence but not a tag
 * Anything reading "all Computer groups" or "all Coastal places" must
 * consult rec.attributes, never rec.alignments. Before this split the
 * two were merged, so such a mechanic would also hit Government groups.
 * See the ALIGNMENTS10/ATTRIBUTES comment above for the rulebook quote. */
function splitAlignments(rec) {
  const src = Array.isArray(rec.alignments) ? rec.alignments : [];
  const al = [], at = [], junk = [];
  for (const raw of src) {
    const t = String(raw).toLowerCase();
    if (ALIGNMENTS10.has(t)) { if (al.indexOf(t) < 0) al.push(t); }
    else if (ATTRIBUTES.has(t)) { if (at.indexOf(t) < 0) at.push(t); }
    else if (JUNK_TAGS.has(t)) junk.push(t);
    else at.push(t);           // unknown tag: treat as attribute, not alignment
  }
  rec.alignments = al;
  rec.attributes = at;
  if (junk.length) rec.junkTags = junk;
}

/* P2-DATA-01: union de los atributos de la transcripcion secundaria.
 * El OCR local no trae la palabra del atributo en 52 cartas (p.ej. Japan
 * menciona "Coastal" en la carta impresa pero el OCR no lo capta), y ampliar
 * la lista blanca no alcanza: el dato no esta en el texto de entrada. Se
 * fusiona por UNION (nunca reemplazo) porque la fuente secundaria tiene menos
 * entradas que el dataset (137 grupos) y además duplica valores ("media"
 * aparece como ["media","media"]). Solo se aceptan los 9 terminos oficiales;
 * cualquier otra cosa se descarta para no inventar vocabulario. */
function applySecondaryAttributes(rec) {
  const row = scribdCards[norm(rec.name)];
  if (!row) return;
  /* P2-DATA-02: hay que unir LAS DOS representationes de la fuente secundaria.
   * row.attributes es la lista ya parseada, pero su lista blanca era mas
   * estrecha que la de la fuente: Brasil trae attributes=["coastal","huge"]
   * mientras que su attributeText es "Huge, Coastal, Nation". Al usar
   * attributes como unica fuente, `nation` se perdia para siempre. row
   * .attributeText es el texto crudo de la misma impresion y si contiene el
   * termino, asi que se une (nunca se reemplaza). El vocabulario completo que
   * aparece en attributeText es: science computer green media huge coastal
   * nation church communist secret bank space magic. */
  const src = [];
  if (Array.isArray(row.attributes)) src.push.apply(src, row.attributes);
  const rawText = String(row.attributeText || '');
  if (rawText) src.push.apply(src, rawText.split(/[,;/|]/));
  const added = [];
  for (const raw of src) {
    const t = String(raw).trim().toLowerCase();
    if (!t || !ATTRIBUTES.has(t)) continue;
    if (rec.attributes.indexOf(t) < 0) { rec.attributes.push(t); added.push(t); }
  }
  if (added.length) rec.attributesSource = 'secondary';
  // El texto secundario tambien conserva la etiqueta cruda como evidencia.
  if (row.attributeText && !rec.attributeText) rec.attributeText = row.attributeText;
}

/* P1-DATA-04 -- el OCR del runtime trunca muchas cartas a media frase.
 *
 * MEDICION (179 Plots/Resources pendientes, sandbox vm sobre cards.js):
 * de las 139 que aparecen en scribd_card_text.json, 131 tienen un texto
 * fuente MAS LARGO que el OCR del runtime, 8 son mas cortas y 40 no
 * aparecen. Ejemplos: 420 Xanadu 359 -> 727, 324 Necronomicon 219 -> 395,
 * 277 Head in a Jar 400 -> 466, 321 Murphy's Law 212 -> 279.
 *
 * scribd_card_text.json es un SEGUNDO pase de OCR sobre la MISMA impresion
 * (web archive del documento "Cards Illuminati INWO"). Donde es mas largo,
 * es muy probablemente donde el primer pase se corto a media frase.
 *
 * Regla dura: NUNCA se sobrescribe rec.text. La UI lo muestra y el motor
 * no lo lee, asi que tocarlo solo podria introducir regresiones sin
 * ganancia. Este lote solo ANADE un campo nuevo (textFull) para que las
 * decisiones de clasificacion se tomen leyendo el texto completo, y se
 * guardan ambos longitudes como evidencia para que la comparacion sea
 * auditable. El criterio es ">", no ">=": si son igual de largos no hay
 * nada que ganar y se evita duplicar texto en el dataset.
 */
function applySecondaryText(rec) {
  const row = scribdCards[norm(rec.name)];
  if (!row) return;
  const sec = String(row.sourceText || row.description || '').trim();
  const ocr = String(rec.text || rec.ocrText || '').trim();
/* P1-030 (segunda parte): la regla "la fuente secundaria debe ser MAS LARGA"
   era un proxy de "es mejor", y el proxy falla justo donde mas duele: en una
   baraja truncada a mitad de frase el OCR puede ser mas largo por llevar
   lineas decorativas corrompidas ("U=ed hte Flea Of") mientras la
   transcripcion del libro de reglas es mas corta y esta COMPLETA. Perder el
   numero de un efecto por un criterio de longitud es peor que aceptar un texto
   mas corto.

   Se aceptan, por tanto, tres casos, todos verificables y no gustativos:
     1. la fuente es mas larga que el OCR (comportamiento original);
     2. empate de longitud: el contenido es el mismo y la fuente es una
        transcripcion real, asi que se prefiere;
     3. el OCR esta TRUNCADO de forma demostrable (no termina en puntuacion
        final) y la fuente si termina: un texto corto que acaba en punto es
        mejor que uno largo cortado a la mitad, porque el numero del efecto
        esta al final de la frase.
   No se degrada nada: solo afecta a las cartas que aun NO tienen textFull. */
  if (!sec || !ocr) return;
  const complete = /[.!?)]["']?$/.test(sec);
  const ocrCut = !/[.!?)]["']?$/.test(ocr);
  const better = sec.length > ocr.length || sec.length === ocr.length || (ocrCut && complete);
  if (!better) return;
  rec.textFull = sec;
  rec.textSource = 'secondary';
  rec.textChars = { ocr: ocr.length, secondary: sec.length };}
function mechanicsStatus(card) {
  const kind = card.effect && card.effect.kind ? card.effect.kind : 'sin-effect';
  /* Transcribed off the card face: the printed rules are captured
   * verbatim, but engine.js does not consume these parameters yet.
   * Deliberately a distinct status so "data complete" is never
   * mistaken for "implemented in the engine". */
  if (card.verifiedMechanic) return 'implemented-pending-engine';
  if (kind === 'plot_generic' || kind === 'resource_generic' || kind === 'unverified') return 'unverified';
  if (kind === 'ability_unverified') return 'source-text-unmapped';
  if (kind === 'illu_special') return card.implemented ? 'implemented-special' : 'pending-engine';
  if (kind === 'assassination' || kind === 'disaster') return card.text ? 'source-text-unmapped' : 'pending-engine';
  if (card.implemented) return 'implemented';
  return card.text ? 'source-text-unmapped' : 'unverified';
}
const cards = [], seenIll = {};
for (const m of manifest) {
  const mkey = norm(m.name);
  const key = mkey.replace(/12$/, '').replace(/[12]$/, ''); // strip version suffix for lookups
  let rec = { id: mkey, name: NAME_FIX[mkey] || m.name, img: m.file };
  const off = offType[key] || TYPE_OVERRIDE[key];
  const ocrText = ocrFor(m.name, mkey);
  if (ocrText) {
    rec.ocrText = String(ocrText).trim();
    rec.text = rec.ocrText;
  } else {
    rec.ocrText = null;
  }
  rec.source = { image: m.file || null, officialType: off || null, ocr: !!ocrText };
  let estimated = true;
  if (off) {
    switch (off) {
      case 'Grp.': rec.type='group'; rec.subtype='organization'; break;
      case 'Plc.': rec.type='group'; rec.subtype='place'; break;
      case 'Per.': rec.type='group'; rec.subtype='personality'; break;
      case 'Res.': rec.type='resource'; rec.subtype=null; break;
      case 'Ass.': rec.type='plot'; rec.subtype='assassination'; break;
      case 'Dis.': rec.type='plot'; rec.subtype='disaster'; break;
      case 'Ill.': rec.type='illuminati'; rec.subtype=null; break;
      default:
        rec.type='plot'; rec.subtype=plotSub(m.name);
        if (GOALS.has(key)) rec.subtype='goal';
    }
  } else if (m.folder === 'Illuminati') {
    rec.type='illuminati'; rec.subtype=null;
  } else {
    rec.type = m.folder==='Groups' ? 'group':'plot';
    if (rec.type==='group') rec.subtype='organization';
    else rec.subtype = GOALS.has(key) ? 'goal' : plotSub(m.name);
  }
  // stats
  const v = VERIFIED[key], il = ILLN[key];
  if (rec.type === 'illuminati') {
    const src = il || { p:8, r:null, e:{kind:'illu_special',code:'generic'}, g:{type:'basic'}, t:'' };
    rec.power = src.p; rec.resistance = null; rec.alignments = [];
    rec.effect = src.e; rec.goal = src.g; rec.text = src.t || rec.text || null;
    rec.implemented = !!il; rec.estimated = !il || seenIll[key] ? true : false;
    seenIll[key] = (seenIll[key]||0)+1;
  } else if (v) {
    rec.power=v[0]; rec.resistance=v[1]; rec.alignments=v[2];
    rec.effect = rec.type==='resource'
      ? {kind:'unverified', reason:'resource-text-pending-mapping'}
      : (rec.text ? {kind:'ability_unverified', reason:'ability-pending-mapping'} : null);
    rec.implemented = rec.type === 'group' || (rec.type !== 'resource' && !rec.text);
    rec.estimated = false;
  } else {
    rec.power=null; rec.resistance=null; rec.alignments=[];
    rec.effect =
      rec.subtype==='assassination'?{kind:'assassination'}:
      rec.subtype==='disaster'?{kind:'disaster'}:
      rec.subtype==='goal'?{kind:'goal'}:
      rec.subtype==='nwo'?{kind:'nwo',color:'yellow'}:
      rec.type==='resource'?{kind:'unverified', reason:'resource-text-pending-mapping'}:
      {kind:'unverified', reason:'plot-text-pending-mapping'};
    rec.implemented=false; rec.estimated=true;
  }
  /* Transcribed Plot mechanics override the generic placeholders above.
   * Source of truth: research/audit_reports/plot_transcription.md, read
   * verbatim off the card faces. These 18 cards are the only ones whose
   * printed rules have been confirmed word-for-word, so they are the only
   * ones that may claim implemented:true. P2-DATA-02 adds the 15 "+10 Plots"
   * in BOOST10_FX, transcribed the same way off the same card faces. */
    const pfx = PLOT_FXN[key] || BOOST10_FXN[key] || POWERINC_FXN[key] || RESINC_FXN[key] || MESSIAH_FXN[key] || ANGST_FXN[key] || DICTATORSHIP_FXN[key] || BODYGUARD_FXN[key] || TALISMAN_FXN[key] || ROLL_FXN[key] || EVENT_FXN[key] || TOKEN_FXN[key] || FORCE_FXN[key] || BULK_FXN[key] || L3B_FXN[key] || L4_FXN[key] || L5_FXN[key] || L5B_FXN[key] || L5C_FXN[key] || L6_FXN[key] || L7_FXN[key] || L8A_FXN[key] || L8B_FXN[key] || L8C_FXN[key] || L9_FXN[key] || L10_FXN[key] || L11_FXN[key] || L12_FXN[key] || L13_FXN[key] || L14_FXN[key] || L15_FXN[key] || L18_FXN[key] || L22_FXN[key] || L23_FXN[key] || L24_FXN[key] || L25_FXN[key] || L26_FXN[key] || L16_FXN[key] || L19_FXN[key] || L20_FXN[key] || L29_FXN[key] || L30_FXN[key] || L31_FXN[key] || L32_FXN[key] || L33_FXN[key] || L34_FXN[key] || L35_FXN[key] || L36_FXN[key] || L37_FXN[key] || L38_FXN[key] || L39_FXN[key] || L40_FXN[key] || L41_FXN[key] || L42_FXN[key] || L43_FXN[key] || L44_FXN[key] || L45_FXN[key] || L46_FXN[key] || L47_FXN[key] || L48_FXN[key] || L49_FXN[key] || L50_FXN[key] || L51_FXN[key] || L52_FXN[key] || L53_FXN[key] || L54_FXN[key] || L55_FXN[key] || L56_FXN[key] || L57_FXN[key] || L58_FXN[key] || L59_FXN[key] || L60_FXN[key] || L61_FXN[key] || L62_FXN[key] || L63_FXN[key] || L64_FXN[key] || L65_FXN[key] || L66_FXN[key] || L67_FXN[key] || L68_FXN[key] || L69_FXN[key] || L71_FXN[key] || L71B_FXN[key] || L70_FXN[key];
  if (pfx) {
    /* P1-055 — red de generación: imposible que una carta con coste por atributo
     * llegue al catálogo sin gate que lo cobre. El motor además acepta el alias
     * (actionCostAttr), así que el modo de fallo pasa de "coste gratis en silencio"
     * a "el generador se niega a emitir el catálogo". */
    if (pfx.requiresActionFromAttr)
      throw new Error('gen_cards: "'+key+'" usa el alias retirado `requiresActionFromAttr`; declara `requireActionFromAttr`');
    if (pfx.requireActionFromAttr && ACTION_COST_KINDS.indexOf(pfx.kind) < 0)
      throw new Error('gen_cards: "'+key+'" (kind '+pfx.kind+') declara requireActionFromAttr pero ningun gate de ese kind lo cobra; añade el kind a ACTION_COST_KINDS y su gate en engine.js');
    rec.effect = pfx;
    /* P1-162: el kind SOLO es el subtype cuando la carta no tiene uno propio.
     * Pisar el subtype de datos rompia Places reales: Brazil/England/Hawaii/
     * Russia son subtype 'place' (L20 juega Disasters contra ellos y el case
     * disaster valida subtype==='place'). Plots sin subtype siguen llevando el
     * kind, igual que toda la vida. */
    if (!rec.subtype) rec.subtype = pfx.kind;
    rec.verifiedMechanic = true;
    if (pfx.t) rec.text = pfx.t;
  }
  /* L16 (2026-10): identidad de NWO card, sin tocar subtype ni effect.kind. Se
   * escribe DESPUES del bloque `if (pfx)` a proposito: ese bloque sobrescribe
   * `rec.subtype = pfx.kind`, y el impreso de 207/379 es "New World Order card", no
   * "Plot que se juega de una forma especial": lo que se necesita es poder
   * PREGUNTAR por la carta en juego, no cambiar como se juega. Military-Industrial
   * Complex aparece aqui con color pero conserva subtype='goal', porque su
   * texto impreso es una Goal card (P1-010) y goalCardObjective la trata como tal. */
  if (NWO_COLORS[key]) rec.nwoColor = NWO_COLORS[key];
  applySecondaryStats(rec);
  splitAlignments(rec);
  applySecondaryAttributes(rec);
  applySecondaryText(rec);
  rec.mechanicsStatus = mechanicsStatus(rec);
  // dedupe ids for duplicate image copies
  const dup = cards.find(c=>c.id===rec.id);
  if (dup) { rec.id = mkey+'-b'; }
  cards.push(rec);
}
// Guard: una regresion de datos que ya se pago una vez no se vuelve a pagar en silencio.
(function assertDataInvariants(){
  const by = {};
  for (const c of cards) by[c.id] = c;
  if (cards.length !== 421) throw new Error('gen_cards: se esperaban 421 cartas, hay ' + cards.length);
  if (!by.xanadu || by.xanadu.type !== 'resource') throw new Error('gen_cards: Xanadu debe ser resource (lista oficial + escaneo)');
  if (!by.imposter || by.imposter.name !== 'Impostor') throw new Error('gen_cards: la carta imposter debe llamarse Impostor');
  if (!by.ecoguerillas || by.ecoguerillas.name !== 'Eco-Guerrillas') throw new Error('gen_cards: la carta ecoguerillas debe llamarse Eco-Guerrillas');
  const seen = {};
  for (const c of cards) { if (seen[c.id]) throw new Error('gen_cards: id duplicado ' + c.id); seen[c.id] = 1; }
})();
const byName = {}; for (const c of cards) byName[c.id] = c;
const out = '// AUTO-GENERATED by gen_cards.js (Sisyphus). 421 physical PNGs -> logical cards.\n'+
  '// Stats verified where possible; estimated:true otherwise. Do not hand-edit.\n'+
  'window.INWO_CARDS={cards:'+JSON.stringify(cards)+' ,byIndex:function(i){return this.cards[i];}};\n'+
  '(function(){var b={};window.INWO_CARDS.cards.forEach(function(c,i){b[c.id]=c;c.idx=i;});window.INWO_CARDS.byId=b;})();\n';
fs.writeFileSync(path.join(ROOT,'game/js/cards.js'), out);
const tally={}; cards.forEach(c=>tally[c.type]=(tally[c.type]||0)+1);
console.log('written', cards.length, JSON.stringify(tally), 'verified-groups', Object.keys(VERIFIED).length);



