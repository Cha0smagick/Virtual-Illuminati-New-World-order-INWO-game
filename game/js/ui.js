/* INWO UI — Sisyphus self-build. Contrato: init/render/log/prompt/showCurtain/showSetupScreen/showGameOver */
(function () {
'use strict';
var C = window.INWO_CARDS;
var CB = null;            /* callbacks de App */
var sel = { mode: null, data: {} };
var curState = null;

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function cardOf(ix) {
  if (typeof ix === 'number') return C.cards[ix];
  return (C.byId && C.byId[ix]) || C.cards.filter(function (c) { return c.id === ix; })[0];
}
/* Miniaturas JPEG 360px (thumbs/, generadas por scripts/build_thumbs.ps1): cada
   ~40KB frente a ~1MB del PNG 818x1111. El zoom/peek usa la misma miniatura:
   a 330px de ancho se ve igual de nitida. */
function thumbSrc(c) { return '../thumbs/' + String(c.img || '').replace(/\.png$/i, '.jpg'); }
function $_(id) { return document.getElementById(id); }
var ICONS = {
  draw: '<rect x="4" y="3" width="12" height="16" rx="2"/><path d="M8 8h4M8 12h4"/>',
  group: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.2"/><path d="M16 14c2.5.3 5 1.8 5 4.5"/>',
  takeover: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><rect x="4" y="19" width="16" height="2" rx="1"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  destroy: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>',
  move: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  resource: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  star: '<path d="M12 3l2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z"/>',
  end: '<path d="M7 4l12 8-12 8z"/>',
  sort: '<path d="M4 6h16M4 12h10M4 18h6"/>',
  type: '<path d="M3 12l9-9h8v8l-9 9z"/><circle cx="16" cy="8" r="1.4"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  cancel: '<path d="M6 6l12 12M18 6L6 18"/>',
  wait: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  hand: '<rect x="3" y="5" width="10" height="14" rx="2"/><rect x="8" y="3" width="10" height="14" rx="2"/>'
};
function ico(name, cls) {
  var d = ICONS[name] || ICONS.target;
  return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + d + '</svg>';
}
function imgTag(c, cls) { return '<img class="' + cls + '" src="' + thumbSrc(c) + '" alt="' + esc(c.name) + '" data-cix="' + (typeof c.idx === 'number' ? c.idx : esc(c.id)) + '">'; }
var TAGLINES = {
  adepts: 'Conserva intentos fallidos sobre cartas en tu mano',
  bavarian: '1 vez/turno: ataque Privilegiado (nadie interfiere)',
  bermuda: 'Reorganiza tu estructura al final de cada turno',
  discordian: 'Inmune a Straight/Government · Weird ×2 meta',
  gnomes: '6 Plots en mano · Corporate/Bank ×2 meta (sin +4: Unlimited)',
  cthulhu: '+4 al destruir · META: destruir 8 grupos',
  shangrila: '+5 defensa vs Instant · META: 30 Power Peaceful',
  network: 'Roba 2 Plots/turno · Computer ×2 meta',
  ufos: '2 acciones Illuminati · META: controlar 3 secretos'
};
/* Documentación completa por Illuminati (claves cortas, matcheadas por substring) */
var ILLUDOC = {
  adepts:   { rol:'Los magos que guardan secretos', poder:'Cuando fallas controlar una carta de tu MANO, no la pierdes: se queda contigo.', meta:'Meta básica: controlar 12 grupos.', pro:'Perdona tus fallos — ideal para aprender y para estrategias de mano.', con:'Sin bonos de combate propios; todo depende de tus dados y robos.' },
  bavarian: { rol:'La sociedad madre, la más poderosa', poder:'1 vez por turno declara un ataque PRIVILEGIADO: nadie más puede ayudar ni oponerse.', meta:'Meta básica: controlar 12 grupos.', pro:'El Power más alto (10). Ataques imposibles de detener 1/turno.', con:'No roba cartas extra; sin bonos contra alineamientos.' },
  bermuda:  { rol:'Los navegantes del caos', poder:'Al final de CADA turno puedes reorganizar libremente tu estructura de poder.', meta:'Meta básica: controlar 12 grupos.', pro:'Defensa posicional perfecta: siempre puedes poner +10 donde duele.', con:'Microgestión constante; sin bonos ofensivos.' },
  discordian:{ rol:'Los adoradores de Eris, diosa del caos', poder:'Tu estructura es INMUNE a grupos Straight y Government. Los Weird cuentan ×2 para metas.', meta:'Meta básica: controlar 12 grupos (Weird ×2).', pro:'Mitad del mazo es Government/Straight: defensa pasiva enorme.', con:'Casi inútil contra rivales Weird/Violent/Liberal.' },
  gnomes:   { rol:'Los banqueros suizos de todas las conspiraciones', poder:'Puedes tener 6 Plots en mano. Los grupos Corporate y Bank cuentan ×2 para metas.', meta:'Meta básica: controlar 12 grupos (Corporate o Bank ×2).', pro:'Más mano y doble conteo: aceleras con Corporate/Bank.', con:'Sin bonos de combate depuis la errata Unlimited; dependes de robar Corporate/Bank.' },
  cthulhu:  { rol:'Los cultistas del caos primordial', poder:'+4 en TODOS tus ataques para DESTRUIR (no instantáneos).', meta:'META PROPIA: DESTRUIR 8 grupos (¡incluidos los de otros!).', pro:'El mejor destructor del juego; presión constante.', con:'Juego agresivo: todos te temerán y te atacarán antes.' },
  shangrila:{ rol:'Los monjes de la paz absoluta', poder:'+5 defensa contra ataques Instantáneos. NO puedes destruir grupos no-Violent.', meta:'META PROPIA: sumar 30 puntos de Power entre grupos Peaceful.', pro:'Imbatible defendiéndose; el rival no puede provocarte fácil.', con:'Manos atadas para destruir; meta lenta si no salen Peaceful.' },
  network:  { rol:'La red de información global', poder:'Robas 2 Plots por turno en vez de 1. Los Computer cuentan ×2 para metas.', meta:'Meta básica: controlar 12 grupos (Computer ×2).', pro:'Doble de Plots «+10» y opciones: el jugador más informado.', con:'Stats 8/8 mediocres; el límite de 5 Plots fuera de turno aprieta.' },
  ufos:     { rol:'Los infiltrados del espacio exterior', poder:'Recibes 2 acciones Illuminati (★★) por turno en lugar de 1.', meta:'META PROPIA: controlar 3 grupos SECRETOS que eliges en secreto al empezar.', pro:'Doble acción CADA turno: el ritmo más alto del juego.', con:'Tu meta depende de que esos 3 secretos salgan… y sobrevivan.' }
};
function docFor(bid) {
  for (var k in ILLUDOC) if (('' + bid).indexOf(k) >= 0) {
    var d = {}, f;
    for (f in ILLUDOC[k]) d[f] = ILLUDOC[k][f];
    d.tl = TAGLINES[k] || '';
    return d;
  }
  return { rol:'', poder:'', meta:'Meta básica: controlar 12 grupos.', pro:'', con:'', tl:'' };
}
function baseName(s) { return String(s || '').replace(/\d+$/, ''); }
/* ===== ENCICLOPEDIA INWO — glosario con tooltip al pasar el ratón ===== */
var GLOSS = {
  peaceful:'PEACEFUL (Pacífico): grupos que evitan la violencia. Clave en la meta de Shangri-La.',
  violent:'VIOLENT (Violento): militares, terroristas, agresivos. Blanco favorito de Cthulhu.',
  government:'GOVERNMENT (Gobierno): estados y agencias. La Discordian Society es inmune a ellos.',
  liberal:'LIBERAL: progresistas y alternativos. Opuesto directo de Conservative.',
  conservative:'CONSERVATIVE (Conservador): tradicionalistas y derecha. Opuesto de Liberal.',
  weird:'WEIRD (Extraño): ocultistas, ufólogos, caos. Discordian los cuenta ×2 para su meta.',
  straight:'STRAIGHT (Sobrio): convencional, cuadriculado. Discordian es inmune a ellos.',
  fanatic:'FANATIC (Fanático): creyentes ciegos. No reciben bono defensivo entre fanáticos.',
  criminal:'CRIMINAL (Criminal): mafias y corruptos.',
  corporate:'CORPORATE (Corporativo): empresas. Gnomes of Zurich los cuentan ×2.',
  media:'MEDIA (Medios): prensa, TV, cine.',
  huge:'HUGE (Enorme): organizaciones gigantes.',
  computer:'COMPUTER (Informático): redes y tecnología. Network los cuenta ×2.',
  magic:'MAGIC (Mágico): ocultismo ritual real.',
  science:'SCIENCE (Ciencia): laboratorios e investigación.',
  bank:'BANK (Banco): finanzas. Cuenta ×2 para la meta de Gnomes of Zurich.',
  plot:'PLOT (Trama): carta de un solo uso. Los «+10» refuerzan ataques; Metas/NWO se colocan en mesa.',
  resource:'RESOURCE (Recurso): púrpura pasiva junto a tu estructura; da habilidades permanentes.',
  group:'GROUP (Grupo): unidad básica controlable en tu estructura.',
  illuminati:'ILLUMINATI: tu sociedad secreta. 4 flechas, jamás puede ser atacada, pero SÍ ataca.',
  personality:'PERSONALITY (Personalidad): un individuo concreto. Único objetivo válido de Asesinatos.',
  place:'PLACE (Lugar): una localización. Único objetivo válido de Desastres.',
  token:'ACTION TOKEN (●): ficha de acción por grupo/turno para atacar, mover o defender. Illuminati recibe 1★ (UFOs 2).',
  arrows:'FLECHAS DE CONTROL: entrante = quién te controla; salientes = cuántos títeres controlas (Illuminati 4, resto 3; 298 Lets Get Organized y 299 Lets Get REALLY Organized pueden subir ese limite).',
  neutral:'ÁREA NEUTRAL: si fallas controlar una carta de la mano rival, va aquí; cualquiera puede intentar controlarla.',
  takeover:'TAKEOVER AUTOMÁTICO: 1/turno colocas GRATIS un grupo/recurso de tu mano, sin dados.',
  privileged:'PRIVILEGIADO: solo atacante y defensor actúan; nadie ayuda ni se opone. Bavarian lo usa 1/turno.',
  instant:'INSTANTÁNEO: ataque por Plot (Asesinato/Desastre) en cualquier momento.',
  nwo:'NWO: Plot global que cambia reglas para todos. Uno por color en mesa; el nuevo reemplaza al viejo.',
  goal:'META: cómo ganas además de las 12 grupos. Impresa en tu Illuminati o en cartas Meta.',
  dice:'TIRADA 2d6: éxito si ≤ fuerza. Un 11 o 12 SIEMPRE falla. Fuerza <2 = fallo automático.'
};
function gspan(t){ var d=GLOSS[t]; return d?'<span class="gterm" data-tip="'+esc(d)+'">'+esc(t)+'</span>':esc(t); }
/* Icono del takeover según la sociedad del jugador actual */
var TAKEICON = { adepts:'🔮', bavarian:'👁', bermuda:'🔺', discordian:'🍎', gnomes:'💰', cthulhu:'🐙', shangrila:'🧘', network:'🌐', ufos:'🛸' };
function takeIco(pid) {
  if (!curState || !curState.players[pid]) return '🎁';
  var b = baseName(curState.players[pid].illumId);
  for (var k in TAKEICON) if (b.indexOf(k) >= 0) return TAKEICON[k];
  return '🎁';
}
/* Orden de la mano */
var handSort = 'table'; /* table | type | power */
/* L8b — destino de las cartas que NO te quedas en la ventana de 233 Crystal Skull.
   Es estado de la INTERFAZ, no del motor: el motor no sabe nada de "arriba/abajo"
   hasta que el jugador contesta. Empieza en 'bottom' porque devolverlas al fondo es lo
   que menos molesta al jugador que ya las ha visto. */
var drawRest = 'bottom'; /* top | bottom */
var cropPicks = []; /* L29 — Crop Circles: índices GLOBALES elegidos en el search del mazo */
function maxKids(depthFromRoot) { return depthFromRoot === 1 ? 4 : 3; }
function nodeDepth(structure, uid) {
  var d = 0, found = false;
  (function walk(nd, depth) { if (nd.cardId != null && nd.uid === uid) { d = depth; found = true; } if (!found) (nd.children || []).forEach(function (ch) { walk(ch, depth + 1); }); })(structure, 0);
  return d;
}

var LOGARR = [];
var engSeen = 0;
function classFor(msg) {
  var cls = 'logline';
  if (/[??]Error|error|no puedes|No puedes/i.test(msg)) cls += ' ll-warn';
  else if (/atac|destrui|Destru|DESTRUIR|CONTROLAR/i.test(msg)) cls += ' ll-atk';
  else if (/VICTORIA|victoria|cumplida/i.test(msg)) cls += ' ll-good';
  else if (/turno|Turno|mazo|roba|Roba|descart/i.test(msg)) cls += ' ll-sys';
  return cls;
}
function normLog(m) { if (m && typeof m === 'object') return String(m.msg || m.text || ''); return String(m); }
function paintLog() {
  var box = document.getElementById('logLines'); if (!box) return;
  box.innerHTML = LOGARR.slice(-300).map(normLog).filter(Boolean).map(function (raw) {
    var s = (window.I18N && window.I18N.tr) ? window.I18N.tr(raw) : raw;
    return '<div class="' + classFor(s) + '">' + esc(s) + '</div>';
  }).join("");
  box.scrollTop = box.scrollHeight;
}
function log(msg) { LOGARR.push(msg); paintLog(); }

function prompt(text, options) {
  return new Promise(function (resolve) {
    var ov = document.createElement('div');
    ov.className = 'overlay';
    if (typeof ov.setAttribute === 'function') {
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
    }
    ov.tabIndex = -1;
    var b = document.createElement('div');
    b.className = 'box';
    if (b.setAttribute) b.setAttribute('role', 'document');
    b.innerHTML = '<h3>' + text + '</h3>'; /* texto propio de la UI, permite negritas */
    var heading = b.firstChild;
    if (heading && heading.setAttribute) heading.id = 'promptTitle';
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(null);
        return;
      }
      if (e.key !== 'Tab') return;
      var focusable = typeof b.querySelectorAll === 'function' ? b.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])') : [];
      if (!focusable.length) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (document.activeElement === ov) {
        e.preventDefault();
        if (typeof first.focus === 'function') first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        if (typeof last.focus === 'function') last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        if (typeof first.focus === 'function') first.focus();
      }
    }
    function close(value) {
      if (!ov.parentNode) return;
      document.removeEventListener('keydown', onKey, true);
      ov.remove();
      resolve(value);
    }
    (options || [{ label: 'OK', value: true }]).forEach(function (o) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = o.label;
      btn.onclick = function () { close(o.value); };
      b.appendChild(btn);
    });
    ov.addEventListener('click', function (e) {
      if (e.target === ov) close(null);
    });
    document.addEventListener('keydown', onKey, true);
    ov.appendChild(b);
    $('overlays').appendChild(ov);
    if (typeof ov.focus === 'function') ov.focus();
  });
}

function showCurtain(text, cb) {
  var ov = document.createElement('div');
  ov.className = 'overlay curtain';
  if (typeof ov.setAttribute === 'function') {
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
  }
  ov.tabIndex = -1;
  var b = document.createElement('div');
  b.className = 'box';
  if(typeof b.setAttribute==='function'){
    b.setAttribute('role', 'document');
  }
  b.innerHTML = '<h2>' + esc(text) + '</h2>';
  function close() {
    if (!ov.parentNode) return;
    document.removeEventListener('keydown', onKey, true);
    ov.remove();
    if (cb) cb();
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Continuar';
  btn.onclick = close;
  b.appendChild(btn);
  ov.addEventListener('click', function (e) {
    if (e.target === ov) close();
  });
  document.addEventListener('keydown', onKey, true);
  ov.appendChild(b);
  $('overlays').appendChild(ov);
  if (typeof btn.focus === 'function') btn.focus();
}

/* ---- historial local (victorias/partidas del humano) ---- */
var _statsKey = null;
function statsLoad() { try { return JSON.parse(localStorage.getItem('inwo_stats') || '{}') || {}; } catch (e) { return {}; } }
function statsSave(o) { try { localStorage.setItem('inwo_stats', JSON.stringify(o)); } catch (e) {} }
function recordHumanStats(st, w) {
  try {
    var pids = (w && w.pids) || [];
    var humans = [];
    (st.players || []).forEach(function (pl, i) { if (pl && pl.human) humans.push(i); });
    if (!humans.length) return null;
    var key = (st.turn || 0) + '|' + pids.join(',') + '|' + humans.join(',');
    var o = statsLoad();
    if (_statsKey !== key) {
      _statsKey = key;
      o.games = (o.games || 0) + 1;
      o.byIllum = o.byIllum || {};
      humans.forEach(function (i) {
        var pl = st.players[i];
        var won = pids.indexOf(i) >= 0;
        if (won) o.wins = (o.wins || 0) + 1;
        var base = String(pl.illumId || '?').replace(/\d+$/, '');
        var row = o.byIllum[base] || (o.byIllum[base] = { w: 0, l: 0 });
        if (won) row.w++; else row.l++;
      });
      statsSave(o);
    }
    return o;
  } catch (e) { return null; }
}

function showGameOver(msg, state) {
  var ov = document.createElement('div');
  ov.className = 'overlay';
  var b = document.createElement('div');
  b.className = 'box wide gameover';
  var st = state || {};
  var w = st.winner || {};
  var pids = w.pids || [];
  var html = '<div class="go-stamp">OPERACI\u00D3N COMPLETADA</div><h2>FIN DEL JUEGO</h2>';
  pids.forEach(function (p) {
    var pl = (st.players || [])[p] || {};
    var ic = null;
    if (pl.illumId != null) ic = C.byId[pl.illumId] || C.cards.filter(function (c) { return c.id === pl.illumId; })[0];
    var vs = (st.victoryStatus || []).filter(function (v) { return v.pid === p; })[0] || {};
    var pr = Object.keys(vs.progress || {}).map(function (k) { return k + ': ' + vs.progress[k]; }).join(' \u00B7 ');
    html += '<div class="go-winner">' +
      (ic ? '<img class="dbig" src="' + thumbSrc(ic) + '" alt="">' : '') +
      '<div class="dtxt"><h3>\u{1F451} ' + esc(pl.name || w.name || '?') + '</h3>' +
      '<div class="drow win"><i>META CUMPLIDA</i>' + esc(w.how || vs.goal || '') + '</div>' +
      (ic ? '<div class="drow"><i>SOCIEDAD</i>' + esc(ic.name) + '</div>' : '') +
      (pr ? '<div class="drow"><i>PROGRESO</i>' + esc(pr) + '</div>' : '') +
      '<div class="drow"><i>IMPERIO</i>' + (pl.controlledCount != null ? pl.controlledCount : '?') + ' grupos controlados</div>' +
      (vs.goal ? '<div class="drow"><i>OBJETIVO</i>' + esc(vs.goal) + '</div>' : '') +
      '</div></div>';
  });
  if (!pids.length) html += '<p class="big">' + esc(msg || '') + '</p>';
  var rows = (st.players || []).map(function (pl) {
    var vs2 = (st.victoryStatus || []).filter(function (v) { return v.pid === pl.idx; })[0] || {};
    return '<tr><td>' + esc(pl.name) + '</td><td>' + (pl.human ? 'Humano' : 'IA') + '</td><td>' +
      (pl.controlledCount != null ? pl.controlledCount : '?') + '</td><td>' + esc((vs2.progress || {}).groups || '\u2014') + '</td></tr>';
  }).join("");
  html += '<table class="gotable"><thead><tr><th>JUGADOR</th><th>TIPO</th><th>GRUPOS</th><th>META</th></tr></thead><tbody>' + rows + '</tbody></table>';
  var stt = recordHumanStats(st, w);
  if (stt) html += '<p class="go-stats">Historial local: <b>' + (stt.wins || 0) + '</b> victorias en <b>' + (stt.games || 0) + '</b> partidas</p>';
  b.innerHTML = html;
  var x = document.createElement('button');
  x.type = 'button';
  x.className = 'goclose';
  x.textContent = '✕';
  x.title = 'Cerrar y ver el campo final';
  if(typeof x.setAttribute==='function'){
    x.setAttribute('aria-label', 'Cerrar y ver el campo final');
  }
  function close() {
    if (!ov.parentNode) return;
    document.removeEventListener('keydown', onKey, true);
    ov.remove();
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }
  x.onclick = close;
  b.appendChild(x);
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'primary startBig';
  btn.textContent = 'Nueva partida';
  btn.onclick = function () { location.reload(); };
  b.appendChild(btn);
  if (typeof ov.setAttribute === 'function') {
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
  }
  ov.tabIndex = -1;
  ov.addEventListener('click', function (e) {
    if (e.target === ov) close();
  });
  document.addEventListener('keydown', onKey, true);
  ov.appendChild(b);
  $('overlays').appendChild(ov);
  try { confetti(ov); sfx('win'); } catch (eFx) {}
  if (typeof btn.focus === 'function') btn.focus();
}

function uniqueIlluminati() {
  var seen = {}, out = [];
  C.cards.forEach(function (c) {
    if (c.type !== 'illuminati') return;
    var b = baseName(c.id);
    if (!seen[b]) { seen[b] = true; out.push({ id: c.id, name: c.name }); }
  });
  return out;
}

/* Reto diario: misma semilla (mazos + dados) para todo el mundo el mismo dia. */
var DAILY_KEY = 'inwo_daily_seed';
function todayKey() { var d = new Date(); function z(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
function dailySeed() { var v = null; try { v = localStorage.getItem(DAILY_KEY) || null; } catch (e) {} return v === todayKey() ? v : null; }
function showSetupScreen(cfg) {
  var illu = uniqueIlluminati();
  var picks = [null, null];
  var kinds = ['human', 'ai'];   // tipo de cada jugador: 'human' | 'ai'
  var ov = document.createElement('div');
  ov.className = 'overlay setup';
  ov.id = 'setupOv';
  if (typeof ov.setAttribute === 'function') {
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
  }
  ov.tabIndex = -1;

  function draw() {
    var mode = (kinds[0] === 'ai' && kinds[1] === 'ai') ? 'ai-vs-ai' : (kinds[0] === 'human' && kinds[1] === 'human') ? 'hot-seat' : 'vs-ai';
    var ready = !!(picks[0] && picks[1]);
    var html =
      '<div class="setup-hero">' +
      '<div class="stamp">TOP SECRET<br>EYES ONLY</div>' +
      '<div class="eye">👁</div>' +
      '<button id="langSetup" class="langpill" title="Language / Idioma">🌐 ' + (window.I18N && window.I18N.lang === 'es' ? 'ES' : 'EN') + '</button>' +
      '<h2><span class="t1">ILLUMINATI</span><span class="t2">New World Order</span></h2>' +
      '<p class="setup-sub">Elige vuestras sociedades secretas · One Big Deck · Cumple la meta que aparece en tu barra</p>' +
      '</div>' +
      '<div id="modeRow" class="seg">' +
      '<button id="mVs" class="' + (mode === 'vs-ai' ? 'on' : '') + '">🤖 Humano vs IA</button>' +
      '<button id="mHot" class="' + (mode === 'hot-seat' ? 'on' : '') + '">👥 Hot-seat (2 humanos)</button>' +
      '<button id="mAii" class="' + (mode === 'ai-vs-ai' ? 'on' : '') + '">🤖🤖 IA vs IA</button></div>' +
      '<div class="seg dailyrow"><button id="mDaily" class="' + (dailySeed() ? 'on' : '') + '" title="Misma semilla de mazos y dados para todo el mundo hoy (reto diario)">Reto diario' + (dailySeed() ? ' (activo)' : '') + '</button></div>' +
      '<p id="setupError" class="setup-error" role="status" aria-live="polite"></p>' +
      '<div class="setup-cols">' +
      '<section class="setup-col"><h3><button id="kind0" class="kindbtn' + (kinds[0] === 'ai' ? ' ai' : '') + '" title="Click: switch HUMAN / AI">' + (kinds[0] === 'ai' ? '🤖 IA' : '👤 JUGADOR') + ' 1 <i>▼</i></button><em>' + (picks[0] ? ' ✓ ' + esc(nameOf(picks[0])) : '') + '</em></h3><div class="pickGrid" id="grid0"></div></section>' +
      '<section class="setup-col"><h3><button id="kind1" class="kindbtn' + (kinds[1] === 'ai' ? ' ai' : '') + '" title="Click: alternar entre HUMANO y IA">' + (kinds[1] === 'ai' ? '🤖 IA' : '👤 JUGADOR') + ' 2 <i>▼</i></button><em>' + (picks[1] ? ' ✓ ' + esc(nameOf(picks[1])) : '') + '</em></h3><div class="pickGrid" id="grid1"></div></section>' +
      '</div>' +
      '<div id="illuDetail"></div>' +
      '<p class="muted setup-tip">💡 Pasa el ratón por una carta para leer su poder especial. Cada sociedad tiene un poder y una meta de victoria distinta.</p>' +
      '<button id="startBtn" class="primary startBig' + (ready ? ' pulse' : '') + '"' + (ready ? '' : ' disabled') + '>' +
      (ready ? '⚔ COMENZAR PARTIDA ▶' : 'Elige un Illuminati para cada jugador…') + '</button>';
    ov.innerHTML = html;
    fillGrid('grid0', 0);
    fillGrid('grid1', 1);
    showDetail(lastBid);
    $('mVs').onclick = function () { kinds = ['human', 'ai']; picks[1] = null; draw(); };
    $('mHot').onclick = function () { kinds = ['human', 'human']; picks[1] = null; draw(); };
    $('mAii').onclick = function () { kinds = ['ai', 'ai']; picks[1] = null; draw(); };
    $('mDaily').onclick = function () {
      try { if (dailySeed()) localStorage.removeItem(DAILY_KEY); else localStorage.setItem(DAILY_KEY, todayKey()); } catch (e) {}
      draw();
    };
    $('kind0').onclick = function () { kinds[0] = (kinds[0] === 'ai' ? 'human' : 'ai'); draw(); };
    $('kind1').onclick = function () { kinds[1] = (kinds[1] === 'ai' ? 'human' : 'ai'); draw(); };
    $('startBtn').onclick = function () {
      var error = $('setupError');
      function fail(message) {
        if (!error) return;
        error.textContent = message;
        error.className = 'setup-error show';
      }
      if (!picks[0]) { fail('Jugador 1 debe elegir Illuminati.'); return; }
      if (!picks[1]) { fail(mode === 'vs-ai' ? 'Elige el Illuminati de la IA.' : (mode === 'ai-vs-ai' ? 'Elige el Illuminati de cada IA.' : 'Jugador 2 debe elegir Illuminati.')); return; }
      if (error) { error.textContent = ''; error.className = 'setup-error'; }
      ov.remove();
      cfg.onStart(mode, picks.slice(), dailySeed());
    };
    var lb = $('langSetup');
    if (lb) lb.onclick = function () {
      if (window.I18N && window.I18N.setLang) window.I18N.setLang(window.I18N.lang === 'en' ? 'es' : 'en');
      draw();
    };
    if (window.I18N) window.I18N.sweep(ov);
  }
  function nameOf(bid) { var c = illu.filter(function (x) { return baseName(x.id) === bid; })[0]; return c ? c.name : bid; }
  var lastBid = null;
  function showDetail(bid) {
    if (bid) lastBid = bid;
    var box = $('illuDetail'); if (!box) return;
    var use = bid || lastBid;
    if (!use) { box.innerHTML = '<span class="dmuted">🖱 Pasa el ratón sobre una carta para ver su PODER especial, su META de victoria, ventajas y desventajas.</span>'; return; }
    var d = docFor(use);
    var it2 = illu.filter(function (x) { return baseName(x.id) === use; })[0];
    var cc = it2 ? (C.byId[it2.id] || C.cards.filter(function (x) { return x.id === it2.id; })[0]) : null;
    box.innerHTML =
      (cc ? '<img class="dbig" src="' + thumbSrc(cc) + '" alt="">' : '') +
      '<div class="dtxt"><h4>' + esc(it2 ? it2.name : '') + '</h4>' +
      '<div class="drow"><i>ROL</i>' + esc(d.rol) + '</div>' +
      '<div class="drow"><i>PODER</i>' + esc(d.poder) + '</div>' +
      '<div class="drow win"><i>🎯 META</i>' + esc(d.meta) + '</div>' +
      '<div class="drow good"><i>✔ VENTAJA</i>' + esc(d.pro) + '</div>' +
      '<div class="drow bad"><i>✖ DESVENTAJA</i>' + esc(d.con) + '</div></div>';
  }
  function fillGrid(gid, slot) {
    var g = $(gid);
    illu.forEach(function (it) {
      var b = baseName(it.id);
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pickCard' + (picks[slot] === b ? ' picked' : '');
      chip.setAttribute && chip.setAttribute('aria-pressed', picks[slot] === b ? 'true' : 'false');
      chip.setAttribute && chip.setAttribute('aria-label', 'Elegir ' + it.name);
      var cc = C.byId[it.id] || C.cards.filter(function (x) { return x.id === it.id; })[0];
      chip.innerHTML = imgTag(cc, 'thumb') + '<span>' + esc(it.name) + '</span>' +
        '<span class="pst">⚡ Poder ' + (cc && cc.power != null ? cc.power : '?') + '</span>' +
        '<span class="tl">' + esc(docFor(b).tl || '') + '</span>';
      chip.onclick = function () {
        /* OBD: dos jugadores pueden elegir la misma sociedad (facciones rivales). */
        picks[slot] = b; draw();
      };
      chip.onmouseenter = function () { showDetail(b); };
      chip.onmouseleave = function () { showDetail(null); };
      chip.onfocus = function () { showDetail(b); };
      chip.onblur = function () { showDetail(null); };
      g.appendChild(chip);
    });
  }
  $('overlays').appendChild(ov);
  draw();
}

/* ---------- RENDER ---------- */
/* Picker del limite de mano: elige exactamente `status.excess` Plots (mano o
   expuestas) y avisa con los indices elegidos. */
function showHandLimitPicker(status, cb) {
  if (typeof document === 'undefined' || !document.createElement) { cb([]); return; }
  var picks = [];
  var ov = document.createElement('div');
  ov.className = 'overlay';
  if (ov.setAttribute) { ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); }
  var b = document.createElement('div');
  b.className = 'box hl-box';
  function listAll() {
    var list = [];
    status.handIdx.forEach(function (ix) { list.push({ ix: ix, where: 'mano' }); });
    status.exposedIdx.forEach(function (ix) { list.push({ ix: ix, where: 'expuesta' }); });
    return list;
  }
  function draw() {
    var html = '<h2>Límite de mano de Plots</h2><p class="muted">Fuera de tu turno solo puedes conservar <b>' + status.limit +
      '</b> Plot cards. Elige <b>' + status.excess + '</b> para descartar (te quedan ' + (status.excess - picks.length) + ' por elegir).</p><div class="hl-grid">';
    listAll().forEach(function (it) {
      var c = cardOf(it.ix); if (!c) return;
      var on = picks.indexOf(it.ix) >= 0;
      html += '<button type="button" class="hl-card' + (on ? ' on' : '') + '" data-hl="' + it.ix + '" title="' + esc(c.name) + '">' +
        '<img src="' + thumbSrc(c) + '" alt="">' + '<span>' + esc(c.name) + '</span>' +
        '<i class="hl-where">' + (it.where === 'mano' ? 'mano' : 'expuesta') + '</i></button>';
    });
    html += '</div><button type="button" class="primary hl-ok" data-hl-ok' + (picks.length === status.excess ? '' : ' disabled') + '>Descartar ' + status.excess + ' y terminar el turno</button>';
    b.innerHTML = html;
  }
  draw();
  if (b.addEventListener) {
    b.addEventListener('click', function (ev) {
      var card = ev.target && ev.target.closest ? ev.target.closest('.hl-card') : null;
      if (card) {
        var ix = parseInt(card.getAttribute('data-hl'), 10);
        var at = picks.indexOf(ix);
        if (at >= 0) picks.splice(at, 1);
        else if (picks.length < status.excess) picks.push(ix);
        draw(); return;
      }
      if (ev.target && ev.target.closest && ev.target.closest('[data-hl-ok]') && picks.length === status.excess) {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        cb(picks.slice());
      }
    });
  }
  ov.appendChild(b);
  $('overlays').appendChild(ov);
}

function render(state) {
  curState = state;
  /* P1-073 (M2 de plan_mano_mtga.md): render() repinta #handCards con innerHTML, asi
   * que la carta que se estaba inspeccionando ya no existe. Sin esto la capa #cardPeek
   * se quedaria pegada describiendo una carta que ya no esta en la mano. */
  peekHide();
  var st = state;
  var cur = st.players[st.currentPid];
  /* P1-155 (L27): las NWO en juego quedan expuestas (publicState.nwoInForce = {color:{name,id,pid}});
   * sin esta píldora el jugador no ve qué regla de NWO está activa ni de qué color. */
  var nwoIn = st.nwoInForce || {};
  var nwoNames = Object.keys(nwoIn).map(function (k) { return nwoIn[k].name; }).join(' · ');
  var nwoPill = nwoNames ? '<span class="hpill nwo">⊕ ' + esc(nwoNames) + '</span>' : '';
  $('hdrInfo').innerHTML =
    '<span class="hpill">Turno <b>' + st.turn + '</b></span>' +
    '<span class="hpill p">' + esc(String(st.phase).toUpperCase()) + '</span>' +
    '<span class="hpill w">▶ ' + esc(cur ? cur.name : '?') + '</span>' +
    (st.attack && !st.attack.resolved ? '<span class="atk">⚔ ATAQUE EN CURSO</span>' : '') +
    nwoPill + turnStepsHtml(cur);

  $('hdrBtns').innerHTML = goalBars(st) + (st.phase === 'gameover' ?
    '<button class="primary ngbtn" data-act="newgame" title="Volver al menú de selección">⟳ NUEVO JUEGO</button>' : '');

  var board = '';
  board += panelHtml(st, 0);
  board += '<div class="neutral"><h4>ÁREA NEUTRAL (' + st.neutralArea.length + ')</h4><div class="resRow">' +
    st.neutralArea.map(function (n) { return chipMini(cardOf(n.cardId), n.uid); }).join('') + '</div></div>';
  board += panelHtml(st, 1);
  $('board').innerHTML = board;

  handBar(st);
  attackPanel(st);
  hint();
  /* sincroniza TODOS los eventos del motor (espectador IA vs IA ve cada jugada) */
  var LG = st.log || [];
  if (LG.length < engSeen) { engSeen = 0; LOGARR.length = 0; }
  while (engSeen < LG.length) { LOGARR.push(LG[engSeen]); engSeen++; }
  paintLog();
  if (st.lastDice && st.lastDice.n !== _diceSeen) {
    _diceSeen = st.lastDice.n;
    diceFx(st.lastDice);
  }
  if (window.I18N && window.I18N.sweep) window.I18N.sweep(document);
}

function goalBars(st) {
  var items = (st.victoryStatus || []).map(function (v) {
    var g = (v.progress || {}).groups || '';
    var cur = 0, max = 12, m = String(g).match(/(\d+)\s*\/\s*(\d+)/);
    if (m) { cur = parseInt(m[1], 10); max = parseInt(m[2], 10) || 12; }
    var pct = Math.max(0, Math.min(100, Math.round(cur / max * 100)));
    /* P1-010: las claves de progreso se imprimen traducidas. Antes se mostraba
       la clave cruda ("pick3 0/3"), que arrastraba la lectura equivocada de la
       meta UFOs al panel del jugador. */
    var LBL = { destroyed: 'destruidos', peacefulPower: 'Poder pacífico', powerTotal: 'Poder total', goalCards: 'cartas Goal', magicResources: 'recursos Mágicos' };
    var extra = Object.keys(v.progress || {}).filter(function (k) { return k !== 'groups'; })
      .map(function (k) { return (LBL[k] || k) + ' ' + v.progress[k]; }).join(' · ');
    return '<div class="vg" title="' + esc(v.goal) + '">' +
      '<div class="vname">' + esc(v.name) + '</div>' +
      '<div class="vbar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="vsub">' + esc(g) + (extra ? ' · ' + esc(extra) : '') + '</div></div>';
  }).join('');
  return '<div class="victoryWrap">' + items + '</div>';
}

function panelHtml(st, pid) {
  var p = st.players[pid];
  var ic = p.illumId != null ? C.byId[p.illumId] || C.cards.filter(function (c) { return c.id === p.illumId; })[0] : null;
  if (!ic) { var b = baseName(p.illumId); ic = C.cards.filter(function (c) { return c.type === 'illuminati' && c.id.indexOf(b) === 0; })[0]; }
  var isCur = st.currentPid === pid;
  var h = '<div class="panel' + (isCur ? ' cur' : '') + '" data-pid="' + pid + '">';
  h += '<div class="phead">' + (ic ? imgTag(ic, 'thumb') : '') +
    '<div><b>' + esc(p.name) + '</b> <span class="muted">' + (p.human ? '' : '(IA)') + '</span><br>' +
    '<small>' + esc(ic ? ic.name : '—') + '</small></div>' +
    '<span class="tok" title="Acciones Illuminati">★ ' + p.illumTokens + '</span>' +
    '<span class="cnt">' + p.controlledCount + ' grupos</span>' +
    '<span class="handbadge">mano: ' + p.handCounts.plots + 'P/' + p.handCounts.groups + 'G</span></div>';
  h += '<div class="tree">' + nodeHtml(p.structure, st, pid, 0) + '</div>';
  if (p.resources.length) {
      h += '<div class="resRow">' + p.resources.map(function (r) { return chipMini(chipCard(r), r.uid, chipAct(r)); }).join('') + '</div>';
  }
  if (p.exposedPlots.length) {
    h += '<div class="expRow">' + p.exposedPlots.map(function (ix) { return chipMini(cardOf(ix), null); }).join('') + '</div>';
  }
  h += '</div>';
  return h;
}

/* L18 (298 / 299) — flechas de control EXTRA otorgadas por esas dos cartas.
 * El motor las guarda en S.l18extra (registro por juego indexado por uid,
 * precedente P1-011 de S.alignRetro) y las suma dentro de maxChildren, asi que
 * isOpenArrow, placeUnder, los ataques y E.moveGroup ya las respetan. La UI
 * tiene que sumarlas TAMBIEN o mostraria "0 flechas libres" en un grupo que
 * todavia tiene una: el jugador leeria que no puede colocar nada debajo. */
function extraOf(nd) {
  var reg = (curState && curState.extraArrows) || null;
  if (!reg || !nd) return 0;
  var v = reg[nd.uid];
  return (typeof v === 'number' && v > 0) ? v : 0;
}

/* L24 - 251 Combined Disasters / 380 Spasm of Violence.
 * El jugador elige la MAIN y la SEGUNDA (dos cartas del tipo impreso, distintas
 * entre si) y despues ELIGE el objetivo en el tablero: el objetivo NUNCA se
 * auto-elige (DoD#6). El motor valida que las dos sean del tipo correcto y que
 * esten en la mano, asi que aqui solo se filtra lo obvious para no encolar dos
 * prompts inutiles. */
function comboCards24(ct) {
  var out = [];
  var h = (curState.me && curState.me.hand) || [];
  for (var i = 0; i < h.length; i++) {
    if (((h[i].effect || {}).kind) === ct) out.push({ label: h[i].name, value: String(i) });
  }
  return out;
}
function startCombo24(ix) {
  var c24 = curState.me.hand[ix];
  var ct24 = (c24.effect || {}).comboType;
  if (!ct24) return;
  var lbl24 = ct24 === 'disaster' ? 'Disaster' : 'Assassination';
  var all24 = comboCards24(ct24);
  if (all24.length < 2) { log('Necesitas al menos dos ' + lbl24 + ' cards en la mano para combinar.'); return; }
  prompt('1/2 · Elige la carta MAIN (se siguen todas sus instrucciones):', all24).then(function (vm) {
    if (!vm) return;
    var mi24 = parseInt(vm, 10);
    var rest24 = comboCards24(ct24).filter(function (o) { return parseInt(o.value, 10) !== mi24; });
    prompt('2/2 · Elige la SEGUNDA (solo aporta su Poder):', rest24).then(function (vo) {
      if (!vo) return;
      sel = { mode: 'comboTarget', data: { handIdx: ix, mainCardId: curState.me.hand[mi24].idx, otherCardId: curState.me.hand[parseInt(vo, 10)].idx } };
      log('PASO 3/3 · Elige el objetivo del ataque combinado.');
      render();
    });
  });
}
/* L29 — 258 Fnord!: la repetición del rodadero se PAGA con la cima del mazo de
 * Grupos (sin verla) o con DOS Grupos de la mano. Mismo encadenado de prompts
 * que L24 (startCombo24). El motor valida el pago y lanza su error impreso si
 * falta (mazo vacío, mano sin dos Grupos, etc.). */
function startFnord258(ix) {
  var fnG = [];
  for (var f1 = 0; f1 < curState.me.hand.length; f1++) {
    if (curState.me.hand[f1].type === 'group') fnG.push(f1);
  }
  var fnChoices = [{ label: '🎲 Pagar con la CIMA del mazo de Grupos (sin verla)', value: 'top' }];
  if (fnG.length >= 2) {
    for (var f2 = 0; f2 < fnG.length; f2++) {
      fnChoices.push({ label: 'Grupo 1/2: ' + curState.me.hand[fnG[f2]].name, value: 'p' + fnG[f2] });
    }
  }
  prompt('Fnord! · ¿Con qué PAGAS la repetición del rodadero?', fnChoices).then(function (va) {
    if (!va) return;
    if (va === 'top') { CB.onPlayRollCard(ix, { pay: { mode: 'top' } }); return; }
    var p1 = parseInt(va.slice(1), 10);
    var fnRest = fnG.filter(function (f3) { return f3 !== p1; })
      .map(function (f4) { return { label: 'Grupo 2/2: ' + curState.me.hand[f4].name, value: String(f4) }; });
    prompt('Fnord! 2/2 · Elige el SEGUNDO Grupo de tu mano:', fnRest).then(function (vb) {
      if (!vb) return;
      CB.onPlayRollCard(ix, { pay: { mode: 'hand', handIdx: [p1, parseInt(vb, 10)] } });
    });
  });
}
function nodeHtml(nd, st, pid, depth) {
  var isRoot = /-root$/.test('' + nd.uid);
  var kids = nd.children || [];
  var cap18 = (depth === 0 ? 4 : 3) + extraOf(nd); /* L18: + flechas extra de 298/299 */
  var open = kids.length < cap18; /* Illuminati 4 flechas, resto 3 */
  var mode = sel.mode || '';
  var own = pid === curState.currentPid;
  var hostMode = (mode === 'takeoverHost' || mode === 'moveTo');
  /* nodo raíz sin carta (pre-setup): solo contenedor */
  if (isRoot && nd.cardId == null) {
    return '<div class="kids root">' + kids.map(function (ch) { return nodeHtml(ch, st, pid, depth + 1); }).join('') + '</div>';
  }
  var c = cardOf(nd.cardId);
  if (!c) return '<div class="kids"></div>';
  var cls = '', legalTxt = '';
  if (hostMode) { if (open) { cls += ' pick'; legalTxt = ' ⬇ SUELTA AQUÍ'; } else cls += ' dim'; }
  else if (mode === 'target') { cls += isRoot ? ' dim' : ' pickT'; }
  else if (mode === 'plotTarget') { if (open) cls += ' pick'; else cls += ' dim'; }
  /* L24: combo_attack (251/380) — el objetivo se elige aqui; es el mismo para las dos cartas. */
  else if (mode === 'comboTarget') { cls += ' pickT'; }
  else if (mode === 'aid' || mode === 'oppose') { if (own && nd.tokens > 0) { cls += ' pickS'; } else cls += ' dim'; }
  else if (mode === 'attacker' || mode === 'pickMover') { if (own && nd.tokens > 0 && !isRoot) { cls += ' pickA'; } else cls += ' dim'; }
  /* L19 — 354 Reorganization, paso 1: CUALQUIER grupo tuyo (la raiz/Illuminati no es
     un grupo que se pueda mover de maeastre). Paso 2: solo los destinos con flecha
     libre, y el `dim` se encarga de marcar como no-droppable el resto. */
  else if (mode === 'reorgFrom') { if (own && !isRoot) { cls += ' pickA'; } else cls += ' dim'; }
  else if (mode === 'reorgTo') { if (own && open && reorgTargetOk(uid)) { cls += ' pick'; } else cls += ' dim'; }
  /* L20 — 408 Upheaval!: cualquier grupo de CUALQUIER jugador es un objetivo valido,
     * porque cada jugador elige UNO de los suyos. El `dim` lo pone el flujo. */
  else if (mode === 'upheavalPick') { cls += ' pickT'; }
  else if (mode === 'scandalRival') { cls += ' pickT'; }
  var badges = '';
  if (nd.paralyzed) badges += '<i class="b par">PAR</i>';
  if (nd.zapped) badges += '<i class="b zap">ZAP</i>';
  if (nd.devastated) badges += '<i class="b dev">DEV</i>';
  var tok = (nd.tokens != null && nd.tokens > 0) ? '<span class="tok g">●' + nd.tokens + '</span>' : '';
  var arrows = Math.max(0, cap18 - kids.length); /* L18: capacidad con las flechas extra */
  var isAtt = mode === 'target' && sel.data.attackerUid === nd.uid;
  var h = '<div class="node' + cls + (isAtt ? ' selatt' : '') + '" role="button" tabindex="0" aria-label="Carta: ' + esc(c.name) + '" data-uid="' + esc(nd.uid) + '">' +
    imgTag(c, 'thumb') + '<span class="nname">' + esc(c.name) + '</span>' +
    '<small>P' + (c.power == null ? '-' : c.power) + '/R' + (c.resistance == null ? '-' : c.resistance) + '</small>' + tok + badges;
  if (legalTxt) h += '<i class="dropTag">' + legalTxt + '</i>';
  h += '<i class="role">' + (isRoot ? 'ILLUMINATI · ' : '') + arrows + ' flecha' + (arrows === 1 ? '' : 's') + ' libre' + (arrows === 1 ? '' : 's') + '</i>';
  if (kids.length) {
    h += '<div class="kids' + (isRoot ? ' root' : '') + '">' + kids.map(function (ch) { return nodeHtml(ch, st, pid, depth + 1); }).join('') + '</div>';
  }
  if (hostMode && open) h += '<div class="slot" role="button" tabindex="0" aria-label="Colocar aquí bajo ' + esc(c.name) + '" data-uid="' + esc(nd.uid) + '">＋ flecha libre — CLIC o ENTER para colocar aquí</div>';
  h += '</div>';
  return h;
}

/* L12 / P1-083 - que ACCION tiene este Resource en juego, si alguna. Se lee de la
 * CARTA y no de `r.action`: `publicState` no proyecta ese campo, asi que leerlo de
 * ahi seria pedir algo que el estado publico no expone. 378 Suicide Squad imprime
 * 'Can be used to...' (accion de Resource) y 332 Orbital Mind Control Lasers imprime
 * su accion de Gadget (mode 'gadget_action'). Cualquier otra carta Resource no tiene
 * boton, que es exactamente lo que imprime ('no se puede usar hasta exponerlo' etc). */
function chipAct(r) {
  var rc = cardOf(r.cardId), md = rc && rc.effect && rc.effect.mode;
  if (md === 'suicide_squad') return 'resuse';
  if (md === 'gadget_action') return 'gadgetuse';
  if (md === 'boost_attack') return 'disasterboost';
  /* L23 - las 3 cartas que dan un bono a un ataque ya declarado: el boton es el
   * mismo generico de L13 (chipMini lo dibuja si chipAct devuelve algo). */
  if (md === 'atk_type_bonus' || md === 'any_destroy' || md === 'target_attrs') return 'attackbonus';
  /* L36 — recursos con accion propia (P1-167): el dispatcher de data-act abre
   * el menu de modos (cancelar / bono) y la eleccion de objetivo va por sel. */
  var kA36 = rc && rc.effect && rc.effect.kind;
  if (kA36 === 'bigfoot_cancel') return 'bfuse';
  if (kA36 === 'hallu_cancel') return 'halluse';
  if (kA36 === 'ness_cancel') return 'nessuse';
  if (kA36 === 'froggod_interfere') return 'froguse';
  /* L37 — recursos reactivos con boton propia. */
  if (kA36 === 'serum_link') return 'serumuse';
  if (kA36 === 'ark_note') return 'arkuse';
  return null;
}
function chipCard(r) { return cardOf(r.cardId); }
function chipMini(c, uid, act) {
  if (!c) return '';
  var label = 'Carta: ' + c.name;
  if (uid) {
    /* L12 / P1-083 - segundo boton: USAR LA ACCION del Resource. Se dibuja solo si el
     * motor ha registrado `action` en la entrada (378 Suicide Squad) o si la carta
     * imprime una accion de Gadget (332 Orbital Mind Control Lasers, que hasta L12
     * no tenia ningun boton y por eso era INJUGABLE aunque el motor la aceptara).
     * El `data-act` lo decide quien llama, no aqui: este boton es un boton generico. */
    var actBtn = act ? '<button type="button" class="cardChip act" data-act="' + esc(act) +
      '" data-uid="' + esc(uid) + '" aria-label="Usar la accion de ' + esc(c.name) +
      '" title="Usar la accion de ' + esc(c.name) + '">&#9654;</button>' : '';
    return actBtn + '<button type="button" class="cardChip" data-uid="' + esc(uid) + '" aria-label="' + esc(label) + '" title="' + esc(c.name) + '">' + imgTag(c, 'thumb sm') + '</button>';
    return actBtn + '<button type="button" class="cardChip" data-uid="' + esc(uid) + '" aria-label="' + esc(label) + '" title="' + esc(c.name) + '">' + imgTag(c, 'thumb sm') + '</button>';
  }
  return '<span class="cardChip" title="' + esc(c.name) + '">' + imgTag(c, 'thumb sm') + '</span>';
}

function attackPanel(st) {
  var A = st.attack;
  /* P1-016 — VENTANA DE REACCIÓN. Va ANTES de la guarda de `A`: un Instant Attack
     de Plot nunca abre `st.attack` (sólo lo abren los ataques de grupo), así que
     con la guarda primero esta barra no se dibujaría nunca y la partida se
     quedaría colgada sin ninguna acción posible. Los dados se pueden retrasar
     todo lo que la mesa quiera: la ventana oficial es "after the attempt is
     announced, but before the dice are rolled", y además está prohibido el
     speed-play, así que este botón es siempre correcto. */
  /* P1-024 — la barra de RODADERO. Distinta de la de P1-016: aqui los dados ya
     salieron, lo que esta pendiente es el EFECTO. Las cartas que pueden entrar son
     las 6 de rodadero, y despues hay que resolver. */
  var R = st.pendingRoll;
  if (R) {
    $('actionBtns').insertAdjacentHTML('afterbegin',
      '<div class="pendbar">' +
      '<b>🎲 ' + esc(R.label) + '</b> sacó <b>' + esc(R.roll) + '</b> sobre una fuerza de <b>' + esc(R.total) + '</b>' +
      (R.success ? ' <span class="good">(éxito provisional)</span>' : ' <span class="bad">(fallo provisional)</span>') +
      (R.reroll ? ' · <span class="bad">ya se.repeató por ' + esc(R.reroll.card) + (R.reroll.penalty ? ' a ' + R.reroll.penalty : '') + '</span>' : '') +
      (R.cancelled ? ' · <span class="bad">ANULADO por ' + esc(R.cancelled.card) + '</span>' : '') +
      (R.mods && R.mods.length
        ? ' · cambios: ' + R.mods.map(function (m) { return esc(m.card) + ' ' + m.from + '→' + m.to; }).join(', ')
        : '') +
      (R.responders && R.responders.length
        ? ' · pueden reaccionar: ' + R.responders.map(function (p) { return esc(p.cardName); }).join(', ')
        : ' · nadie puede reaccionar') +
      ' <button data-act="resolveroll" class="primary" title="Aplica el efecto del ataque con el rodadero actual. Si alguien tiene una carta de rodadero, juégala ANTES: hace falta este momento">' +
      'Aplicar el resultado</button></div>');
  }
  /* P1-027 — la barra de SUCESO. Tercera ventana y la más simple de las tres:
     no hay dados ni ataque, solo un suceso de carta (un robo de Plot, un descarte).
     Las cartas que pueden entrar son las 2, y el efecto se aplica al cerrar,
     no al jugar (por eso el botón dice "aplicar" y no "cerrar"). */
  var EV = st.pendingEvent;
  if (EV) {
    $('actionBtns').insertAdjacentHTML('afterbegin',
      '<div class="pendbar">' +
      '<b>⚡ ' + esc(EV.label || 'Suceso') + '</b>' +
      (EV.cardName ? ' — la Plot en disputa es <b>' + esc(EV.cardName) + '</b>' : '') +
      (EV.claimed ? ' · <span class="good">ya reclamada</span>' : '') +
      (EV.taken ? ' · <span class="good">ya robada del descarte</span>' : '') +
      (EV.responders && EV.responders.length
        ? ' · pueden reaccionar: ' + EV.responders.map(function (p) { return esc(p.cardName); }).join(', ')
        : ' · nadie puede reaccionar') +
' <button data-act="resolveevent" class="primary" title="Aplica lo que decidió la carta jugada. Si alguien tiene una carta de suceso, juégala ANTES: hace falta este momento">' +
      'Aplicar el resultado</button></div>');
  }
  /* L8b — la ventana de ELECCIÓN DE ROBO (233 Crystal Skull, 367 Shroud of Turin).
     Es la única de las cuatro ventanas en la que el efecto ES la decisión: el robo ya
     se aplazó y las cartas ya salieron del mazo, así que no hay nada que "aplicar"
     después. Por eso no hay botón de resolver: cada botón ES una respuesta, y el
     jugador elige (nunca se elige solo). Va al principio de attackPanel porque bloquea
     el turno: `E.endTurn` rechaza mientras siga abierta. Los índices son de SU mazo y
     el motor sólo se lo proyecta al dueño, así que aquí no hay que filtrar nada. */
  var DR = st.pendingDraw;
  if (DR) {
    var dh = '<b>🎴 ' + esc(DR.hook) + '</b> ';
    /* L29 — mode 'search' (232 Crop Circles): el mazo entero está en pantalla,
     * los índices SIGUEN dentro del mazo y se extraen por valor al resolver. La
     * elección se lleva en `cropPicks` (máx DR.max) y el botón resuelve. */
    if (DR.mode === 'search') {
      dh += 'mira su mazo entero y elige hasta <b>' + (DR.max || 1) + '</b>: ' +
        DR.cards.map(function (cd) {
          var on = cropPicks.indexOf(cd.idx) >= 0;
          return '<button data-act="cropPick" data-i="' + cd.idx + '" class="' + (on ? 'on' : '') + '" title="' + esc(cd.name) + '">' + esc(cd.name) + '</button>';
        }).join(' ') +
        ' <button data-act="cropResolve" class="primary">LLEVARSE la(s) elegida(s) y rebarajar ▶</button>';
    } else if (DR.mode === 'choose3') {
      dh += 'mira las 3 primeras cartas de su mazo y <b>quedáte con una</b>; las otras dos van ' +
        '<b>' + (drawRest === 'top' ? 'ENCIMA' : 'DEBAJO') + '</b>' +
        (DR.exchanged ? ' · <i>(venía de un canje ★→Plot)</i>' : '') + '. ' +
        DR.cards.map(function (cd, k) {
          return '<button data-act="drawpick" data-i="' + k + '" title="' + esc(cd.name) + '">' + esc(cd.name) + '</button>';
        }).join(' ') +
        ' <button data-act="drawresttop" class="' + (drawRest === 'top' ? 'on' : '') + '" title="Devuelve las otras dos cartas al TECHO del mazo">↥ resto arriba</button>' +
        ' <button data-act="drawrestbot" class="' + (drawRest === 'bottom' ? 'on' : '') + '" title="Devuelve las otras dos cartas al FONDO del mazo">↧ resto abajo</button>';
    } else {
      dh += 'mira la carta de la cima de su mazo' +
        (DR.exchanged ? ' <i>(venía de un canje ★→Plot)</i>' : '') + '. ' +
        '<button data-act="drawtake" data-v="top" title="Me quedo con la carta que veo">quedarse con la de CIMA</button>' +
        ' <button data-act="drawtake" data-v="bottom" title="Cambio por la del fondo del mazo sin mirarla">quedarse con la del FONDO (sin verla)</button>';
    }
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + dh + '</div>');
  }
  /* L26 · VENTANA DE ESPIONAJE. Abarca los cuatro kinds de `PEEK_KINDS` de L7 (303, 322,
   * 386, 242) y los tres de L26 (187, 266) — P1-151: hasta ahora el motor sabia abrirlas y
   * cerrarlas, pero la UI NO las pintaba ni tenia forma de cerrarlas, de modo que jugar 303,
   * 322, 386 o 242 desde el navegador dejaba la partida ATASCADA. Para 187 y 266 eso era
   * bloqueante, asi que se cierra la laguna de las cuatro a la vez.
   * No hay ningun boton "resolver": el efecto de estas cartas ES la decision que se toma
   * viendo las cartas, asi que —igual que `pendingDraw`, la unica de las ventanas
   * anteriores en la que el efecto es la decision— cada boton ES una respuesta. Quien es
   * el actor de cada respuesta lo decide `app.js` en `onResolvePeek`, porque en la etapa 1
   * del 266 quien elige es el RIVAL y no quien abrio la ventana. */
  var PK = st.pendingPeek;
  if (PK) {
    var ph = '<b>' + esc(PK.label) + '</b>';
    var nPj = PK.restCount || 0, cJx = 0, cDx = 0, nEx = 0, cSx = 0;
    if (PK.cancelledBy) {
      ph += '<br>La anul&oacute; ' + esc(PK.cancelledBy.card) + ' de ' + esc(PK.cancelledBy.by) +
            ': no ver&aacute;s ninguna de sus Plot.';
    } else if (PK.staged && PK.stage === 1) {
      /* 266 George the Janitor, etapa 1: "That rival must now pick one of his hidden Plot
       * cards". Quien elige es el rival. El dueno ve las mismas cartas porque la pantalla es
       * compartida: es un pacto de "no mires", no una barrera tecnica (LIMITACION). */
      ph += '<br>' + esc(PK.rivalName) + ' debe elegir UNA de sus ' + nPj + ' Plot ocultas.';
      for (cJx = 0; cJx < PK.cards.length; cJx++) {
        ph += ' <button data-act="peekjanitor" data-i="' + cJx +
              '" title="Obligarle a elegir esta Plot">' + esc(PK.cards[cJx].name) + '</button>';
      }
    } else if (PK.staged && PK.stage === 2) {
      /* Etapa 2: "Now you decide (without looking) whether he must expose that card, or
       * expose all his other hidden Plots." El motor ya no proyecta las cartas aqui. */
      ph += '<br>Sin mirar: ' + esc(PK.rivalName) + ' ya ha elegido una de sus ' + nPj +
            ' Plot ocultas. Ahora decide.';
      ph += ' <button data-act="peekblind" data-v="picked" class="primary"' +
            ' title="Que exponga solo la que ha elegido">que exponga la que ha elegido</button>';
      ph += ' <button data-act="peekblind" data-v="rest"' +
            ' title="Que exponga todas las demas">que exponga las OTRAS</button>';
    } else if (PK.discardable) {
      /* 187 Agent in Place: "You may look at all his hidden Plot cards, and pick one for him
       * to discard!" — uno por boton, con el indice de carta y no la posicion, porque el
       * motor exige que sea una de las que vio. */
      ph += '<br>Elige UNA de las ' + nPj + ' Plot ocultas de ' + esc(PK.rivalName) +
            ' para que la descarte.';
      for (cDx = 0; cDx < PK.cards.length; cDx++) {
        ph += ' <button data-act="peekdiscard" data-i="' + PK.cards[cDx].idx +
              '" title="Hacer que descarte esta Plot">' + esc(PK.cards[cDx].name) + '</button>';
      }
    } else if (PK.kind === 'peek_expose') {
      /* 322 Mutual Betrayal: "expose any or all of them, as long as you also expose an equal
       * number of your own Plots". El motor acota el numero pedido a lo que tengas propio sin
       * exponer, asi que el boton no promete una cantidad que luego no se cumpla. */
      ph += '<br>Cu&aacute;ntas de sus ' + nPj +
            ' Plot ocultas expones, y otras tantas tuyas.';
      for (nEx = 1; nEx <= nPj; nEx++) {
        ph += ' <button data-act="peekexposeeq" data-v="' + nEx + '" title="Exponer ' + nEx +
              ' suyas y otras ' + nEx + ' tuyas">' + nEx + '</button>';
      }
    } else {
      /* 303 Logic Bomb ("choose one to take for yourself") y 386 The Auditor from Hell
       * ("choose one to take for yourself, or expose them all!"). */
      if (PK.kind === 'peek_rob') ph += '<br>Qued&aacute;tela con una, o exp&oacute;nelas todas.';
      for (cSx = 0; cSx < PK.cards.length; cSx++) {
        ph += ' <button data-act="peeksteal" data-i="' + PK.cards[cSx].idx +
              '" title="Quedarme con esta Plot">' + esc(PK.cards[cSx].name) + '</button>';
      }
      if (PK.kind === 'peek_rob') {
        ph += ' <button data-act="peekexposeall"' +
              ' title="Exponerlas todas en vez de robar una">exponer TODAS</button>';
      }
    }
    /* El 242 Double-Cross se juega desde la mano (no es una decision de esta ventana), asi
     * que aqui solo se avisa de que hay alguien que puede anularla. */
    if (PK.responders && PK.responders.length) {
      ph += '<br><small>' + esc(PK.responders[0].cardName) + ' de ' +
            esc(PK.responders[0].name) + ' puede anularla si lo juegas ahora.</small>';
    }
    if (!PK.cancelledBy && !(PK.staged && PK.stage === 1)) {
      /* "you MAY" (DECLARACION 5): el motor no puede obligar a decidir, asi que siempre hay
       * salida. En la etapa 1 del 266 NO se ofrece, porque el impreso si obliga
       * ("must now pick"); ahi el unico camino es elegir una. */
      ph += ' <button data-act="peeknone"' +
            ' title="No hacer nada con lo que has visto">nada</button>';
    }
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + ph + '</div>');
  }
  /* L8c — 405 Unlucky 13: ventana de COMIENZO DE TURNO. A diferencia de las otras
   * ventanas, aqui el efecto ES la decision: jugar la carta o dejar pasar. El motor
   * solo la abre si un HUMANO distinto del jugador del turno tiene 405 en mano, y
   * bloquea el turno hasta que se resuelva (E.endTurn y maybeRunAI/afterAdvance la
   * respetan). El objetivo no se elige a mano: es el jugador cuyo turno va a
   * empezar. La mano propia ya esta proyectada, asi que el boton se decide aqui
   * buscando la 405 en las manos humanas. */
  var TS = st.pendingTurnStart;
  if (TS) {
    /* L14 (P1-095/P1-098) — la ventana de comienzo de turno ya ofrecia 405 Unlucky
     * 13; ahora ofrece TAMBIEN 364 Seize the Time!, que comparte el timing ("Play
     * this card at the beginning of any other players turn") pero NO el objetivo:
     * las dos apuntan al jugador cuyo turno va a empezar, asi que ninguna tiene
     * un objetivo de carta que elegir. Se buscan POR ID DE CARTA (unlucky13 /
     * seizethetime) y no por indice, porque el indice de mano no es estable entre
     * el render que pinto el panel y el click: el motor puede haber robado o
     * descartado algo entre medias. Para cada carta encontrada se ofrece un boton
     * propio con data-i (indice) y data-c (id), y el motor es quien valida si el
     * jugador que la juega es el dueno y si la carta es legal en la ventana. */
    var tsCards = [{ id: 'unlucky13', label: 'Unlucky 13', tip: 'Requiere la accion de un grupo Magic' },
                   { id: 'seizethetime', label: 'Seize the Time!', tip: 'Roba el turno de ' + esc(TS.forName) + ' hasta que termine' },
                   /* L31 — 366 Senate Investigating Committee comparte el mismo timing
                      ("Play this card at the beginning of any other player's turn");
                      el motor valida el grupo Government P5+ y el caso Discordian. */
                   { id: 'senateinvestigatingcommittee', label: 'Senate Investigating Committee', tip: 'Requiere la accion de un grupo Government con Poder 5+: el rival solo puede robar cartas y colocar Action tokens este turno' }];
    var tsHtml = '<b>⏳ Comienzo del turno de ' + esc(TS.forName) + '</b>: los rivales pueden reaccionar. ';
    for (var tsC = 0; tsC < tsCards.length; tsC++) {
      for (var tsQ = 0; tsQ < st.players.length; tsQ++) {
        if (!st.players[tsQ].human || tsQ === TS.forPid) continue;
        var tsHand = st.players[tsQ].hand || [];
        for (var tsR = 0; tsR < tsHand.length; tsR++) {
          if (C.cards[tsHand[tsR]] && C.cards[tsHand[tsR]].id === tsCards[tsC].id) {
            tsHtml += '<button data-act="turnstartplay" data-i="' + tsHand[tsR] + '" data-c="' + tsCards[tsC].id +
              '" title="' + tsCards[tsC].tip + '">Jugar ' + tsCards[tsC].label + '</button> ';
            break;
          }
        }
      }
    }
    tsHtml += '<button data-act="turnstartpass" title="Dejar comenzar el turno sin reaccionar">Pasar</button>';
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + tsHtml + '</div>');
  }
/* L9 — 332 Orbital Mind Control Lasers: ACCION DE GADGET. A diferencia de las
   * ventanas de reaction, aqui NO hay una carta que jugar: la ventana se abre
   * porque el recurso ya esta en juego y su ACCION es lo que se gasta. El jugador
   * elige el grupo objetivo, la operacion (anadir / quitar / invertir) y la
   * alineacion; el motor (E.resolveAlignEdit) valida todo y caduca el cambio al
   * final del turno ("the change lasts only for the rest of the current turn").
   * Los grupos se ofrecen como botones aqui mismo, sin pasar por `sel`/`route`:
   * la ventana ya esta abierta en el motor y solo falta elegir destino, asi que
   * un sub-menu de dos pasos (grupo -> aplicar) es mas simple que un tercer modo
   * de seleccion. Las alineaciones vienen de publicState().canonAlignments, la
   * MISMA lista que valida el motor (engine.js CANON_ALIGNMENTS): duplicarla aqui
   * seria una fuente de deriva. */
  var AE = st.pendingAlignEdit;
  if (AE && st.currentPid === AE.byPid) {
    var aeOp = '<select id="aeOp">' +
      '<option value="remove">Quitar alineación</option>' +
      '<option value="add">Añadir alineación</option>' +
      '<option value="invert">Invertir (add ⇄ remove)</option>' +
      '</select>';
    var aeAl = '<select id="aeAlign"><option value="">— alineación —</option>' +
      (st.canonAlignments || []).map(function (a) { return '<option value="' + a + '">' + esc(a) + '</option>'; }).join('') +
      '</select>';
    var aeHead = '<b>🔬 Acción de Gadget</b>: elige un grupo, la operación y la alineación. ' +
      '<span class="hint">El cambio dura solo hasta el final de este turno</span><br>' +
      aeOp + ' ' + aeAl + ' ';
    /* grupo ya elegido -> aplicar; si no, offercer los grupos en juego */
    var aeSelUid = (sel && sel.mode === 'alignEdit') ? sel.data.targetUid : null;
    var aeHtml = aeHead;
    if (aeSelUid) {
      var aeName = 'ese grupo';
      (function aeWalk(n) {
        if (n.uid === aeSelUid && C.cards[n.cardId]) aeName = C.cards[n.cardId].name;
        (n.children || []).forEach(aeWalk);
      })(st.players[0] && st.players[0].structure);
      aeHtml += '<span class="hint">Objetivo: <b>' + esc(aeName) + '</b></span> ' +
        '<button data-act="aligneditapply" class="primary" title="Aplicar el cambio">APLICAR ▶</button> ' +
        '<button data-act="aligneditcancel" title="Elegir otro grupo">← otro grupo</button>';
    } else {
      var aeGroups = 0;
      st.players.forEach(function (p) {
        (function aeW(n) {
          if (C.cards[n.cardId] && C.cards[n.cardId].type === 'group') {
            aeGroups++;
            aeHtml += '<button data-act="aligneditpick" data-uid="' + n.uid + '" title="Elegir este grupo como objetivo">' +
              esc(C.cards[n.cardId].name) + '</button> ';
          }
          (n.children || []).forEach(aeW);
        })(p.structure);
      });
      if (!aeGroups) aeHtml += '<span class="bad">No hay ningún grupo en juego.</span>';
    }
    aeHtml += '<button data-act="aligneditpass" title="No usar la acción del Gadget">Pasar</button>';
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + aeHtml + '</div>');
  }

  /* L31 — Let's You and Him Fight. La ventana queda abierta hasta que el
   * instigador elige qué carta pierde el rival. Se muestra si el instigador es
   * humano ("Play this card at any time": sin gate currentPid, igual que la de
   * espionaje). Cada botón ES la decisión completa, sin paso 2. */
  var LF = st.pendingLyhf;
  if (LF && st.players[LF.byPid] && st.players[LF.byPid].human) {
    var lfHtml = '<b>⚔ Let\'s You and Him Fight</b>: ' + esc(LF.rivalName || 'el rival') +
      ' pierde una carta; la otra vuelve a su mano. ';
    (LF.cards || []).forEach(function (cd, q) {
      lfHtml += '<button data-act="lyhfpick" data-v="' + q + '" title="El rival descarta esta">' +
        esc(cd.name) + ' (' + esc(cd.type) + ')</button> ';
    });
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + lfHtml + '</div>');
  }

  /* L34 — Read My Lips y Death Mask: decisiones tras los dados. Read My Lips la
   * cierra el DEFENSOR (byPid) si la carta sigue en su mano; Death Mask el dueno
   * del mask elegible (byPid). Ambas se muestran solo si el decisor es humano. */
  var LP = st.pendingLips;
  if (LP && st.players[LP.byPid] && st.players[LP.byPid].human) {
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar"><b>⚔ Read My Lips</b>: el ataque de ' +
      esc(LP.attackerName || 'el rival') + ' contra ' + esc(LP.targetName || 'tu Personality') + ' fue exitoso. ' +
      '<button data-act="lipsuse" title="The attack becomes a failure">Usar la carta</button> ' +
      '<button data-act="lipspass" title="El ataque se aplica">Dejar pasar</button></div>');
  }
  var MK = st.pendingMask;
  if (MK && st.players[MK.byPid] && st.players[MK.byPid].human) {
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar"><b>⚔ Death Mask</b>: tu grupo Magic puede entrar (' +
      (MK.side === 'att' ? '+' : '-') + (MK.pw || 0) + ' sobre el total ' + (MK.total || 0) + '). ' +
      '<button data-act="maskjoin" title="Gasta la accion del grupo Magic; si su Poder cambia el resultado, cambia">Unir grupo</button> ' +
      '<button data-act="maskpass" title="El resultado queda como estaba">No entrar</button></div>');
  }
  /* L37 — Cover-Up y Ark of the Covenant: ventanas de decision del dueno. */
  var CV = st.pendingCoverup;
  if (CV && st.players[CV.byPid] && st.players[CV.byPid].human) {
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar"><b>🛡 Cover-Up</b>: el ataque de ' +
      esc(CV.attackerName || 'el rival') + ' contra tu Secret ' + esc(CV.targetName || '') + ' fue exitoso. ' +
      '<button data-act="coverupuse" title="That attack becomes a failure">Usar la carta</button> ' +
      '<button data-act="coveruppass" title="El ataque se aplica">Dejar pasar</button></div>');
  }
  var AK = st.arkPenalty;
  if (AK && st.players[AK.pid] && st.players[AK.pid].human) {
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar"><b>📜 Ark of the Covenant</b>: tu Illuminati destruyo el grupo de la nota — elige un grupo TUYO para perder. ' +
      '<button data-act="arkpen" title="Clic y luego el grupo a perder">Elegir grupo a perder</button></div>');
  }

  /* L31 — Fraternal Orders. "By spending this group's action, you may draw
   * another Group card at any time": primera acción de grupo con botonera
   * propia. Se ofrece cuando el jugador del turno es humano y el nodo tiene
   * fichas; el motor valida el resto (nodo propio, kind, mazos). */
  var frO = st.players[st.currentPid];
  if (frO && frO.human) {
    (function frWalk(n) {
      var cfr = C.cards[n.cardId];
      if (cfr && cfr.effect && cfr.effect.kind === 'fraternal_draw' &&
          (n.tokens || 0) >= 1 && !n.devastated) {
        $('actionBtns').insertAdjacentHTML('afterbegin',
          '<div class="pendbar"><button data-act="fraternaldraw" data-uid="' + n.uid +
          '" title="Gasta la acción del grupo y roba una carta de Grupo">' +
          esc(cfr.name) + ': robar Grupo (' + n.tokens + ' ficha' + (n.tokens === 1 ? '' : 's') + ')</button></div>');
      }
      (n.children || []).forEach(frWalk);
    })(frO.structure);
  }

  /* L32 — Center for Weird Studies (Resource). La habilidad necesita dos
   * elecciones (grupo objetivo + Plot a descartar): se ofrece un boton que
   * usa el nodo SELECCIONADO por el jugador y el primer Plot de su mano; el
   * motor valida "already used its action" y el descarte. CB.onCwsRefuel(). */
  var cwsO = st.players[st.currentPid];
  if (cwsO && cwsO.human && (cwsO.resources || []).some(function (r) {
    var ccw = C.cards[r.cardId];
    return ccw && ccw.effect && ccw.effect.kind === 'weird_refuel';
  })) {
    $('actionBtns').insertAdjacentHTML('afterbegin',
      '<div class="pendbar"><button data-act="cwsrefuel" title="Selecciona primero un grupo tuyo que ya haya usado su accion; descarta la primera Plot de tu mano">' +
      'Center for Weird Studies: recargar accion (1 vez/turno)</button></div>');
  }

  /* L46 - acciones de GRUPO del humano: un boton por grupo con group_action y ficha.
     L69 - tambien las combo_bonus con `ga` (Red Cross, CDC, Boy Sprouts...): el
     motor las acepta desde L64 (Fidel Castro), pero la UI solo miraba
     kind==='group_action', asi que esas acciones no tenian boton. */
  (function () {
    var curH = st.players[st.currentPid];
    if (!curH || !curH.human) return;
    (function gaW(gn) {
      if (gn.cardId != null) {
        var gc = C.cards[gn.cardId];
        var hasGa = gc && gc.effect && (gc.effect.kind === 'group_action' ||
          (gc.effect.kind === 'combo_bonus' && gc.effect.ga));
        if (hasGa && (gn.tokens || 0) >= 1) {
          $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar"><button data-act="ga" data-uid="' + gn.uid + '">' + esc(gc.name) + ': usar accion</button></div>');
        }
      }
      (gn.children || []).forEach(gaW);
    })(curH.structure);
  })();

  /* L12 / P1-083 - 378 Suicide Squad. El jugador elige el Resource del rival que
   * va a destruir: el motor NUNCA lo autoelige (DoD 6, y el mismo criterio con el
   * que se escribio la ventana de 332). Se listan uno por uno los Resources de los
   * RIVALES; los propios no aparecen porque el impreso dice 'belonging to a rival'.
   * Se pinta como pendbar igual que la de 332: los controles de una familia de
   * mecanica no se mezclan con los de otra (regla 6 de plan.md). */
  var RD = st.pendingResDestroy;
  if (RD && st.currentPid === RD.byPid) {
    var rdCards = [];
    for (var rk = 0; rk < st.players.length; rk++) {
      if (rk === st.currentPid) continue;
      var rl = st.players[rk].resources || [];
      for (var rj = 0; rj < rl.length; rj++) {
        var rc2 = cardOf(rl[rj].cardId);
        if (!rc2) continue;
        rdCards.push({ uid: rl[rj].uid, name: rc2.name, who: st.players[rk].name });
      }
    }
    var rdUid = (sel && sel.mode === 'resDestroy') ? sel.data.resUid : null;
    var rdName = '';
    for (var rm = 0; rm < rdCards.length; rm++) if (rdCards[rm].uid === rdUid) rdName = rdCards[rm].name;
    var rdHtml = '<b>Soldiers suicidas</b>: elige el Resource del rival que va a destruir. ' +
      '<span class="hint">Se tira un dado: 1 sobrevives, 2-5 caeis las dos, 6 sobrevive el rival</span><br>';
    if (rdUid) {
      rdHtml += '<b>Objetivo:</b> ' + esc(rdName) + ' <button data-act="resdestroyapply" title="Tirar el dado">Tirar el dado</button> ' +
        '<button data-act="resdestroycancel">&#8592; otro Resource</button> ';
    } else if (rdCards.length) {
      rdHtml += rdCards.map(function (x) {
        return '<button data-act="resdestroypick" data-uid="' + esc(x.uid) + '" title="' + esc(x.who) + '">' + esc(x.name) + '</button> ';
      }).join('');
    } else {
      rdHtml += '<span class="bad">Ningun rival tiene Resources en juego.</span> ';
    }
    rdHtml += '<button data-act="resdestroypass" title="No usar la accion">Pasar</button>';
    $('actionBtns').insertAdjacentHTML('afterbegin', '<div class="pendbar">' + rdHtml + '</div>');
  }
  var P = st.pendingAttack;
  if (P) {
    $('actionBtns').insertAdjacentHTML('afterbegin',
      '<div class="pendbar">' +
      '<b>⚔ ' + esc(P.cardName) + '</b> anunciado contra <b>' + esc(P.targetName) + '</b>' +
      (P.cancelled ? ' — <span class="bad">YA CANCELADO por ' + esc(P.cancelled.cardName || '') + '</span>' : '') +
      ' <button data-act="resolvepending" class="primary" title="Tira los dados. Si alguien tiene un Bodyguard o un Talisman, juégala ANTES: hace falta este momento">' +
      '🎲 RESOLVER EL INSTANT ATTACK ▶</button></div>');
  }
  if (!A || A.resolved) return;
  var me = st.players[st.currentPid];
  var attCard = null;
  function findC(uid) {
    for (var i = 0; i < st.players.length; i++) {
      var f = null;
      (function walk(n) { if (n.uid === uid) f = n; else (n.children || []).forEach(walk); })(st.players[i].structure);
      if (f) return cardOf(f.cardId);
    }
    return null;
  }
  var ac = findC(A.attackerUid);
  var tc = A.targetUid ? findC(A.targetUid) : (A.handTarget ? cardOf(A.handTarget.idx) : (A.neutralTarget ? neutralCard(st, A.neutralTarget) : null));
  var html = '<div id="atkBar">⚔ <b>' + esc(me ? me.name : '') + '</b>: ' + esc(ac ? ac.name : '?') + ' → <b>' +
    (A.type === 'control' ? 'CONTROLAR' : 'DESTRUIR') + '</b> ' + esc(tc ? tc.name : '?') +
    (A.privilege ? ' <i class="b par">PRIVILEGED</i>' : '');
  if (A.aids.length) html += ' | Ayudan: ' + A.aids.map(function (a) { return esc(a.name) + '+P' + a.power; }).join(', ');
  if (A.opposes.length) html += ' | Se oponen: ' + A.opposes.map(function (a) { return esc(a.name) + '−P' + a.power; }).join(', ');
  html += ' ';
  if (CB) {
    var hp = -1;
    for (var i = 0; i < st.players.length; i++) if (st.players[i].human) { hp = i; break; }
    if (hp >= 0) {
      var isDefender = A.targetPid === hp;
      /* P2-R6: la regla oficial permite gastar VARIAS fichas del defensor
         (Power 2×, luego 3×, 4×...). El boton se mantiene mientras queden
         fichas del grupo objetivo. */
      var dTok = 0;
      if (isDefender && A.targetUid) {
        (function walkDT(n) { if (n.uid === A.targetUid) dTok = n.tokens | 0; (n.children || []).forEach(walkDT); })(st.players[hp].structure);
      }
      if (isDefender && dTok > 0) html += '<button data-act="selfdef" title="Tu grupo defensor gasta una ficha: su Power cuenta DOBLE para resistir el golpe (con más fichas, otro múltiplo)">🛡 ' + (A.selfDefended ? 'Gasta otra ficha' : 'Defiende tu grupo (Power ×2)') + '</button>';
      if (A.pid !== hp && !supportedBy(st, hp)) html += '<button data-act="aid" title="Uno de tus grupos suma su Power al atacante">🤝 Ayudar (+Power)</button>' +
        '<button data-act="oppose" title="Uno de tus grupos resta su Power al atacante">✋ Oponerse (−Power)</button>';
      if (A.pid === hp || isDefender) html += '<button data-act="resolve" class="primary" title="Tira dos dados: si sale ≤ la fuerza del ataque, tiene éxito">🎲 RESOLVER ▶</button>';
      /* P1-026 — botón del ataque PRIVILEGIADO. Solo al atacante, y solo antes de
         que nadie participe: si se admitiera después, el que ya había puesto su
         ficha vería cobrado su participación sin previo aviso. Que la facción
         tenga o no ese poder lo decide el motor (E.togglePrivilege), que además
         lleva la cuenta de "1 vez por turno"; el botón se ofrece siempre para no
         tener que duplicar en la UI la tabla de poderes de las 18 facciones. */
      if (A.pid === hp && !A.privilege && !A.aids.length && !A.opposes.length)
        html += '<button data-act="privilege" title="' +
          ((st.players[hp].privilegedUsed || 0) >= 1 ? 'Ya has usado tu ataque privilegiado este turno' :
            'El ataque queda privilegiado: solo tú y el defensor podréis participar. Nadie podrá ayudar ni oponerse') +
          '">🛡 ATAQUE PRIVILEGIADO</button>';
    }
  }
  /* Previsualizacion de combate: fuerza actual y % real de exito en 2d6 con la
     regla oficial (11 y 12 fallan siempre; <2 auto-fallo). El desglose va en title. */
  try {
    var detPv = (window.Engine && window.Engine.previewStrength) ? window.Engine.previewStrength() : null;
    if (detPv && typeof detPv.total === 'number') {
      html += ' <span class="atkprob" title="' + esc((detPv.notes || []).join(' \u00B7 ')) + '">Fuerza <b>' + detPv.total +
        '</b> \u00B7 <b>' + winChancePct(detPv.total) + '%</b> de exito</span>';
    }
  } catch (ePv) {}
  html += '</div>';
  $('actionBtns').insertAdjacentHTML('afterbegin', html);
}
function winChancePct(strength) {
  var s = Math.floor(Number(strength));
  if (!isFinite(s) || s < 2) return 0;
  var W = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 5, 9: 4, 10: 3 };
  var sum = 0, top = Math.min(10, s);
  for (var t = 2; t <= top; t++) sum += W[t] || 0;
  return Math.round(sum / 36 * 100);
}
function turnStepsHtml(cur) {
  if (!cur) return '';
  var done1 = !!(cur.drewPlot || cur.drewGroup);
  var done2 = !!cur.autoUsed;
  var step = !done1 ? 0 : (!done2 ? 1 : 2);
  var labels = [['1 Robar', done1], ['2 Takeover', done2], ['3 Acciones', false], ['4 Extras', false], ['5 Fin', false]];
  var h = '<span class="turnsteps" aria-label="Pasos del turno">';
  for (var i = 0; i < labels.length; i++) {
    var cls = labels[i][1] ? 'done' : (i === step ? 'now' : '');
    h += '<span class="ts ' + cls + '">' + labels[i][0] + '</span>';
  }
  return h + '</span>';
}
function neutralCard(st, uid) {
  var n = st.neutralArea.filter(function (x) { return x.uid === uid; })[0];
  return n ? cardOf(n.cardId) : null;
}
function supportedBy(st, pid) {
  var A = st.attack;
  return A.aids.concat(A.opposes).some(function (s) {
    for (var i = 0; i < st.players.length; i++) {
      var hit = false;
      (function walk(n) { if (n.uid === s.uid) hit = true; else (n.children || []).forEach(walk); })(st.players[i].structure);
      if (hit) return i === pid;
    }
    return false;
  });
}

/* ---------- HAND + ACTIONS ---------- */
function handBar(st) {
  var cur = st.players[st.currentPid];
  /* Fase 3: durante el turno de la IA, si hay ventana de rodadero/suceso con
     respondedor humano, se le muestra SU mano para que reaccione (Bribery,
     Computer Virus, embezzlement...). Sin esto la ventana queda abierta pero
     el humano no ve cartas: no puede hacer nada. `reactor` es el primer
     respondedor humano que aun sostiene su carta habilitada. */
  var reactor = null;
  var winH = st.pendingRoll || st.pendingEvent;
  if (winH && winH.responders) {
    for (var ri = 0; ri < winH.responders.length; ri++) {
      var rq = st.players[winH.responders[ri].pid];
      if (rq && rq.human && rq.hand.indexOf(winH.responders[ri].cardIdx) >= 0) { reactor = rq; break; }
    }
  }
  var showHand = (cur && cur.human && st.phase === 'main' && (!st.attack || st.attack.pid === st.currentPid)) ||
                 (!!reactor && st.phase !== 'setup' && st.phase !== 'gameover');
  var html = '';
  if (!showHand) {
    html = '<span class="muted">' + (cur && !cur.human && !reactor ? 'Turno de la IA…' : (st.attack ? 'Ataque en curso — resuélvelo' : 'Esperando…')) + '</span>';
    $('handCards').innerHTML = html;
    buildBtns(st, false);
    return;
  }
  var owner = reactor || cur;
  var idxs = owner.hand.slice();
  if (handSort === 'type') idxs.sort(function (a, b) {
    var t = function (i) { var k = cardOf(i).type; return k === 'group' ? 0 : k === 'resource' ? 1 : 2; };
    return t(a) - t(b) || a - b;
  });
  else if (handSort === 'power') idxs.sort(function (a, b) {
    var p = function (i) { var c = cardOf(i); return ((c.power != null ? c.power : -1) * 100 + (c.resistance != null ? c.resistance : -1)); };
    return p(b) - p(a) || a - b;
  });
  $('handCards').innerHTML = idxs.map(function (ix) {
    var c = cardOf(ix);
    return '<button type="button" class="handCard' + (sel.data.handIdx === ix ? ' picked' : '') + '" data-idx="' + ix + '" aria-pressed="' + (sel.data.handIdx === ix ? 'true' : 'false') + '" aria-label="' + esc(c.name) + ', ' + esc(c.type) + ', Poder ' + (c.power == null ? 'desconocido' : c.power) + ', Resistencia ' + (c.resistance == null ? 'desconocida' : c.resistance) + '" title="' + esc(c.name) +
      '\nP:' + c.power + ' R:' + c.resistance + '\n' + esc((c.alignments || []).join(', ')) + '">' +
      /* P1-072 (M4 del plan_mano_mtga.md): la miniatura va LIMPIA, como en Arena. El
       * nombre salia en un <small> debajo de la imagen: a 112px de ancho era ilegible y
       * solo anadia ruido. El nombre real sigue en el title, en el aria-label (lectores
       * de pantalla) y en la capa de lectura #cardPeek (M2). Por eso el <small> se quita
       * del DOM en vez de esconderse con CSS: un nodo oculto sigue pagando su coste de
       * layout y, si alguien lo muestra desde las herramientas, la fila vuelve a crecer. */
      imgTag(c, 'thumb') + '</button>';
  }).join('');
  /* Fase 3: con `reactor`, la mano es de reaccion, no de turno propio — los
     botones de orden (robar/takeover/atacar) quedan deshabilitados. */
  buildBtns(st, !reactor);
}

function buildBtns(st, myMain) {
  var b = [];
  if (myMain) {
    var me = st.players[st.currentPid];
    b.push('<span class="bgrp"><b class="lbl">1 · ROBAR</b>');
    var extraDraw = !!me.nephewsExtra;
    var plotBlocked = me.drewPlot && !extraDraw;
    b.push('<button data-act="drawplot" class="' + (plotBlocked ? '' : 'pulse') + '"' +
      (plotBlocked ? ' disabled title="Ya robaste tu Plot de este turno"' : ' title="PASO 1 - Roba tu carta de Plot"') + '>' + ico('draw') + ' Robar PLOT' + (me.drewPlot && extraDraw ? ' (extra)' : '') + '</button>');
    var groupBlocked = me.drewGroup && !extraDraw;
    b.push('<button data-act="drawgroup"' +
      (groupBlocked ? ' disabled title="Ya robaste tu Grupo de este turno"' : ' title="PASO 2 - Roba tu carta de Grupo"') + '>' + ico('group') + ' Robar GRUPO' + (me.drewGroup && extraDraw ? ' (extra)' : '') + '</button>');
    b.push('</span><span class="bgrp"><b class="lbl">2 · COLOCAR GRATIS</b>');
    b.push('<button data-act="takeover" class="' + (me.autoUsed ? '' : 'pulse big') + '"' +
      (me.autoUsed ? ' disabled title="Ya usaste el takeover automatico de este turno"' : ' title="PASO CLAVE - coloca un grupo o recurso de tu mano en tu estructura, gratis y sin dados"') + '>' + ico('takeover') + ' Takeover</button>');
    b.push('</span>');
    b.push('<span class="bgrp"><b class="lbl">3 · ACCIONES (gastan ●)</b>');
    b.push('<button data-act="attackctl" title="ROBAR un grupo enemigo para ti con todos sus titeres: atacante cian, objetivo rojo, luego RESOLVER">' + ico('target') + ' CONTROLAR</button>');
    b.push('<button data-act="attackdst" title="ELIMINAR un grupo enemigo para siempre: sus titeres vuelven a la mano del dueno">' + ico('destroy') + ' DESTRUIR</button>');
    b.push('<button data-act="move" title="Mueve un grupo tuyo a otra flecha de tu estructura (cuesta su token)">' + ico('move') + ' Mover</button>');
    b.push('<button data-act="resource" title="Coloca una carta RECURSO junto a tu Illuminati (1 estrella, max 1 por turno)">' + ico('resource') + ' Recurso</button>');
    b.push('</span>');
    if (me.illumTokens > 0) {
      b.push('<span class="bgrp"><b class="lbl">4 · EXTRAS (★)</b>');
      b.push('<button data-act="exchange" title="Gasta 1 estrella Illuminati: roba 1 Plot extra">' + ico('star') + '→Plot</button>');
      b.push('<button data-act="extra" title="Gasta 1 estrella: roba 1 Grupo extra (1 por turno)">' + ico('star') + '→Grupo</button>');
      b.push('</span>');
    }
    /* P1-072 (M4 del plan_mano_mtga.md) — la barra de la mano es MINIMALISTA:
       * (a) los tres botones de orden se quedan en el icono y el texto pasa a title +
       *     aria-label (antes ocupaban media columna de 330px con "Tablero/Tipo/Poder");
       * (b) el numero de cartas se imprime DENTRO de la etiqueta "MANO", no dentro de
       *     #handCards. Motivo tecnico: la REGLA DE ORO de #handBar (ver style.css) es
       *     que su topologia no dependa del contenido; un contador dentro de la fila
       *     haria que cada carta robada o jugada re-acomodara la fila entera. La columna
       *     de #actionBtns es de ancho fijo, asi que ahi el cambio no mueve una pixel. */
    var hs = [['table', ico('hand'), 'Tablero'], ['type', ico('type'), 'Tipo'], ['power', ico('bolt'), 'Poder']];
    b.push('<span class="bgrp hsortbar"><b class="lbl">' + ico('hand') + ' MANO <span class="rowcount">' +
      (me.hand ? me.hand.length : 0) + '</b></span></b>' +
      hs.map(function (o) {
        return '<button data-act="hsort" data-v="' + o[0] + '" title="Ordenar la mano por ' + o[2] +
          '" aria-label="Ordenar la mano por ' + o[2] + '" class="' +
          (handSort === o[0] ? 'on' : '') + '">' + o[1] + '</button>';
      }).join('') +
      '</span>');
    b.push('<button data-act="endturn" class="primary endturn' + (me.autoUsed ? '' : ' pulse') + '" title="PASO FINAL - termina tu turno y pasa al siguiente jugador">5 · Terminar turno ' + ico('end') + '</button>');
  } else {
    b.push('<div class="aiwait">' + ico('wait') + ' <b>TURNO DE LA IA...</b> esta tramando. Observa el registro</div>');
  }
  if (sel.mode) b.push('<button data-act="cancel" class="danger" title="Cancela la seleccion actual">' + ico('cancel') + ' Cancelar</button>');
  $('actionBtns').innerHTML = b.join('');
}


/* ---------- INIT / EXPORT ---------- */
/* hint + máquina de selección + flujos (reconstrucción) */
function hint() {
  var st = curState; if (!st) return;
  var cur = st.players[st.currentPid];
  var selT = {
    takeoverHost: '🎯 Haz CLIC en un grupo con borde VERDE, en tu ILLUMINATI, o en el recuadro «＋ flecha libre» para colocar tu carta ahí.',
    attacker: '🎯 Haz CLIC en TU grupo atacante resaltado en CIAN (debe tener ● Action token).',
    pickMover: '🎯 Haz CLIC en el grupo tuyo que quieres MOVER (resaltado en cian, necesita ● token).',
    target: (sel.data && sel.data.type === 'destroy')
      ? '🎯 Haz CLIC en el grupo enemigo con borde ROJO que quieres DESTRUIR.'
      : '🎯 Haz CLIC en el grupo a CONTROLAR (borde rojo): rival, área neutral… o elige una carta de TU mano.',
    moveTo: '🎯 Haz CLIC en el nuevo anfitrión dentro de tu estructura.',
    plotTarget: '🎯 Haz CLIC en el grupo objetivo de este Plot.',
    /* L69 - Relief: el Place devastado se ELIGE (nunca se autoelige). */
    reliefTarget: '🩹 Haz CLIC en el Place DEVASTADO (borde rojo) que recibe el Relief. Tu grupo gasta su ● token.',
    handPick: '👆 Ahora haz CLIC en una carta de GRUPO o RECURSO de tu mano (abajo).',
    aid: '🎯 Haz CLIC en uno de tus grupos con ● para AYUDAR (+su Power al ataque).',
    oppose: '🎯 Haz CLIC en uno de tus grupos con ● para OPONERTE (−su Power al ataque).'
  };
  var msg;
  if (st.attack && !st.attack.resolved) {
    var A = st.attack, hpid = -1;
    for (var q = 0; q < st.players.length; q++) if (st.players[q].human) { hpid = q; break; }
    msg = (A.pid === hpid)
      ? '🎲 Tu ataque está montado y se ve en la barra amarilla. Cuando quieras, pulsa 🎲 RESOLVER para tirar los dados.'
      : '🎲 La IA lanzó un ataque' + (A.targetPid === hpid ? ' CONTRA UN GRUPO TUYO — puedes 🛡 defenderlo' : '') + '. Reacciona con los botones de la barra amarilla… o simplemente pulsa 🎲 RESOLVER.';
  } else if (cur && !cur.human) {
    msg = '⏳ La IA está jugando su turno…';
  } else if (sel.mode) {
    msg = selT[sel.mode] || '';
  } else if (cur && !cur.autoUsed) {
    msg = '🎁 PASO CLAVE del turno: pulsa el botón Takeover (parpadea) → elige carta → colócala en un anillo verde. Es GRATIS y sin dados.';
  } else {
    msg = 'Turno libre: ataca ⚔, juega Plots (haz clic o Enter en tu mano) o pasa turno. Cumple la meta de tu sociedad (barras arriba).';
  }
  var legend = '';
  if (sel.mode && sel.mode !== 'handPick') {
    legend = '<div class="legend">' +
      '<span class="lg c">🔵 tu atacante</span><span class="lg r">🔴 objetivo ataque</span>' +
      '<span class="lg g">🟢 colocar/capturar</span><span class="lg a">🟡 ayudar/oponerse</span></div>';
  }
  var paso = '';
  if (sel.mode === 'attacker') paso = '<b class="pstep">PASO 1/3 · </b>';
  else if (sel.mode === 'target') paso = '<b class="pstep">PASO 2/3 · </b>';
  $('actionHint').innerHTML = '<i class="hicon">ℹ</i> ' + paso + esc(msg) +
    (sel.mode ? ' <b class="canc">— ✕ Cancelar</b>' : '') + legend;
}
function clearSel() { sel = { mode: null, data: {} }; }
function startAttackFlow(type) {
  sel = { mode: 'attacker', data: { mode: type, type: type, step: 1 } };
  log((type === 'control' ? '⚔ CONTROLAR' : '☠ DESTRUIR') + ' — PASO 1/3: haz clic en tu grupo ATACANTE (borde CYAN, debe tener ● token).');
  render(curState);
}
function startTakeoverFlow() {
  if (!curState) return;
  var me = curState.players[curState.currentPid];
  var groups = (me.hand || []).filter(function (ix) { return window.INWO_CARDS.cards[ix].type !== 'plot'; });
  if (!groups.length) { log('⚠ No tienes grupos ni recursos en la mano para colocar. Roba una con «🃏 Robar GRUPO».'); return; }
  sel = { mode: 'handPick', data: { for: 'takeover' } };
  log('🎁 PASO 1/2 — Elige un GRUPO o RECURSO de tu mano (colocación GRATIS, sin dados).');
  render(curState);
}
function startResourceFlow() {
  if (!curState) return;
  var me = curState.players[curState.currentPid];
  var rs = (me.hand || []).filter(function (ix) { return window.INWO_CARDS.cards[ix].type === 'resource'; });
  if (!rs.length) { log('⚠ No tienes RECURSOS en la mano. Los recursos llegan robando 🃏 GRUPO (cartas púrpura).'); return; }
  sel = { mode: 'handPick', data: { for: 'resource' } };
  log('📦 Elige un RECURSO de tu mano → se coloca junto a tu Illuminati (cuesta 1★, máx 1/turno).');
  render(curState);
}
function isOwnNode(uid) {
  var pid = curState.currentPid, hit = false;
  (function walk(n) { if (n.uid === uid) hit = true; else (n.children || []).forEach(walk); })(curState.players[pid].structure);
  return hit;
}
/* L1 — TOKEN-GIFT no tiene grupo OBJETIVO: su texto dice "each of your <X>
 * groups", o sea todos los que coincidan. El camino generico de Plots
 * (`value: 'plot'`) exige siempre un clic de objetivo, y para estas cartas ese clic
 * seria un grupo cualquiera que el motor ni mira: puro ruido que ademas ensena mal
 * ("este grupo es el objetivo" cuando el efecto alcanza a todos). Se anaden aqui
 * como cartas de UN SOLO CLIC.
 *
 * La lista se compara contra `kind`, no contra ids de carta, por el mismo motivo
 * documentado en la lista `instant` del motor. */
/* L8c — 'turn_start_block' (405 Unlucky 13) se anade: apunta a un rival JUGADOR
 * (el cuyo turno va a empezar), no a un grupo; su boton vive en el panel de la
 * ventana de comienzo de turno, no en el selector de objetivo. */
/* L14 — 'turn_control' (364 Seize the Time!) se anade por el MISMO motivo que
 * 'turn_start_block' (L8c, una linea arriba): su objetivo NO es una carta del
 * tablero, es la VENTANA de comienzo de turno — el jugador al que se le roba el
 * turno. Por eso su boton vive en el panel de esa ventana (el bloque TS de mas
 * abajo) y no en el selector de objetivo, y por eso NO debe pasar por plotTarget. */
/* L25 (194 Interference, 226 Deep Agent, 253 Ketchup is a Vegetable): el "objetivo" de las
 * tres es el ATAQUE EN CURSO, que lo fija `S.attack` y es uno solo. No hay ningun nodo que
 * elegir, asi que van por el mismo camino que `attack_boost` (L5) y `token_gift` (L1): el
 * boton generico "Jugar ya", que llama `CB.onPlayPlot(handIdx)` sin objetivo. */
var NO_TARGET_KINDS = ['token_gift', 'attack_boost', 'deck_manip', 'turn_start_block', 'turn_control',
  /* L16 — 379 Sweeping Reforms descarta TODAS las cartas New World Order que haya en
   * juego: no hay un objetivo unico que elegir. 207 (nwo_discard_one) SI elige una
   * concreta y por eso NO entra aqui (lleva boton propio). */
  'nwo_discard_all', 'attack_privilege',
  /* L26 (187 Agent in Place, 266 George the Janitor, 395 The Internet Worm): las tres
   * "hacen que un rival PIERDA Plot cards", pero no hay un nodo que elegir. El RIVAL lo
   * elige el motor con `firstRivalWithHidden(pid)` (o da igual, en 395, porque el mazo de
   * Plot es global) y el grupo que paga la accion lo elige `firstUsableAid` segun el
   * calificador impreso. Por eso van por "Jugar ya" igual que las de L25: si pidieran
   * objetivo, el jugador tendria que adivinar cual es. */
  'peek_discard', 'peek_choice', 'deck_burn',
  /* L35 — 398 Solidarity (Resistencia global x2), 331 A Thousand Points of Light
   * (quita la penalizacion por alineaciones opuestas) y 286 The Corporate Masters
   * (flag del jugador en countControlled): los tres son efectos globales sin
   * objetivo unico, mismo camino "Jugar ya". */
  'solidarity_x2', 'light_no_opposed', 'corporate_double',
  /* L38 — ataques/takeovers sin objetivo o con objetivo implicito. */
  'blitz_token', 'march_substitute', 'faction_boost', 'stars_takeover',
  /* L40 — reglas oficiales finales (P1-171): las cinco sin nodo objetivo van por
   * el boton generico "Jugar ya", que llama CB.onPlayPlot(handIdx) sin objetivo:
   * el motor resuelve el resto. Vultures coge del descarte la carta del takeover
   * fallido; Hat Trick paga con la primera ficha propia disponible y devuelve el
   * ultimo Plot usado; An Offer roba 2 Plots (el impreso permite 1 o 2: modo por
   * defecto, declarado); Tax Reform y Corruption no eligen nada — el area del
   * Relief la fija S.lastRelief. Xanadu NO entra: exige grupo objetivo PROPIO y
   * pasa por el selector plotTarget como cualquier Plot con target. */
  'vultures_grab', 'hat_trick', 'offer_refuse', 'tax_reform', 'corruption_relief'];
/* L8a — MENU DE MANIPULACION DE MAZO (361 Savings & Loan Scam, 388 The Big Sellout,
 * 411 Voodoo Economics).
 *
 * Son las tres primeras cartas de INWO que piden al jugador una cantidad y una lista
 * de cartas, y ademas una ELECCION de sobre que grupos reciben el token extra. El menu
 * de cartas es de eleccion simple (`prompt(...).then(v=>…)`), asi que no cabe en una
 * sola pulsacion: el propio menu hace de maquina de estados. `sel.mode='deckCount'`
 * guarda lo accumulator, y volver a pulsar la misma carta reabre el menu con el estado
 * ya recogido. El motor NO inventa nada: sin `opts` juega el caso minimo legal (0
 * descartes, 0 tokens), que es lo que permite el "you MAY" del texto impreso.
 *
 * OJO con los indices: la mano y los Mazos guardan indices de `INWO_CARDS.cards`, NO
 * posiciones, asi que lo que se acumula y lo que se manda son indices de mazo. */
function showDeckMenu(ix) {
  var c = cardOf(ix), EFF = c.effect || {}, mode = EFF.mode, d = sel.data;
  var me = curState.players[curState.currentPid];
  var chosen = (d.handIx || []).slice();
  var dc = curState.deckCounts || {};
  var left = mode === 'burn' ? (dc.plot || 0) : (dc.group || 0);
  var CAP = mode === 'burn' ? (EFF.burnMax || 10) : (EFF.maxTotal || 10);
  /* Cuantos tokens extra SE PUEDEN ganar con lo elegido ahora mismo. 411 da uno por
   * Plot quemada; 388 da uno por cada GROUP descartado, y los Resources de la mano no
   * cuentan (el texto dice "For each Group you discard", no "for each card"). */
  var earn = mode === 'burn'
    ? d.n
    : chosen.filter(function (z) { return cardOf(z).type === 'group'; }).length + d.n;
  var bonus = (d.bonus || []).slice();
  var acts = [];
  if (mode === 'burn') {
    for (var k = 0; k <= Math.min(CAP, left); k++) {
      acts.push({ label: k === 0 ? '⛔ No quemar ninguna Plot card' : '⛔ Quemar ' + k + ' Plot card(s) de la CIMA de tu mazo', value: 'n' + k });
    }
  } else {
    acts.push({ label: '🃏 +1 carta de la CIMA de tu mazo de Groups (' + d.n + '/' + CAP + ')', value: 'deckPlus' });
    acts.push({ label: '🃏 -1 carta de la cima del mazo de Groups', value: 'deckMinus' });
    acts.push({ label: '🗑 ELEGIR Groups/Resources de mi mano para descartar (' + chosen.length + '/' + CAP + ')', value: 'pickHand' });
    chosen.forEach(function (z, i) { acts.push({ label: '↩ Quitar de la lista: ' + cardOf(z).name, value: 'unpick' + i }); });
  }
  if (earn > 0) {
    acts.push({ label: '⭐ ASIGNAR los ' + earn + ' token(s) extra(s) de acción (clic en tus grupos)', value: 'deckBonus' });
    if (bonus.length) acts.push({ label: '⭐ Ya asignados: ' + bonus.join(', ') + ' — ✔ CONFIRMAR y jugar ' + esc(c.name), value: 'deckGo' });
    else acts.push({ label: '✔ CONFIRMAR y jugar ' + esc(c.name) + ' sin tokens extra (el texto dice «you MAY»)', value: 'deckGo' });
  } else {
    acts.push({ label: '✔ CONFIRMAR y jugar ' + esc(c.name), value: 'deckGo' });
  }
  acts.push({ label: 'Cancelar', value: null });
  prompt('<b>' + esc(c.name) + '</b><small class="pm">PLOT · ' + (mode === 'burn' ? 'QUEMAR PLOT CARDS' : mode === 'sellout' ? 'DESCARTAR HASTA 10' : 'ROBAR PLOT CARDS') + '</small>', acts)
    .then(function (v) {
      if (v === null) { clearSel(); log('↩ ' + c.name + ': cancelado.'); render(curState); return; }
      if (v === 'deckPlus') { sel.data.n = Math.min(CAP, d.n + 1); }
      else if (v === 'deckMinus') { sel.data.n = Math.max(0, d.n - 1); }
      else if (v === 'pickHand') {
        sel = { mode: 'handPick', data: { for: 'deckSellout', cardIx: ix, handIx: chosen, n: d.n, bonus: bonus } };
        log('🗑 PASO 1/2 — pulsa los Groups/Resources de tu mano que quieras descartar con ' + c.name + '. Vuelve a pulsar la carta cuando termines.');
        render(curState); return;
      }
      else if (v && v.indexOf('unpick') === 0) { chosen.splice(parseInt(v.slice(6), 10), 1); sel.data.handIx = chosen; }
      else if (v && v.indexOf('n') === 0 && mode === 'burn') { sel.data.n = parseInt(v.slice(1), 10); }
      else if (v === 'deckBonus') {
        sel = { mode: 'bonusPick', data: { cardIx: ix, handIx: chosen, n: d.n, bonus: bonus, earn: earn } };
        log('⭐ PASO 2/2 — haz clic en TUS grupos para repartir ' + earn + ' token(s) extra(s) de acción (máximo uno por grupo). Vuelve a pulsar ' + c.name + ' para confirmar.');
        render(curState); return;
      }
      else if (v === 'deckGo') {
        var opts = {};
        if (mode === 'burn') opts.n = d.n;
        else { opts.handIx = chosen; opts.n = d.n; }
        opts.bonusUids = bonus.slice();
        clearSel();
        log('🃏 ' + c.name + ': ' + (mode === 'burn' ? 'quema ' + d.n + ' Plot card(s) de la cima.' : 'descarta ' + chosen.length + ' de la mano y ' + d.n + ' de la cima del mazo.') + (bonus.length ? ' Tokens extra en ' + bonus.join(', ') + '.' : ' Sin tokens extra.'));
        try { CB.onPlayDeckManip(ix, opts); } catch (e) { log('⚠ ' + e.message); }
        return;
      }
      render(curState);
    });
}
/* 388 necesita dos fuentes distintas (mano y cima del mazo) y el menu de cartas solo
 * admite una pulsacion, asi que se reaprovecha el modo `handPick` que YA existe para el
 * takeover y los recursos: se acumulan cartas y se vuelve al menu con un clic mas. */
function deckHandClick(ix) {
  var c = cardOf(ix), dd = sel.data;
  var list = (dd.handIx || []).slice();
  if (c.type === 'plot') { log('⚠ Esa carta es un PLOT. 388 solo descarta Groups y/o Resources de tu mano.'); return; }
  if (list.indexOf(ix) >= 0) { list.splice(list.indexOf(ix), 1); log('↩ ' + c.name + ' sale de la lista.'); }
  else if (list.length + dd.n >= (dd.maxTotal || 10)) { log('⚠ 388 permite como mucho ' + (dd.maxTotal || 10) + ' cartas entre la mano y la cima (ya llevas ' + (list.length + dd.n) + ').'); }
  else list.push(ix);
  sel = { mode: 'deckCount', data: { cardIx: dd.cardIx, handIx: list, n: dd.n, bonus: dd.bonus || [] } };
  render(curState);
}
function startDeckFlow(ix, EFF) {
  sel = { mode: 'deckCount', data: { cardIx: ix, handIx: [], n: 0, bonus: [], maxTotal: EFF.maxTotal || 10 } };
  log(EFF.mode === 'burn'
    ? '⛔ ' + cardOf(ix).name + ': elige cuantas Plot cards de la CIMA de tu mazo vas a quemar (0-10), y reparte los tokens extra.'
    : '🗑 ' + cardOf(ix).name + ': elige hasta 10 cartas entre tu mano y la cima de tu mazo de Groups, y reparte los tokens extra.');
  render(curState);
}
/* L20 — 408 Upheaval!. "Each player must choose one group from their Power
 * Structure and discard it": el que juega la carta elige POR CADA jugador, y cada
 * eleccion es de un grupo de ESE jugador. El flujo va jugador por jugador y solo
 * cuando todos han elegido aparece la confirmacion. Un jugador sin grupos se salta
 * con eleccion nula, que es lo que el motor acepta para el. */
function ownerOfUiNode20(uid) {
  for (var i = 0; i < curState.players.length; i++) {
    var hit = false;
    (function rec(n) { if (hit) return; if (n.uid === uid) hit = true; (n.children || []).forEach(rec); })(curState.players[i].structure);
    if (hit) return i;
  }
  return -1;
}
function groupsOf20(pid) {
/* ================= L16 — CARTAS DE ACCION MULTIPLE =================
 * 207 Blood, Toil, Tears and Sweat · 379 Sweeping Reforms · 253 Exposed! ·
 * 362 Scandal. Texto impreso en L16_FX (gen_cards.js) y motor en los
 * `case nwo_discard_one|nwo_discard_all|secret_expose|token_strip_aligned`
 * de engine.js. Aqui solo el cableado: que el objetivo se ELIJA. */
/* Las cartas New World Order EN JUEGO, en la MISMA forma que las lee el motor:
 * exposedPlots son cardids sueltos y linkedPlots son {uid,cardId,linkedTo}.
 * Se recorren TODOS los jugadores porque 207 y 379 preguntan por las NWOs que
 * haya en juego, no solo por las tuyas. El filtro por effect.kind==='nwo' es
 * obligatorio: exposedPlots tambien contiene Plots normales y cartas Goal. */
function nwoInPlay16() {
  var out = [];
  if (!curState || !curState.players) return out;
  for (var i = 0; i < curState.players.length; i++) {
    var pl = curState.players[i];
    (pl.exposedPlots || []).forEach(function (ix) {
      var c = cardOf(ix);
      if (c && c.effect && c.effect.kind === 'nwo') out.push({ pid: i, ix: ix, where: 'exposta', name: c.name });
    });
    (pl.linkedPlots || []).forEach(function (lp) {
      if (!lp) return;
      var c2 = cardOf(lp.cardId);
      if (c2 && c2.effect && c2.effect.kind === 'nwo') out.push({ pid: i, ix: lp.cardId, where: 'linkada', name: c2.name });
    });
  }
  return out;
}
/* 207 — el jugador ELIGE cual de las NWOs en juego se descarta. Se ofrece un menu
 * con `prompt` en vez de un modo de nodo: el objetivo no es un nodo de la
 * estructura sino una Plot en juego, y no hay ningun nodo que represente una Plot
 * expuesta. Cancelar NO gasta ninguna accion (el motor cobra al final). */
function startNwoOne16(ix) {
  var list = nwoInPlay16();
  if (!list.length) { log('⚠ 207 Blood, Toil, Tears and Sweat: no hay ninguna carta New World Order ahora en juego.'); render(curState); return; }
  var opts = list.map(function (x) {
    return { label: '🃏 ' + esc(x.name) + ' — de ' + curState.players[x.pid].name + ' (' + x.where + ')', value: String(x.ix) };
  });
  opts.push({ label: 'Cancelar (no se gasta la accion)', value: null });
  prompt('<b>🃏 207 Blood, Toil, Tears and Sweat</b><small class="pm">"Discard any one New World Order card now in play" — el coste es la accion de grupos Media con Poder COMBINADO 4+</small>', opts).then(function (v) {
    if (v === null) { log('↩ 207 cancelada: no se gasto ninguna accion.'); render(curState); return; }
    try { CB.onPlayNwoOne(ix, parseInt(v, 10)); } catch (e) { log('⚠ ' + e.message); }
  });
}
/* 362 Scandal, paso 2: elegir la alineacion. El impreso exige "The alignment
 * must be shared by the Media group that uses the card", asi que aqui se ofrecen
 * solo las alineaciones que AL MENOS uno de los Media del jugador (los que podrian
 * pagar) comparte. El motor vuelve a comprobarlo: la lista es ayuda, no la ley. */
var SCANDAL_ALIGNS16 = ['conservative', 'corporate', 'criminal', 'fanatic', 'government',
  'liberal', 'peaceful', 'straight', 'violent', 'weird'];
function scandalAligns16() {
  var pid = curState.currentPid, root = curState.players[pid] && curState.players[pid].structure;
  var set = {};
  if (!root) return SCANDAL_ALIGNS16.slice();
  (function rec(n) {
    if (n.cardId != null) {
      var c = cardOf(n.cardId);
      if (c && c.type === 'group' && n.tokens > 0 && (c.attributes || []).indexOf('media') >= 0) {
        (c.alignments || []).forEach(function (a) { set[a] = 1; });
      }
    }
    (n.children || []).forEach(rec);
  })(root);
  var out = SCANDAL_ALIGNS16.filter(function (a) { return set[a]; });
  return out.length ? out : SCANDAL_ALIGNS16.slice();
}
function confirmScandal16(handIdx, rivalPid, align) {
  clearSel();
  prompt('<b>🗞 362 Scandal</b><small class="pm">le quita TODAS las fichas de accion a los grupos de <b>' + esc(align) + '</b> de ' + esc(curState.players[rivalPid].name) + '</small>', [
    { label: '✔ Quitarles las fichas', value: 'apply' },
    { label: 'Cancelar (no se gasta la accion)', value: null }
  ]).then(function (v) {
    if (v !== 'apply') { log('↩ Scandal cancelada: no se gasto ninguna accion.'); render(curState); return; }
    try { CB.onPlayScandal(handIdx, rivalPid, align); } catch (e) { log('⚠ ' + e.message); }
  });
}
function pickScandalRival16(d, uid) {
  var pid = curState.currentPid;
  var nd = findUiNode(uid);
  if (!nd) { log('⚠ Ese grupo ya no esta en juego.'); render(curState); return; }
  if (/-root$/.test('' + uid)) { log('⚠ Scandal: elige un grupo de un RIVAL, no su Illuminati.'); render(curState); return; }
  var owner = ownerOfUiNode20(uid);
  if (owner === null || owner === undefined || owner === pid) {
    log('⚠ Scandal: "Choose a rival" — ese grupo no es de ningun rival tuyo.'); render(curState); return;
  }
  var aligns = scandalAligns16();
  var opts = aligns.map(function (a) { return { label: esc(a), value: a }; });
  opts.push({ label: 'Cancelar (no se gasta la accion)', value: null });
  prompt('<b>🗞 362 Scandal — ' + esc(curState.players[owner].name) + '</b><small class="pm">"remove all Action tokens from his Groups of any one alignment"</small>', opts).then(function (v) {
    if (v === null) { log('↩ Scandal cancelada: no se gasto ninguna accion.'); render(curState); return; }
    confirmScandal16(d.handIdx, owner, String(v).toLowerCase());
  });
}

  var out = [];
  (function rec(n) { (n.children || []).forEach(function (ch) { if (ch.cardId != null) out.push(ch.uid); rec(ch); }); })(curState.players[pid].structure);
  return out;
}
function upheavalPending20(choices) {
  for (var i = 0; i < curState.players.length; i++) {
    if (groupsOf20(i).length && !choices.some(function (x) { return x.pid === i; })) return i;
  }
  return -1;
}
function startUpheaval20(ix) {
  var ch = [];
  var next = upheavalPending20(ch);
  if (next < 0) { confirmUpheaval20(ix, ch); return; }
  sel = { mode: 'upheavalPick', data: { handIdx: ix, choices: ch, forPid: next } };
  log('🌍 Upheaval! — ' + curState.players[next].name + ': clic en UNO de SUS grupos para que lo descarte.');
  render(curState);
}
function pickUpheaval20(d, uid) {
  var forPid = d.forPid;
  var mine = groupsOf20(forPid);
  if (mine.indexOf(uid) < 0) {
    log('⚠ Upheaval!: ese grupo no es de ' + curState.players[forPid].name + '. Cada jugador elige UNO de SUS grupos.');
    render(curState);
    return;
  }
  var ch = d.choices.filter(function (x) { return x.pid !== forPid; });
  ch.push({ pid: forPid, uid: uid });
  var next = upheavalPending20(ch);
  if (next < 0) { confirmUpheaval20(d.handIdx, ch); return; }
  sel = { mode: 'upheavalPick', data: { handIdx: d.handIdx, choices: ch, forPid: next } };
  log('🌍 Upheaval! — ' + curState.players[next].name + ': clic en UNO de SUS grupos.');
  render(curState);
}
function confirmUpheaval20(ix, choices) {
  clearSel();
  var filas = choices.map(function (x) {
    return curState.players[x.pid].name + ': ' + (findUiNode(x.uid) ? cardOf(findUiNode(x.uid).cardId).name : x.uid);
  });
  prompt('<b>🌍 408 Upheaval!</b><small class="pm">estos grupos NO cuentan como destruidos</small>', [
    { label: '✔ Que descarten todos (' + choices.length + ')', value: 'apply' },
    { label: 'Cancelar (no se gasta la accion)', value: null }
  ]).then(function (v) {
    if (v !== 'apply') { log('↩ Upheaval! cancelada: no se gasto ninguna accion.'); render(curState); return; }
    var arr = [];
    for (var i = 0; i < curState.players.length; i++) {
      var f = choices.filter(function (x) { return x.pid === i; })[0];
      arr.push(f ? f.uid : null);
    }
    log('🌍 Descartan: ' + filas.join(' · '));
    try { CB.onPlayUpheaval(ix, arr); } catch (e) { log('⚠ ' + e.message); }
  });
}
/* L19 — 354 Reorganization: un nodo es destino valido si es tuyo, tiene flecha
 * libre y NO esta dentro del subarbol del grupo que se esta moviendo (mover un
 * grupo dentro de si mismo dejaria un ciclo). `sel.data.from` lo fija el paso 1.
 * La flecha libre se calcula como la calcula nodeHtml: 4 en la raiz, 3 en el
 * resto, menos los hijos que ya tiene. */
function reorgTargetOk(uid) {
  var pid = curState.currentPid, root = curState.players[pid] && curState.players[pid].structure;
  if (!root) return false;
  if (sel.data && sel.data.from && uid === sel.data.from) return false;
  var ok19 = false, depth19 = 0;
  (function rec(n, d) {
    if (n.uid === uid) { ok19 = n.children.length < (d === 0 ? 4 : 3); depth19 = d; return; }
    (n.children || []).forEach(function (ch) { rec(ch, d + 1); });
  })(root, 0);
  if (!ok19) return false;
  var from = sel.data && sel.data.from;
  if (from) {
    var inside = false;
    (function rec2(n) { if (n.uid === uid) inside = true; (n.children || []).forEach(rec2); })(findUiNode(from) || {});
    if (inside) return false;
  }
  return true;
}
function findUiNode(uid) {
  var found = null;
  (function rec(n) { if (found) return; if (n.uid === uid) { found = n; return; } (n.children || []).forEach(rec); })(curState.players[curState.currentPid].structure);
  return found;
}
/* L19 — el jugador REVISA la lista antes de aplicarla: quitar el ultimo, aplicar
 * todo, o cancelar sin gastar la accion Illuminati. El objetivo se ELIGE, nunca
 * se elige solo (DoD#6). */
function confirmReorg19(handIdx, moves) {
  clearSel();
  var filas = moves.map(function (mv) {
    var a = findUiNode(mv.uid), b = findUiNode(mv.newParentUid);
    return (a ? cardOf(a.cardId).name : mv.uid) + ' → ' + (b ? cardOf(b.cardId).name : mv.newParentUid);
  });
  prompt('<b>🔀 354 Reorganization</b><small class="pm">' + moves.length + ' movimiento(s) — mismo control, mismo Poder total</small>', [
    { label: '✔ Aplicar reorganizacion (' + moves.length + ' movimiento/s)', value: 'apply' },
    { label: '↩ Quitar el ultimo movimiento', value: 'pop' },
    { label: 'Cancelar (no se gasta la accion)', value: null }
  ]).then(function (v) {
    if (v === 'apply') {
      log('🔀 Aplicando: ' + filas.join(' · '));
      try { CB.onPlayReorg(handIdx, moves); } catch (e) { log('⚠ ' + e.message); }
    } else if (v === 'pop') {
      moves.pop();
      if (moves.length) confirmReorg19(handIdx, moves);
      else { log('↩ Lista vacia: no se ha reorganization nada.'); sel = { mode: 'reorgFrom', data: { handIdx: handIdx, moves: [] } }; render(curState); }
    } else {
      log('↩ 354 Reorganization cancelada: no se gasto ninguna accion.');
      render(curState);
    }
  });
  log('🔀 Movimiento anadido: ' + filas[filas.length - 1] + '. Revisa la lista.');
}
function plotNeedsTarget(c) {
  return NO_TARGET_KINDS.indexOf((c.effect || {}).kind) < 0;
}

function route(uid) {
  var m = sel.mode, d = sel.data;
  try {
    if (m === 'takeoverHost') { clearSel(); CB.onAutoTakeover(d.handIdx, uid); }
    else if (m === 'pickMover') { sel = { mode: 'moveTo', data: { uid: uid } }; log('🔀 PASO 2/2 — clic en el grupo que será su NUEVO master (o tu Illuminati).'); render(curState); }
    else if (m === 'attacker') { sel = { mode: 'target', data: { type: d.type, attackerUid: uid, step: 2 } }; log('PASO 2/3 — ahora haz CLIC en el grupo OBJETIVO (borde ROJO). Luego pulsa 🎲 RESOLVER.'); render(curState); }
    else if (m === 'target') { clearSel(); CB.onDeclareAttack(d.type, d.attackerUid, { uid: uid }); }
    else if (m === 'moveTo') { clearSel(); CB.onMoveGroup(d.uid, uid); }
    else if (m === 'plotTarget') { clearSel(); CB.onPlayPlot(d.handIdx, uid); }
    else if (m === 'spokesmanP') { sel = { mode: 'spokesmanO', data: { handIdx: d.handIdx, personalityUid: uid } }; log('🎤 PASO 2/2 — clic en el ORGANIZATION anfitrion (no Secret, no Government, sin alineaciones opuestas).'); render(curState); }
    else if (m === 'spokesmanO') { clearSel(); CB.onPlaySpokesman(d.handIdx, d.personalityUid, uid); }
    else if (m === 'resCancelPick') { clearSel(); CB.onUseL36Cancel(d.resUid, d.kind, uid); }
    else if (m === 'dietS') { sel = { mode: 'dietR', data: { handIdx: d.handIdx, scienceUid: uid } }; log('💊 PASO 2/2 — clic en el grupo RIVAL que se queda sin fichas.'); render(curState); }
    else if (m === 'dietR') { clearSel(); CB.onPlayDietPlan(d.handIdx, d.scienceUid, uid); }
    else if (m === 'arkPick') { clearSel(); CB.onChangeArk(d.resUid, uid); }
    else if (m === 'arkPenaltyPick') { clearSel(); CB.onResolveArkPenalty(uid); }
    else if (m === 'comboTarget') { clearSel(); CB.onPlayCombo(d.handIdx, uid, d.mainCardId, d.otherCardId); }
    /* L19 — 354 Reorganization. Dos clics por movimiento: primero el grupo que se
       mueve, despues su maeastre nuevo. Se acumulan en d.moves y se aplican
       TODOS de golpe, porque el motor valida la lista entera antes de tocar nada
       (applyStructureMoves): si uno falla, no queda la estructura a medio desmontar. */
    else if (m === 'upheavalPick') { pickUpheaval20(d, uid); }
    else if (m === 'scandalRival') { pickScandalRival16(d, uid); }
    else if (m === 'reorgFrom') {
      if (!isOwnNode(uid)) { log('⚠ Solo puedes reorganizar TUS grupos.'); render(curState); return; }
      sel = { mode: 'reorgTo', data: { handIdx: d.handIdx, moves: d.moves, from: uid } };
      log('🔀 PASO 2/2 — clic en el NUEVO maeastre de ese grupo. Destinos sin flecha libre salen atenuados.');
      render(curState);
    }
    else if (m === 'reorgTo') {
      if (!isOwnNode(uid)) { log('⚠ El destino tiene que estar en tu estructura.'); render(curState); return; }
      if (!reorgTargetOk(uid)) { log('⚠ No puedes mover un grupo dentro de si mismo, ni a un sitio sin flecha libre.'); render(curState); return; }
      var mv19 = d.moves.filter(function (x) { return x.uid !== d.from; });
      mv19.push({ uid: d.from, newParentUid: uid });
      confirmReorg19(d.handIdx, mv19);
    }
    else if (m === 'aid') { clearSel(); CB.onSupport({ uid: uid, oppose: false }); }
    /* L69 - Relief: el grupo ya gasto su ficha en el motor, aqui solo se envia
       el Place elegido. El error oficial del motor se ve en el registro por el
       catch de route(). */
    else if (m === 'reliefTarget') { var gaU69=d.uid; clearSel(); CB.onUseGroupAction(gaU69, { targetUid: uid }); }
    else if (m === 'oppose') { clearSel(); CB.onSupport({ uid: uid, oppose: true }); }
    /* L8a — 388 y 411 dan "one extra Action token on one of your own Groups": el
     * jugador ELIGE esos grupos, y pueden ser varios distintos (uno por carta
     * descartada, con el tope de uno por grupo). Por eso no caben en el `plotTarget`
     * de un solo clic: son un sub-menú propio (showDeckMenu) donde se acumulan. */
    else if (m === 'bonusPick') {
      if (!isOwnNode(uid)) { log('⚠ El token extra de acción tiene que ir a uno de TUS grupos.'); render(curState); return; }
      var bl = d.bonus, at = bl.indexOf(uid);
      if (at >= 0) { bl.splice(at, 1); log('↩ ' + uid + ' deja de recibir un token extra de esta carta.'); }
      else if (bl.length >= d.earn) log('⚠ Esta carta da ' + d.earn + ' token(s) extra(s) y ya los has repartido todos. Quita alguno de la lista si quieres cambiar.');
      else { bl.push(uid); log('✔ ' + uid + ' recibirá un token extra de acción.'); }
      render(curState);
    }
    else render(curState);
  } catch (e) { log('\u26A0 ' + e.message); clearSel(); render(curState); }
}
/* L11 - JUGAR UN DUPLICADO DESDE LA MANO. Devuelve los indices de mano de las
   cartas habilitadoras que encajan con `cardObj`, o [] si no hay ninguna.
   El motor hace la validacion real (alcance, registro del original y coste): aqui
   solo se decide que cartas se OFRECEN, para no projectar en publicState() los
   registros de destruidos/asesinados de cada jugador. */
function enablersForL11(cardObj, hand) {
  var want = cardObj.type === 'illuminati' ? 'personality' : (cardObj.type === 'group' ? 'group' : null);
  if (!want) return [];
  var out = [];
  (hand || []).forEach(function (ix, i) {
    /* P1-075: aqui habia `cards[ix]`, un identificador que NO existe en ningun punto
     * del proyecto (todo el codebase usa `C.cards`, donde `var C = window.INWO_CARDS`).
     * Como esta funcion la llama handClick(), toda pulsacion de carta que llegase al
     * flujo normal lanzaba `ReferenceError: cards is not defined` y NO hacia nada:
     * la mano era injugable en el navegador. Los tests de Node no lo detectaban porque
     * test_ui.js arranca con human:false (no se pinta mano) y test_appflow.js llama a
     * los flows de app.js sin pasar por handClick. Solo se ve en un navegador real. */
    var e = C.cards[ix] && C.cards[ix].effect;
    if (e && e.kind === 'dup_enabler' && e.dupOf === want) out.push(ix);
  });
  return out;
}

function handClick(ix) {
  var c = cardOf(ix);
  var myMain = curState.phase === 'main' && curState.players[curState.currentPid].human;
  /* Fase 3: ventana de rodadero/suceso abierta durante un turno ajeno — el
     humano puede jugar las reactivas que el motor le habilito (son
     instantaneas, "Play immediately after any die roll"). Solo las cartas
     listadas en responders de la ventana; el pid lo resuelve
     CB.onPlayRollCard/onPlayEventCard via responderPidFor. */
  if (!myMain && CB && curState.phase !== 'setup' && curState.phase !== 'gameover' &&
      (curState.pendingRoll || curState.pendingEvent)) {
    var winR = curState.pendingRoll || curState.pendingEvent;
    var mineR = null;
    (winR.responders || []).forEach(function (r) { if (r.cardIdx === ix) mineR = r; });
    if (mineR) {
      if (!curState.players[mineR.pid] || !curState.players[mineR.pid].human) return; /* habilitada de otro */
      if (c.type !== 'plot') { log('ℹ Esa carta no reacciona a esta ventana.'); render(curState); return; }
      if (curState.pendingRoll) {
        if (c.effect && c.effect.kind === 'fnord') { startFnord258(ix); return; } /* 258 pide pago aparte */
        CB.onPlayRollCard(ix);
      } else {
        CB.onPlayEventCard(ix, {}); /* embezzlement: el motor auto-elige el pago */
      }
      render(curState);
      return;
    }
  }
  if (!myMain || !CB) return;
  /* L11 - paso 2/2 y 3/3 del duplicado. Se comprueba ANTES que el flujo normal,
     porque un Group no se puede jugar desde la mano de ninguna otra manera. */
  if (sel.mode === 'dupEnabler' || sel.mode === 'dupParent') {
    var d11 = sel.data;
    if (sel.mode === 'dupEnabler' && enablersForL11(c, [ix]).length) {
      sel = { mode: 'dupParent', data: { dupIdx: d11.dupIdx, enablerIdx: ix } };
      log('?? Ahora elige el grupo donde colocar el duplicado.');
      render(curState);
      return;
    }
    if (sel.mode === 'dupParent' && c.type === 'group') {
      var e11 = d11.enablerIdx, dup11 = d11.dupIdx;
      clearSel();
      if (CB.onPlayDuplicate) CB.onPlayDuplicate(dup11, e11, ix);
      render(curState);
      return;
    }
    log('? Primero elige la habilitadora; despues, un grupo donde colocar el duplicado.');
    render(curState);
    return;
  }
  if (curState.attack && !curState.attack.resolved && curState.attack.pid === curState.currentPid && c.type === 'plot') {
    var kind = c.effect && c.effect.kind;
    if (kind === 'boost10' || kind === 'boost10_attack') CB.onBoost(ix, false);
    else log('ℹ Este Plot no es un +10. Solo los Plots de apoyo pueden aumentar este ataque.');
    return;
  }
if (sel.mode === 'handPick' && sel.data.for === 'resource') {
    clearSel();
    if (c.type !== 'resource') { log('? Eso no es un RECURSO. Este botón es solo para cartas de recurso.'); return; }
    try { CB.onPlayResource(ix); } catch (e) { log('⚠ ' + e.message); }
    return;
  }
  /* L11 - entrada al flujo de duplicado: solo si hay habilitadora que encaje. */
  if ((c.type === 'group' || c.type === 'illuminati') &&
      enablersForL11(c, curState.players[curState.currentPid].hand).length) {
    sel = { mode: 'dupEnabler', data: { dupIdx: ix } };
    log('?? Elige la habilitadora que libera el duplicado de ' + c.name + '.');
    render(curState);
    return;
  }
  if (sel.mode === 'handPick' && sel.data.for === 'takeover') {
    if (c.type === 'plot') { log('⚠ Ese es un PLOT. Elige una carta de GRUPO o RECURSO para el takeover.'); return; }
    clearSel();
    if (c.type === 'resource') {
      log('📦 ' + c.name + ' es un RECURSO: se coloca junto a tu Illuminati (no ocupa flechas).');
      try { CB.onAutoTakeover(ix, null); } catch (e) { log('\u26A0 ' + e.message); }
      return;
    }
    sel = { mode: 'takeoverHost', data: { handIdx: ix } }; render(curState); return;
  }
  if (sel.mode === 'target' && c.type !== 'plot') {
    var d = sel.data; clearSel();
    /* P1-076: esta rama era la UNICA del router que llamaba a un callback del motor sin
     * la red try/catch que ya usan las de resource (L1132) y takeover (L1148). Cuando el
     * motor rechaza el ataque con un motivo oficial — p.ej. twoPlayerGuard: "Nadie ataca
     * antes de que ambos completen su primer turno" — la excepcion se propagaba al
     * listener del DOM y el jugador solo veia un error en la consola: ningun mensaje en el
     * registro, ninguna pista de por que no pasa nada. Ahora el motivo oficial se escribe
     * en el registro, que es donde el jugador lo lee. */
    try {
      CB.onDeclareAttack(d.type, d.attackerUid, { handIdx: ix });
    } catch (e) {
      log('⚠ ' + e.message);
      render(curState);
    }
    return;
  }
  if (sel.mode === 'handPick' && sel.data.for === 'deckSellout') { deckHandClick(ix); return; }
  if (sel.mode === 'deckCount' && sel.data.cardIx === ix) { showDeckMenu(ix); return; }
  if (sel.mode === 'bonusPick' && sel.data.cardIx === ix) {
    sel = { mode: 'deckCount', data: sel.data };
    showDeckMenu(ix); return;
  }
  /* P1-010: una carta Goal NO se juega, se revela declarando victoria. Por eso
     el menu ofrece "Revelar" en lugar de "Jugar", y no pide objetivo. */
  var isGoal = c.type === 'plot' && c.effect && c.effect.kind === 'goal';
  /* P1-016 — Una carta de cancelación (Bodyguard / Talisman of Ahrimanes) no pide
     objetivo: protege a la carta que el ataque anunciado iba a matar ("the card it
     protected"), y el motor lo resuelve solo. Además sólo tiene sentido con un
     Assassination anunciado, así que sin `pendingAttack` el menu ofrece una
     explicación en vez de un botón que el motor va a rechazar. */
  var isCancelCard = c.type === 'plot' && c.effect &&
                     (c.effect.kind === 'bodyguard' || c.effect.kind === 'talisman');
  var pend = (curState && curState.pendingAttack) ? curState.pendingAttack : null;
  var canCancel = isCancelCard && pend && !pend.cancelled;
  /* P1-024 — las 6 cartas de RODADERO. No eligen objetivo: cambian el numero que
     ya salio. Se pueden encadenar, asi que jugar una NO cierra la ventana. */
  /* P1-027 — cartas de la ventana de SUCESO. */
  var EVENT_UI = ['stealing_the_plans', 'embezzlement', 'second_bullet', 'privileged_attack'];
  var isEventCard = c.type === 'plot' && c.effect && EVENT_UI.indexOf(c.effect.kind) >= 0;
  var evPend = (curState && curState.pendingEvent) ? curState.pendingEvent : null;
  var canReactEvent = isEventCard && !!evPend;
  var ROLL_UI = ['bribery', 'computervirus', 'murphyslaw', 'timewarp',
                 'mistakenidentity', 'mothersmarch', 'fnord'];
  var isRollCard = c.type === 'plot' && c.effect && ROLL_UI.indexOf(c.effect.kind) >= 0;
  var rollPend = (curState && curState.pendingRoll) ? curState.pendingRoll : null;
  var canReact = isRollCard && rollPend && !rollPend.cancelled && !rollPend.reroll;
  /* L29 — 258 Fnord! es de rodadero pero PAGA la repetición (cima del mazo de Grupos
   * o dos Grupos de la mano): su reactRoll no llama a onPlayRollCard a secas, abre
   * el flujo de pago startFnord258. 232 Crop Circles no reacciona a nada: se juega
   * como acción para BUSCAR en un mazo (elegir Plot o Grupo) y su ventana de
   * elección llega después por pendingDraw con mode 'search'. */
  var isFnord = c.type === 'plot' && c.effect && c.effect.kind === 'fnord';
  var isCrop = c.type === 'plot' && c.effect && c.effect.kind === 'cropcircles';
  /* L8a — 361/388/411: llevan su propio menu (showDeckMenu) porque piden una cantidad
   * y una lista de cartas. Se anaden aqui SUS botones de entrada, y se apaga el
   * "Jugar Plot ahora" generico: ese camino llama a onPlayPlot sin `opts`, que para
   * estas tres cartas significaria jugar siempre el caso minimo (0 descartes). */
  var isDeck = c.type === 'plot' && c.effect && c.effect.kind === 'deck_manip';
  /* L8c — 405: lleva SU boton en el panel de la ventana de comienzo de turno, no
   * aqui: fuera de la ventana "Jugar Plot ahora" siempre fallaria (no hay
   * S.pendingTurnStart) y el objetivo no se elige a mano (es el jugador cuyo
   * turno va a empezar). */
  var isTurnStart = c.type === 'plot' && c.effect && c.effect.kind === 'turn_start_block';
  /* L19 — 354 Reorganization pide una LISTA de movimientos de estructura, no un
     objetivo unico: el camino generico `plotTarget` llama a onPlayPlot SIN `opts`,
     y para esta carta eso significa jugar siempre el caso minimo (0 movimientos),
     o sea una reorganizacion que no reorganiza. Por eso lleva boton propio, igual
     que lo hicieron 361/388/411 con su showDeckMenu (L8a). */
  var isReorg = c.type === 'plot' && c.effect && c.effect.kind === 'structure_reorg';
  /* L20 — 408 pide una eleccion POR JUGADOR, no un objetivo. El camino generico
   * plotTarget haria que un solo clic, y por lo tanto un solo jugador, descartara. */
  var isUpheaval = c.type === 'plot' && c.effect && c.effect.kind === 'global_discard';
  /* L24: 251 Combined Disasters / 380 Spasm of Violence — se juegan eligiendo dos
     cartas del mismo tipo y despues UN objetivo compartido. */
  var isCombo = c.type === 'plot' && c.effect && c.effect.kind === 'combo_attack';
  var isNwoOne = c.type === 'plot' && c.effect && c.effect.kind === 'nwo_discard_one';
  var isScandal = c.type === 'plot' && c.effect && c.effect.kind === 'token_strip_aligned';
  /* L22 — Hoax, Secrets Man Was Not Meant to Know y Computer Security son cartas
   * de REACCION: "This card may be played immediately after any other Plot card is
   * played". El motor RECHAZA jugarlas desde la mano con su motivo impreso, asi que
   * el "Jugar Plot ahora" generico se apaga para ellas y aparece en su lugar un boton
   * "NEGAR <Plot>", que solo existe mientras hay una ventana de negacion abierta. El
   * boton de "dejar que se juegue" (pass) le toca al ACTOR de la Plot pendiente, que
   * por definicion no puede anular su propia Plot. */
  var NEG_UI22 = ['plot_negate_prev', 'plot_negate_computer'];
  var negPend22 = (curState && curState.pendingNegation) ? curState.pendingNegation : null;
  var isNegator22 = c.type === 'plot' && c.effect && NEG_UI22.indexOf(c.effect.kind) >= 0;
  var negMine22 = null;
  if (negPend22 && isNegator22 && negPend22.byPid !== curState.currentPid) {
    for (var n22 = 0; n22 < negPend22.negators.length; n22++) {
      var ng22 = negPend22.negators[n22];
      if (ng22.pid === curState.currentPid && ng22.cardName === c.name) { negMine22 = ng22; break; }
    }
  }
  var negateEntry22 = negMine22
    ? { label: '🃏 NEGAR ' + esc(negPend22.cardName) + ' con esta carta (' + esc(negMine22.via) + ')', value: 'negate' }
    : null;
  var negPassEntry22 = (negPend22 && negPend22.byPid === curState.currentPid)
    ? { label: '▶️ Dejar que ' + esc(negPend22.cardName) + ' se juegue (nadie la niega)', value: 'negPass' }
    : null;
  var nwoOneEntry = isNwoOne
    ? { label: '🃏 Descartar UNA carta New World Order en juego (Media Poder combinado 4+)', value: 'nwoOne' }
    : null;
  var scandalEntry = isScandal
    ? { label: '🗞 Escandalo: rival + alineacion (Media Poder 2+)', value: 'scandal' }
    : null;
  var upheavalEntry = isUpheaval
    ? { label: '🌍 Upheaval!: CADA jugador descarta un grupo (gasto 1 accion Illuminati)', value: 'upheaval' }
    : null;
  var comboEntry24 = isCombo
    ? { label: '⛓ COMBINAR DOS ' + (c.effect.comboType === 'disaster' ? 'Disasters' : 'Assassinations') + ' sobre el MISMO objetivo', value: 'combo' }
    : null;
  var reorgEntry = isReorg
    ? { label: '🔀 REORGANIZAR mi Power Structure (gasto 1 accion de mi Illuminati)', value: 'reorg' }
    : null;
  /* L35 — 051 Celebrity Spokesman: DOS objetivos (Personality propia + Organization
   * apto: no Secret, no Government, sin alineaciones opuestas). Dos pasos de
   * seleccion via route('spokesmanP' → 'spokesmanO'). */
  var isSpokesman = c.type === 'plot' && c.effect && c.effect.kind === 'spokesman_link';
  var spokesmanEntry = isSpokesman
    ? { label: '🎤 Enlazar una Personality a un Organization (Poder sube a 4)', value: 'spokesman' }
    : null;
  /* L36 — 397 Miracle Diet Plan: DOS objetivos (grupo Science propio + grupo
   * rival sin fichas). Dos clics via route('dietS' → 'dietR'). */
  var isDiet = c.type === 'plot' && c.effect && c.effect.kind === 'miracledietplan';
  var dietEntry = isDiet
    ? { label: '💊 Triplicar un Science tuyo y dejar sin fichas a un rival', value: 'diet' }
    : null;
  /* L37 — 404 Cover-Up: NO se juega por el boton de Plot; la consume E.resolveCoverup
   * desde la barra pendiente tras un ataque exitoso contra un Secret. */
  var isCoverup = c.type === 'plot' && c.effect && c.effect.kind === 'coverup_react';
  var coverupEntry = isCoverup
    ? { label: 'ℹ Cover-Up se usa desde la barra pendiente (tras un ataque exitoso contra un Secret)', value: 'infoCoverup' }
    : null;
  /* L29 — 232 Crop Circles: acción de BUSCAR en un mazo. El motor cobra la ficha
   * del primer grupo Magic usable (o el que se clicó, patrón disaster_defence) y
   * valida el derecho de robo por mazo; aquí solo se elige CUÁL mazo. */
  var cropEntry = isCrop
    ? { label: '🍄 BUSCAR en un mazo (elige Plot o Grupo; gasta accion de un grupo Magic)', value: 'cropPlay' }
    : null;
  var deckEntry = isDeck
    ? (c.effect.mode === 'draw'
      ? { label: '🃏 Gastar la acción de un grupo y ROBAR 3 Plot cards de mi mazo', value: 'deckDraw' }
      : { label: c.effect.mode === 'burn' ? '⛔ Quemar Plot cards de la cima de mi mazo' : '🗑 Descartar hasta 10 cartas (mi mano + cima del mazo)', value: 'deckOpen' })
    : null;
  prompt('<b>' + esc(c.name) + '</b><small class="pm">' + esc(c.type === 'plot' ? 'PLOT' : c.type === 'resource' ? 'RECURSO' : 'GRUPO · P' + c.power + '/R' + c.resistance) + '</small>', [
    { label: c.type === 'resource' ? '📦 Colocar recurso junto a mi Illuminati (1★)' : '🎁 Colocar GRATIS en mi estructura (takeover)', value: 'place' },
    isGoal ? { label: '🏆 Revelar esta carta Goal (intento de victoria)', value: 'goalVictory' } : null,
    canCancel ? { label: '🛡 CANCELAR el ' + esc(pend.cardName) + ' y proteger a ' + esc(pend.targetName), value: 'cancelAttack' } : null,
    canReact ? { label: '🎲 REACCIONAR al rodadero ' + esc(rollPend.roll) + ' de ' + esc(rollPend.label), value: 'reactRoll' } : null,
    isRollCard && !canReact ? { label: '❓ ¿Cuándo sirve esta carta?', value: 'infoRoll' } : null,
    canReactEvent ? { label: '⚡ REACCIONAR a ' + esc(evPend.label || 'un suceso'), value: 'reactEvent' } : null,
    isEventCard && !canReactEvent ? { label: '❓ ¿Cuándo sirve esta carta?', value: 'infoEvent' } : null,
    isCancelCard && !canCancel ? { label: 'ℹ ¿Cuándo sirve esta carta?', value: 'infoCancel' } : null,
    deckEntry,
    reorgEntry,
    spokesmanEntry,
    dietEntry,
    coverupEntry,
    cropEntry,
    upheavalEntry,
    comboEntry24,
    nwoOneEntry,
    scandalEntry,
    negateEntry22,
    negPassEntry22,
    (!isGoal && c.type === 'plot' && !isCancelCard && !isRollCard && !isEventCard && !isDeck && !isTurnStart && !isReorg && !isUpheaval && !isCombo && !isNwoOne && !isScandal && !isNegator22 && !isCrop && !isSpokesman && !isDiet && !isCoverup) ? { label: plotNeedsTarget(c) ? '✨ Jugar Plot ahora' : '✨ Jugar ya (afecta a todos)', value: 'plot' } : null,
    c.type === 'plot' ? { label: 'ℹ ¿Cuándo sirven los Plots?', value: 'info' } : null,
    c.type !== 'illuminati' ? { label: '🗑 Descartar', value: 'discard' } : null,
    { label: 'Cancelar', value: null }
  ].filter(Boolean)).then(function (v) {
    if (v === 'place') {
      clearSel();
      if (c.type === 'resource') { try { CB.onAutoTakeover(ix, null); } catch (e) { log('\u26A0 ' + e.message); } }
      else { sel = { mode: 'takeoverHost', data: { handIdx: ix } }; render(curState); }
    }
    else if (v === 'cancelAttack') {
      clearSel();
      log('🛡 ' + c.name + ' cancela el ' + pend.cardName + ': pasa a ser un fallo automático y protege a ' + pend.targetName + '.');
      CB.onPlayCancelCard(ix);
    }
    else if (v === 'reactRoll') {
      clearSel();
      /* L29 — Fnord! (258) paga ANTES de repetir: cima del mazo de Grupos o dos
       * Grupos de la mano. El motor rechaza sin opts.pay, así que no se llama a
       * onPlayRollCard a secas. */
      if (isFnord) { startFnord258(ix); return; }
      log('🎲 ' + c.name + ' reacciona al rodadero ' + rollPend.roll + ' de ' + rollPend.label + '.');
      log('🎲 Ojo: la ventana SIGUE ABIERTA; usa el botón de la barra morada para aplicar el efecto.');
      CB.onPlayRollCard(ix);
    }
    else if (v === 'cropPlay') {
      clearSel();
      prompt('🍄 Crop Circles · ¿En qué mazo buscas (30 segundos)?', [
        { label: '🎴 Mazo de PLOT cards', value: 'plot' },
        { label: '👥 Mazo de GROUP cards', value: 'group' }
      ]).then(function (vd) {
        if (!vd) return;
        log('🍄 ' + c.name + ': abres el mazo de ' + (vd === 'plot' ? 'Plot' : 'Group') + ' cards.');
        try { CB.onPlayCropCircles(ix, vd); } catch (e) { log('⚠ ' + e.message); }
      });
    }
    else if (v === 'reactEvent') {
      log('⚡ ' + c.name + ' responde a ' + (evPend.label || 'un suceso') + '. La ventana sigue abierta: despues hay que aplicar el resultado.');
      CB.onPlayEventCard(ix, {});
      if (window.E) window.E.getState();
    }
    else if (v === 'infoEvent') {
      log(c.name + ' solo sirve dentro de una ventana abierta: un ataque declarado (privileged), un rodadero fallido (The Second Bullet) o un suceso de carta (un robo o un descarte de Plot).');
    }
    else if (v === 'infoRoll') {
      log('❓ ' + c.name + ' se juega DESPUÉS de que se tire un dado, antes de que ese efecto se aplique.');
      log('❓ Ahora mismo no hay ningún rodadero pendiente, así que no se puede jugar.');
    }
    else if (v === 'infoCancel') {
      log('ℹ ' + c.name + ' sólo se juega DESPUÉS de que alguien anuncie un Assassination y ANTES de que se tiren los dados.');
      log('ℹ Convierte ese ataque en un fallo automático y da una protección permanente al grupo protegido.');
      log('ℹ Ahora mismo no hay ningún Assassination anunciado, así que no se puede jugar.');
    }
    else if (v === 'plot') {
      clearSel();
      if (!plotNeedsTarget(c)) {
        log('✨ ' + c.name + ': se juega de inmediato, alcanza a TODOS tus grupos que coincidan (no hay un objetivo unico).');
        try { CB.onPlayPlot(ix, null); } catch (e) { log('\u26A0 ' + e.message); }
      } else {
        sel = { mode: 'plotTarget', data: { handIdx: ix } };
        log('\uD83C\uDFAF PASO 2/2 \u2014 clic en el grupo OBJETIVO de este Plot.');
        render(curState);
      }
    }
    else if (v === 'upheaval') {
      clearSel();
      startUpheaval20(ix);
    }
    else if (v === 'combo') { startCombo24(ix); }
    else if (v === 'nwoOne') {
      clearSel();
      startNwoOne16(ix);
    }
    else if (v === 'negate') {
      /* L22: la carta de negacion se juega con E.resolvePendingNegation, NUNCA con
         E.playPlot — la Plot anulada sigue en la mano del actor y el re-ingreso por
         playPlot la borraria dos veces (P1-126) y volveria a abrir la ventana. */
      clearSel(); CB.onResolveNegation('negate', ix);
    }
    else if (v === 'negPass') {
      clearSel(); CB.onResolveNegation('pass');
    }
    else if (v === 'scandal') {
      clearSel();
      sel = { mode: 'scandalRival', data: { handIdx: ix } };
      log('🗞 362 Scandal — PASO 1/2: clic en un grupo de un RIVAL (los grupos de la alineacion elegida perderan las fichas).');
      render(curState);
    }
    else if (v === 'reorg') {
      clearSel();
      sel = { mode: 'reorgFrom', data: { handIdx: ix, moves: [] } };
      log('🔀 354 Reorganization — PASO 1/2: clic en el grupo TUYO que quieres cambiar de maeastre. (0 movimientos = no se reorganiza nada, asi que hace falta al menos uno.)');
      render(curState);
    }
    else if (v === 'spokesman') {
      clearSel();
      sel = { mode: 'spokesmanP', data: { handIdx: ix } };
      log('🎤 051 Celebrity Spokesman — PASO 1/2: clic en la PERSONALITY TUYA que tendra un Poder minimo de 4.');
      render(curState);
    }
    else if (v === 'diet') {
      clearSel();
      sel = { mode: 'dietS', data: { handIdx: ix } };
      log('💊 397 Miracle Diet Plan — PASO 1/2: clic en tu grupo SCIENCE (triplicara su Poder en su proxima accion).');
      render(curState);
    }
    else if (v === 'infoCoverup') {
      log('ℹ 404 Cover-Up: se usa desde la BARRA PENDIENTE que aparece cuando un ataque exitoso golpea un grupo Secret tuyo (o de otro). Convierte ese ataque en fallo (cuesta la accion de otro grupo Secret tuyo) y la carta se descarta.');
    }
    else if (v === 'deckDraw') {
      clearSel();
      log('🃏 ' + c.name + ': gastas la ficha de UN grupo y robas 3 Plot cards de tu mazo (la carta se descarta).');
      try { CB.onPlayDeckManip(ix, {}); } catch (e) { log('⚠ ' + e.message); }
    }
    else if (v === 'deckOpen') { startDeckFlow(ix, c.effect || {}); }
    else if (v === 'goalVictory') {
      clearSel();
      log('🏆 Declaras victoria con ' + c.name + '. Si el objetivo NO se cumple, la carta vuelve a tu mano EXPUESTA.');
      try { CB.onDeclareGoalVictory(ix); } catch (e) { log('⚠ ' + e.message); }
    }
    else if (v === 'discard') CB.onDiscard(ix);
    else if (v === 'info') { log('📜 PLOTS «+10»: NO se juegan solos — durante TU ataque, clic en el Plot de tu mano lo añade como +10.'); log('📜 Plots de META o NWO: se juegan con «✨ Jugar» y quedan colocados a la vista en tu panel.'); log('🏆 CARTAS GOAL: no se juegan. Se REVELAN al declarar victoria y solo puedes tener 1 en mano (2 con «Alternate Goals»). Si el intento falla, la carta vuelve a tu mano expuesta.'); }
  });
}


/* preview + info bar + fx + enciclopedia + bindEvents (reconstrucción) */
var PV = null, lastCix = null;
function infoBar() {
  var b = $('cardInfo');
  if (!b) {
    b = document.createElement('div'); b.id = 'cardInfo';
    var hb = $('handBar');
    if (hb) hb.insertBefore(b, hb.firstChild);
  }
  return b;
}
function resetInfoBar() {
  var b = infoBar();
  b.innerHTML = '<i class="ci-tip">🖱 Pasa el ratón por cualquier carta (tablero o mano) y aquí verás exactamente qué hace.</i>';
}
function writeCardInfo(c) {
  var tl = { illuminati: 'ILLUMINATI', group: 'GRUPO', resource: 'RECURSO', plot: 'PLOT' }[c.type] || c.type;
  var bits = [tl];
  if (c.subtype) bits.push(c.subtype);
  if (c.power != null || c.resistance != null) bits.push('Power ' + (c.power == null ? '–' : c.power) + ' · Resistance ' + (c.resistance == null ? '–' : c.resistance));
  if (c.alignments && c.alignments.length) bits.push('Alineamientos: ' + c.alignments.map(gspan).join(', '));
  infoBar().innerHTML = '<b>' + esc(c.name) + '</b> <span class="ci-meta">' + esc(bits.join(' · ')) + '</span>' +
    (c.text && String(c.text).trim()
      ? '<p class="ci-text">' + esc(String(c.text)) + '</p>'
      : '<p class="ci-none">📜 El texto oficial completo está impreso en la imagen de la carta (hover para verla grande).</p>');
}
function pvSet(cix) {
  if (!PV) return;
  var v = String(cix);
  var key = /^[0-9]+$/.test(v) ? parseInt(v, 10) : v;
  var c = cardOf(key);
  if (!c) return;
  writeCardInfo(c);
  if (lastCix === v) { PV.style.display = 'block'; return; }
  lastCix = v;
  var tl2 = { illuminati: 'Illuminati', group: 'Grupo', resource: 'Recurso', plot: 'Plot' }[c.type] || c.type;
  var meta = '<div class="cp-meta">' + esc(tl2) + (c.subtype ? ' · ' + esc(c.subtype) : '') + '</div>';
  if (c.power != null || c.resistance != null) {
    meta += '<div class="cp-meta"><b>P</b> ' + (c.power == null ? '–' : c.power) +
      ' · <b>R</b> ' + (c.resistance == null ? '–' : c.resistance) +
      ((c.alignments && c.alignments.length) ? ' · <b>' + esc(c.alignments.join(', ')) + '</b>' : '') + '</div>';
  }
  PV.innerHTML = '<img src="' + thumbSrc(c) + '" alt="">' +
    '<div class="cp-n">' + esc(c.name) + '</div>' + meta +
    (c.text ? '<div class="cp-t">' + esc(String(c.text)) + '</div>' : '');
  PV.style.display = 'block';
}
function movePreview(ev) {
  if (!PV || PV.style.display !== 'block') return;
  var x = Math.min(window.innerWidth - 310, ev.clientX + 18);
  var y = Math.min(window.innerHeight - PV.offsetHeight - 12, ev.clientY + 16);
  PV.style.left = Math.max(6, x) + 'px';
  PV.style.top = Math.max(6, y) + 'px';
}
function hidePreview() { if (PV) PV.style.display = 'none'; lastCix = null; resetInfoBar(); }

/* ---------- P1-073 / M2: CAPA DE LECTURA DE LA MANO (estilo MTGA) ----------
 * POR QUE ESTA FUERA DE #handBar Y NO ES EL TOOLTIP #cardPreview:
 *  1) La REGLA DE ORO de #handBar (ver comentario en style.css) es que su ALTURA sea
 *     constante. El texto impreso de una carta ocupa un alto arbitrario, asi que no
 *     puede vivir dentro de la barra: si viviera, cada hover cambiaria la altura de la
 *     barra -> las cartas se redimensionarian bajo el cursor -> otro mouseover -> bucle
 *     de parpadeo. Por eso #cardPeek es position:fixed y vive fuera del flujo.
 *  2) El tooltip #cardPreview sigue al raton y muestra la imagen a 170px: es un tooltip,
 *     no una lupa. MTGA ancla la ampliacion a la carta y deja el texto en un panel fijo.
 *     Para la mano se usa SOLO #cardPeek (M2); #cardPreview sigue sirviendo al tablero.
 * DEDUPLICACION OBLIGATORIA: se cachea la carta en PEEK_CIX y solo se reescribe el
 * innerHTML cuando cambia. Sin eso, mouseover (que salta en cada transicion de elemento
 * bajo el cursor) reconstruye el DOM decenas de veces por segundo. */
/* ---------- P1-074 / M3: DESGLOSE DE MECANICA DE LA CARTA ----------
 * QUE HACE ESTE BLOQUE Y POR QUE:
 * El jugador pasa el raton por la mano y, hasta ahora, solo veia el texto impreso (que es
 * OCR) y los P/R. Con eso no puede saber QUE PAGA, A QUIEN VA ni QUE HACE. Este bloque
 * responde a las tres preguntas desglosando los campos ESTRUCTURADOS del dataset:
 * `c.effect.kind` + el resto de claves de `c.effect`, y `c.goal` para los Illuminati.
 *
 * PROHIBIDO.parsear `c.text` con regex (regla 2 de plan.md: no inventar la mecanica).
 * `c.effect.kind` es la verdad porque es exactamente lo que despacha `engine.js`. Las
 * tablas de abajo se levantaron leyendo las 421 cartas del dataset, no de memoria.
 *
 * HONESTIDAD DE LAS ETIQUETAS: los alineamientos y atributos se imprimen en INGLES
 * (peaceful, violent, bank, computer...) porque asi estan en el dataset y asi estan
 * impresos en las cartas. Solo se traducen las etiquetas ESTRUCTURALES (Que pagas /
 * A quien va / Que hace / Cuando acaba / Condiciones). Para que ninguna frase diga mas de
 * lo que el dato afirma, toda clave de `c.effect` que la tabla NO declare se imprime
 * igualmente al final con su nombre crudo y su valor, marcada como dato sin glosa.
 * Y `statusHtml` avisa, carta por carta, del estado real de la mecanica en el motor.
 *
 * Las clases CSS (.pk-eff, .pk-effline, .pk-warn, .pk-none) ya existen desde M1. */
var EFF_SEC = {
  coste: 'Que pagas', obj: 'A quien va', eff: 'Que hace',
  fin: 'Cuando acaba', modo: 'Condiciones'
};
/* Las 48 familias de mecanica que declara el dataset (45 mecánicas + 3 sinPseudo). */
var KIND_ES = {
  resource_recover: 'Recupera un Resource destruido/descartado (Cover of Darkness)',
  declared_noop: 'Carta declarada sin efecto (subsistema no disponible)',
  /* L35 — familia buffs estaticos/duales (P1-166). */
  clipper_chip: '+2 de Poder a todos tus Government groups (descartado si no queda ninguno)',
  midas_mill: 'Illuminati +2 de Poder y Poder Global, o enlazado a un grupo Coastal',
  kells_boost: 'Illuminati +1, o enlazado a un grupo Magic que actuara dos veces por turno',
  saucer_def: '+10 vs destruir/asesinar a su Personality, o takeover extra de Resource por turno',
  spokesman_link: 'Enlaza tu Personality a un Organization apto: su Poder sube a 4',
  corporate_double: 'Tus Corporate groups con Poder 4+ cuentan doble hacia tu total de grupos',
  light_no_opposed: 'Las alineaciones opuestas dejan de afectar control y destruir',
  solidarity_x2: 'Duplica la Resistencia de TODOS los grupos',
  /* L36 — familia acciones de Resource (P1-167). */
  bigfoot_cancel: 'Cancela una accion de un grupo Media, o +3 a Control de grupos Green',
  hallu_cancel: 'Cancela la accion de un Personality, o +3 a Destruirlo',
  ness_cancel: 'Cancela la accion de un lugar Coastal, +4 a Destruirlo o +4 a su Disaster',
  froggod_interfere: 'Abre la interferencia de tus grupos en un ataque privilegiado',
  arewe_cancel: 'Cancela una accion/uso especial del objetivo (instantaneo)',
  massmurder_tokens: 'Deja sin fichas de accion a un grupo Media',
  miracledietplan: 'Triplica el Poder de la proxima accion de un Science tuyo y deja sin fichas a un grupo rival',
  /* L37 — familia reactivas (P1-168). */
  coverup_react: 'Convierte en FALLO el ataque exitoso contra un grupo Secret (ventana tras resolver)',
  ark_note: 'Nota bajo un grupo tuyo: si lo destruyen, cuenta para tus Goals y el destructor cae (o pierde un grupo si es Illuminati)',
  grail_note: 'Nota bajo un Place tuyo: ataques de destruir contra el sitio fallan automaticamente',
  serum_link: 'Roba la Personality recien puesta en juego; queda inmortal y +5 vs destruir',
  soulburner_hook: 'Roba Plots del mazo cuando un rival captura (1) o destruye (2) tus grupos',
  brain_draw: 'Roba 1 Plot extra al destruir un grupo; no puedes controlar Peaceful',
  backlash_undo: 'Deshace UN cambio de Power/Resistencia hecho por un Plot al objetivo (instantaneo)',
  /* L38 — familia ataques y takeovers (P1-169). */
  annual_strike: 'Instant Attack (12/9) contra un Organization tras un Place destruido/devastado',
  bimbo_strike: '+5 privileged (Media libre) Attack to Destroy a un Personality; queda deshonrado',
  blitz_token: 'Ficha extra al grupo recien capturado (actua el mismo turno)',
  stars_takeover: 'Takeover automatico de una Resource de tu mano (coste Magic/Illuminati)',
  march_substitute: 'Sustituye UNA accion requerida (cuesta el Plot superior de tu mazo; 1 vez/turno)',
  faction_boost: '+5 al ataque en curso contra el grupo del que tienes un duplicado (no es accion)',
  /* L40 — reglas oficiales finales (P1-171). */
  vultures_grab: 'Tras un takeover fallido desde la mano de un rival, la carta descartada va a TU mano',
  hat_trick: 'En vez de descartar el Plot que acabas de usar, descarta Hat Trick y el Plot vuelve a tu mano',
  offer_refuse: 'Al principio de tu turno: 1-2 Plots extra a cambio de tu robo de Grupo',
  tax_reform: 'El IRS grava 1 Plot de cada jugador al principio de cada turno tuyo (continuo)',
  xanadu_loyal: 'Lealtad eterna: los duplicados no dan bonus al atacar a este grupo',
  corruption_relief: 'Tras un Relief a un area devastada: sin nuevo Relief hasta pasado tu proximo turno',
  /* L39 — familia especiales (P1-170). */
  eliza_link: 'Grupo Computer/Network con una accion extra por turno (crash con 11/12)',
  unmasked_illum: 'Cambia tu carta de Illuminati por otra de tu mano',
  niceidea_steal: 'Roba la Goal card de un rival (accion de Illuminati)',
  attack_privilege: 'Modificar el privilegio de un ataque en curso',
  combo_attack: 'Combinar dos ataques del mismo tipo sobre el mismo objetivo',
  illu_special: 'Poder especial de Illuminati', align_edit: 'Editar alineamientos',
  align_rule: 'Regla de alineamiento', angst: 'Angustia', assassination: 'Asesinato',
  attack_boost: 'Refuerzo de ataque', bodyguard: 'Guardia de corps', boost10: 'Refuerzo de +10',
  bribery: 'Soborno', bulk_power: 'Cambio de Poder en bloque', computervirus: 'Virus informatico',
  deck_manip: 'Manipulacion de mazo y robo', def_triple: 'Triplica la defensa',
  dictatorship: 'Dictadura', disaster: 'Desastre', draw_hook: 'Robo por gancho',
  disaster_defence: 'Defensa contra Disasters',
  dup_enabler: 'Habilita jugar un duplicado', embezzlement: 'Malversacion',
  dup_payoff: 'Anula el duplicado de un rival', resource_forge: 'Duplicar un recurso unico',
  plot_negate_steal: 'Anula la Plot y te la quedas',
  /* L31 — familia robo-extra: Fraternal Orders, Pentagon, PMM, LYHF y Senate. */
  fraternal_draw: 'Roba un Grupo gastando la accion del grupo',
  corporate_extra_draw: 'Robo extra de Plot por grupo Corporate',
  linked_token_source: 'Da una ficha extra al grupo ligado',
  feud_pick: 'Pelea: el rival descarta una de dos',
  turn_start_lock: 'Bloquea el turno del rival',
  controller_token_if: 'Ficha extra para el grupo que la controla si es Corporate',
  self_tokens_double: 'Actua con dos fichas de accion por turno',
  communist_bonuses: 'Bonos de ataque y defensa contra grupos Communist',
  atk_bonus: 'Bonos de ataque contra grupos por alineación/atributo (o para todo el dueño)',
  def_bonus: 'Bonos de defensa contra ataques hechos o ayudados por ciertos grupos',
  combo_bonus: 'Bonos de ataque y de defensa (las dos mitades en una carta)',
  attack_immune: 'Inmune a ataques de ciertos grupos (o protege a quienes indica)',
  power_grant: 'Concede Poder a los grupos de tu estructura que califican',
  power_per_count: 'Poder creciente por cada grupo aliado que cuenta',
  group_action: 'Accion de grupo activa (gasta su ficha)',
  hand_limit_bonus: 'Amplia el limite de Plot en mano mientras se le controle',
  undergroundnewspapers: 'Robas una Plot al ayudar a destruir',
  power_if_card: 'Poder alternativo segun otra carta en juego',
  punk_ban_aids: 'Veta las ayudas Weird/Liberal al objetivo',
  opec_roll: 'Fija su Poder con 2d6-2 al empezar el turno',
  nephews: 'Al empezar el turno: 2d6; con 6 o menos, 1 robo extra de cualquiera de tus mazos (Unlimited)',
  comics_zero: 'Baja a 0 la Resistance del objetivo Weird',
  eff_shield: 'Dobla el Poder de los defensores Computer',
  kkk_double: 'Los grupos Violent del ataque doblan su Poder',
  pollster_shield: 'Anula penalizaciones de alineacion contrarias',
  puppet_align: 'Modifica las alineaciones de sus titeres',
  master_protect: 'Protege a su master de la captura',
  attack_immune: 'Inmune a ataques de ciertos grupos',
  power_grant: 'Concede Poder a los grupos de tu estructura que califican',
  power_per_count: 'Poder creciente por cada grupo aliado que cuenta',
  combo_bonus: 'Bonos de ataque y de defensa (las dos mitades en una carta)',
  free_interfere: 'Puede participar sin alineacion en los ataques que indica',
  atk_flip: 'Sustituye penalizaciones de alineacion por bonus',
  aid_power: 'Bono al Poder aportado al apoyar un ataque',
  no_goal_destroy: 'Destruirla no cuenta para ninguna meta de victoria',
  weird_refuel: 'Descarta una Plot y recarga la accion de un grupo que ya actuo',
  market_strip: 'Quita las fichas de un grupo Corporate y de los Banks',
  extra_takeover: 'Segundo takeover automatico; tu turno termina',
  disaster_mod: 'Dos fichas; +10/-4 a Hurricane, Rain of Frogs o Tornado; +4/-2 a otros ataques a Destroy contra Places',
  plot_cache: 'Esconde una Plot bajo el grupo (Texas)',
  stay_dead: 'Un grupo destruido ya no puede revivir',
  counterspell: 'Destruye un Resource Magic durante un ataque',
  head_jar: 'Salva a una Personality de un asesinato',
  cyborg_link: 'Dobla el Poder de un grupo Violent',
  hidden_city: '+2 Poder y Poder Global del Illuminati',
  necro_link: 'Dobla Poder Violent/Magic; un 11-12 destruye al grupo',
  sucked_burst: 'x4 Poder para una accion; luego se destruye',
  world_war: 'Naciones atacantes con Poder triple',
  clone_revive: 'Restaura a una Personality asesinada (accion del grupo)',
  angel_reroll: 'Repite fallos de control del anfitrion y exitos contra tus Peaceful',
  censor_boost: '+15 y Privilegiado: Media atacada por Straight/Conservative/Government',
  mask_join: 'El grupo Magic entra tras los dados si su Poder cambia el resultado',
  rich_boost: '+10 y Privilegiado: Media contra un objetivo de Power 6+',
  thor_boost: '+2 a un grupo Government/Violent en ataque o defensa vs Destroy',
  lips_undo: 'Convierte el ataque exitoso contra tu Personality en fallo',
  rogue_boost: '+5 al control de Nations; una vez +10 destruyendo un Place',
  sweepstakes_link: '+4 permanente a los ataques de control de la Personality rica',
  bronze_keep: 'Al fallar el takeover de mano, la carta vuelve a tu mano',
  force_align: 'Forzar Alineamiento', force_discard_exposed: 'Descartar carta expuesta',
  group_boost_timed: 'Refuerzo de grupo temporal', link_effect: 'Efecto ligado a una carta',
  messiah: 'El Mesias', mistakenidentity: 'Identidad equivocada',
  mothersmarch: 'La marcha de las madres', murphyslaw: 'La ley de Murphy',
  peek_block: 'Mirar y bloquear', peek_expose: 'Mirar y exponer', peek_rob: 'Mirar y robar',
  peek_steal: 'Mirar y robar la carta',
  /* L26 — las tres quitan Plot cards a un rival, cada una de una manera. */
  peek_discard: 'Mirar y hacer que descarte una', peek_choice: 'Obligar a elegir y decidir a ciegas',
  deck_burn: 'Quemar las tres de cima', power_increase: 'Aumentar Poder',
  resource_effect: 'Manipulacion de Resources',
  res_attack_bonus: 'Bono de ataque con un Resource',
  privileged_attack: 'Ataque Privilegiado', res_nullify: 'Anular Recurso',
  resistance_increase: 'Aumentar Resistencia', resource_destroy: 'Destruir Recurso',
  second_bullet: 'Segunda bala', stealing_the_plans: 'Robar los planos',
  takeover_return: 'Devolver un Takeover', talisman: 'Talisman', timewarp: 'Distorsion temporal',
  token_gift: 'Regalar action tokens', token_strip: 'Quitar action tokens',
  token_wither: 'Action tokens marchitos', tripled_once: 'Triplicar una vez',
  turn_control: 'Manipulacion de turno',
  structure_reorg: 'Reorganizacion de la estructura',
  global_discard: 'Descarte global',
  control_arrows: 'Flechas de control',
  nwo_discard_one: 'Descartar UNA carta New World Order',
  nwo_discard_all: 'Descartar TODAS las cartas New World Order',
  secret_expose: 'Exponer un grupo Secret',
  token_strip_aligned: 'Escandalo: quitar fichas por alineacion',
  plot_negate_prev: 'Negar la Plot recien jugada (Hoax / Secrets Man)',
  plot_negate_computer: 'Negar una Plot de Computers (Computer Security)',
  turn_start_block: 'Bloquear el inicio de turno', unverified: 'Mecanica sin mapear',
  ability_unverified: 'Habilidad sin mapear',
  fnord: 'Repetir una tirada propia (paga: cima del mazo de Grupos o 2 Grupos de la mano)',
  cropcircles: 'Buscar en un mazo entero y llevarte lo que te toque (coste: accion de un grupo Magic)',
  goal: 'Meta'
};
/* vEs: imprime cualquier valor del dataset en una sola linea legible. */
function vEs(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(function (x) { return vEs(x); }).join(', ');
  if (typeof v === 'boolean') return v ? 'si' : 'no';
  return String(v);
}
/* Una entrada de `moves` (las 19 variantes reales: align/aligns/attr/attrs + power/
 * resistance + become/maxPower/notAligns/subtype/scaleBy). */
function movedEs(m) {
  var out = [];
  if (m.aligns && m.aligns.length) out.push('grupos <b>' + esc(m.aligns.join(' + ')) + '</b>' + (m.match === 'all' ? ' a la vez' : ''));
  else if (m.attrs && m.attrs.length) out.push('grupos con atributo <b>' + esc(m.attrs.join(' o ')) + '</b>');
  else if (m.align) out.push('grupos <b>' + esc(m.align) + '</b>');
  else if (m.attr) out.push('grupos con atributo <b>' + esc(m.attr) + '</b>');
  else out.push('todos los grupos');
  if (m.notAligns && m.notAligns.length) out.push('que <b>no</b> sean ' + esc(m.notAligns.join(' ni ')));
  if (m.subtype) out.push('de subtipo ' + esc(m.subtype));
  if (m.maxPower != null) out.push('con Poder maximo ' + m.maxPower);
  if (m.become) out.push('pasan a <b>' + esc(m.become) + '</b>');
  var d = [];
  if (m.power != null) d.push((m.power >= 0 ? '+' : '') + m.power + ' Poder');
  if (m.resistance != null) d.push((m.resistance >= 0 ? '+' : '') + m.resistance + ' Resistencia');
  if (d.length) out.push(d.join(', '));
  if (m.scaleBy) out.push('escalado por cada <b>' + esc(m.scaleBy.align || '') + '</b> tuyo (' + esc(m.scaleBy.count || 'propio') + ')');
  return out.join(' · ');
}
function movesEs(v) { return (v || []).map(function (m) { return movedEs(m); }).join('<br>'); }
/* `power` es numero o array de {value, ifAttr, ifNames}. */
function powEs(v) {
  if (typeof v === 'number') return (v >= 0 ? '+' : '') + v + ' Poder';
  if (!Array.isArray(v)) return '';
  return v.map(function (x) {
    var t = [];
    if (x.value != null) t.push((x.value >= 0 ? '+' : '') + x.value + ' Poder');
    if (x.ifAttr) t.push('si el objetivo tiene atributo <b>' + esc(vEs(x.ifAttr)) + '</b>');
    if (x.ifNames) t.push('si es <b>' + esc(vEs(x.ifNames)) + '</b>');
    return t.join(' ');
  }).join('<br>');
}
/* `bonus` es un OBJETO en el dataset (verificado: Array.isArray -> 0 cartas), pero se
 * contemplan las dos formas por si el generador cambia. */
function bonusEs(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(function (b) { return bonusEs(b); }).join('<br>');
  var out = [];
  if (v.control != null) out.push('+<b>' + v.control + '</b> de Control');
  if (v.destroy != null) out.push('+<b>' + v.destroy + '</b> al destruir');
  if (v.anyDestroy != null) out.push('+<b>' + v.anyDestroy + '</b> ante cualquier destruccion');
  if (v.targetAttr) out.push('contra atributo <b>' + esc(vEs(v.targetAttr)) + '</b>');
  if (v.targetAlign) out.push('contra Alineamiento <b>' + esc(vEs(v.targetAlign)) + '</b>');
  if (v.includesInstant) out.push('tambien contra Instant');
  return out.join(' · ');
}
function altUseEs(v) {
  if (!v || typeof v !== 'object') return 'uso alternativo: ' + esc(vEs(v));
  var out = ['uso alternativo como <b>' + esc(v.kind || vEs(v)) + '</b>'];
  if (v.targetAttr) out.push('contra atributo <b>' + esc(vEs(v.targetAttr)) + '</b>');
  if (v.targetNames) out.push('contra <b>' + esc(vEs(v.targetNames)) + '</b>');
  var b = bonusEs(v.bonus); if (b) out.push(b);
  return out.join(' · ');
}
function onPlayEs(v) {
  if (v && v.stripActionFromNames) return 'al jugarse, <b>' + esc(vEs(v.stripActionFromNames)) + '</b> pierde(n) su accion';
  return 'al jugarse: ' + esc(vEs(v));
}
function destroyOnlyEs(v) {
  if (!v || typeof v !== 'object') return 'solo destructivo: ' + esc(vEs(v));
  var out = [];
  if (v.aligns) out.push('solo puede destruir Alineamientos <b>' + esc(vEs(v.aligns)) + '</b>');
  out.push('puede destruir un Illuminati rival: <b>' + (v.allowRivalIlluminati ? 'si' : 'no') + '</b>');
  return out.join(' · ');
}
function boostBySubtypeEs(v) {
  if (!v || typeof v !== 'object') return esc(vEs(v));
  var out = [];
  if (v.personality != null) out.push('+<b>' + v.personality + '</b> a Personality');
  if (v.other != null) out.push('+<b>' + v.other + '</b> a los otros');
  return out.join(' · ');
}
function defenseBonusEs(v) {
  if (v && typeof v === 'object' && v.anyAttack != null) return 'defensa ante cualquier ataque: <b>+' + v.anyAttack + '</b>';
  return 'defensa: <b>+' + esc(vEs(v)) + '</b>';
}
function hookEs(v) {
  if (!v || typeof v !== 'object') return esc(vEs(v));
  var out = [];
  if (v.deck) out.push('al revelar el mazo: <b>' + esc(vEs(v.deck)) + '</b>');
  if (v.pick != null) out.push('roba <b>' + v.pick + '</b>');
  if (v.rest) out.push('el resto: <b>' + esc(vEs(v.rest)) + '</b>');
  if (v.alt) out.push('alternativa: <b>' + esc(vEs(v.alt)) + '</b>');
  return out.join(' · ');
}
/* Las 100 claves reales de `c.effect` (de 103; se excluyen `kind` = encabezado, `t` =
 * texto impreso verbatim que ya sale arriba, y `code` = identificador interno del
 * Illuminati). Formato: [clave, seccion, plantilla]; %s se sustituye por el valor
 * escapado. El orden de las entradas es el orden en que se imprimen: coste, obj, eff,
 * fin, modo. */
var FIELD_ES = [
  ['mode','modo: <b>revoke</b> (niega el privilegio existente) o <b>grant_plus</b> (lo concede y suma un bonus)'],
  ['eitherSide','el ataque puede ser de cualquiera de los dos bandos, incluso tuyo'],
  ['needsPrivilege','solo tiene efecto si el ataque en curso ya es privilegiado'],
  ['costActionOneGroup','jugar la Plot es gratis, pero la interferencia cuesta 1 ficha de accion de un grupo tuyo'],
  ['noReinstate','el privilegio NO se puede reinstate: <b>the privilege may not be reinstated</b>'],
  ['permanentRevoke','la revocacion es permanente para ese ataque'],
  ['grantPrivilege','concede el privilegio a un ataque que no lo tenia'],
  ['noPrivilegeQuota','no consume el cupo de ataques privilegiados de la faccion'],
  ['payAttr', 'coste', 'un <em>action token</em> de un grupo con atributo <b>%s</b>'],
  ['payAttrAny', 'coste', 'un <em>action token</em> de un grupo con atributo <b>%s</b>'],
  ['payAlign', 'coste', 'un <em>action token</em> de un grupo <b>%s</b>'],
  ['payAnyGroup', 'coste', 'un <em>action token</em> de cualquier grupo'],
  ['payPower', 'coste', 'un grupo con Poder <b>%s</b>'],
  ['payMinPower', 'coste', 'un grupo con Poder minimo <b>%s</b>'],
  ['payIllum', 'coste', 'una accion de tu Illuminati'],
  ['payGroupAction', 'coste', 'la accion de un grupo'],
  ['payShareAlign', 'coste', 'un grupo con el mismo Alineamiento que tu'],
  ['payNotTheAttackers', 'coste', 'algo que no sean los grupos atacantes'],
  ['illumToken', 'coste', 'un <em>action token</em> de tu Illuminati'],
  ['illumTokenAll', 'coste', 'un <em>action token</em> de CADA uno de tus Illuminati'],
  ['illumCode', 'coste', 'un <em>action token</em> del Illuminati <b>%s</b>'],
  ['illumAction', 'coste', 'gasta la accion de tu Illuminati'],
  ['actionTokens', 'coste', '<b>%s</b> action tokens'],
  ['requireActionFromAttr', 'coste', 'la accion debe venir de un grupo con atributo <b>%s</b>'],
  ['costTopGroupOr2', 'coste', 'la repeticion se paga descartando la <b>cima del mazo de Grupos</b> o <b>2 Grupos de la mano</b>'],
  ['stealToHand', 'coste', 'la Plot anulada va a tu mano en vez de descartarse'],
  ['gapDiscard', 'coste', 'ademas descarta la cima de tus mazos de Plots y de Groups'],
  ['linkMul', 'eff', 'dobra el Poder del grupo anfitrion'],
  ['satelliteMod', 'eff', 'modifica ataques a Destroy contra Places (+4/-2, gasta 1 ficha)'],
  ['requiresActionFrom', 'coste', 'la accion debe venir de <b>%s</b>'],
  ['needsAssassination', 'coste', 'ademas exige un Asesinato'],
  ['requiresPlotDiscard', 'coste', 'ademas exige descartar un Plot'],
  ['minPower', 'coste', 'un grupo con Poder minimo <b>%s</b>'],

  ['target', 'obj', 'objetivo: <b>%s</b>'],
  ['targetAttr', 'obj', 'solo grupos con atributo <b>%s</b>'],
  ['targetAlign', 'obj', 'solo grupos <b>%s</b>'],
  ['targetCardId', 'obj', 'solo la carta <b>%s</b>'],
  ['targetSubtype', 'obj', 'solo subtipo <b>%s</b>'],
  ['targetSubtypes', 'obj', 'solo subtipos: <b>%s</b>'],
  ['giftAttr', 'obj', 'regala tokens a un grupo con atributo <b>%s</b>'],
  ['giftAlign', 'obj', 'regala tokens a un grupo <b>%s</b>'],
  ['stripAttr', 'obj', 'quita tokens a grupos con atributo <b>%s</b>'],
  ['stripPlayers', 'obj', 'afecta a <b>%s</b> jugador(es)'],
  ['witherAttr', 'obj', 'los grupos con atributo <b>%s</b> pierden sus tokens'],
  ['atkType', 'obj', 'ataque de tipo <b>%s</b>'],
  ['alignFromTarget', 'obj', 'toma el Alineamiento del objetivo'],
  ['addAlign', 'obj', 'añade el Alineamiento <b>%s</b>'],

  ['value', 'eff', 'valor <b>%s</b>'],
  ['boostValue', 'eff', 'bonificacion <b>%s</b>'],
  ['boostVsDictatorship', 'eff', 'bonificacion contra Dictadura: <b>%s</b>'],
  ['boostBySubtype', 'eff', boostBySubtypeEs],
  ['mul', 'eff', 'multiplica por <b>%s</b>'],
  ['stat', 'eff', 'estadistica afectada: <b>%s</b>'],
  ['power', 'eff', powEs],
  ['moves', 'eff', movesEs],
  ['bonus', 'eff', bonusEs],
  ['destroyBonus', 'eff', 'defensa contra destruccion: <b>+%s</b>'],
  ['assassinationBonus', 'eff', 'defensa contra Asesinato: <b>+%s</b>'],
  ['defenseBonus', 'eff', defenseBonusEs],
  ['destroyMargin', 'eff', 'margen de destruccion <b>%s</b>'],
  ['baseBonus', 'eff', 'bonificacion base <b>%s</b>'],
  ['perChurch', 'eff', '<b>%s</b> por cada Iglesia que controles'],
  ['churchAttr', 'eff', 'cuenta como Iglesia si tiene el atributo <b>%s</b>'],
  ['grantAttr', 'eff', 'concede el atributo <b>%s</b>'],
  ['forceAlign', 'eff', 'fuerza el Alineamiento a <b>%s</b>'],
  ['alignMag', 'eff', 'trata a los grupos <b>%s</b> como si fueran Magia'],
  ['align', 'eff', 'afecta a grupos <b>%s</b>'],
  ['dupOf', 'eff', 'permite jugar un duplicado de <b>%s</b>'],
  ['drawPlot', 'eff', 'roba <b>%s</b> Plot(s)'],
  ['drawPlotAtStart', 'eff', 'roba un Plot al empezar tu turno'],
  ['drawPlotOnDestroy', 'eff', 'al destruirla, roba un Plot'],
  ['maxTotal', 'eff', 'maximo <b>%s</b> en total'],
  ['bonusMaxPerGroup', 'eff', 'maximo <b>%s</b> de bonus por grupo'],
  ['burnMax', 'eff', 'quema como maximo <b>%s</b> cartas'],
  ['canExposeAll', 'eff', 'puede exponer todas las cartas secretas'],
  ['canTakeResource', 'eff', 'puede tomar tambien un Recurso'],
  ['handTypes', 'eff', 'solo cartas de mano de tipo: <b>%s</b>'],
  ['addSummonerPower', 'eff', 'el convocante suma <b>%s</b> de Poder'],
  ['border', 'eff', 'afecta al umbral de <b>%s</b>'],
  ['per', 'eff', 'por cada <b>%s</b> se resuelve otra vez'],
  ['scope', 'eff', 'alcance: <b>%s</b>'],

  ['untilNextTurn', 'fin', 'el efecto dura hasta el proximo turno'],
  ['untilCurrentTurn', 'fin', 'el efecto dura solo hasta el final de este turno'],
  ['mode', 'fin', 'modo de lasting: <b>%s</b>'],

  ['instant', 'modo', 'es <b>Instant</b>: se responde antes de que resuelva'],
  ['anyTime', 'modo', 'puede jugarse en cualquier momento'],
  ['ownTurn', 'modo', 'solo en tu propio turno'],
  ['ownToo', 'modo', 'tambien puede aplicarse a tus propios grupos'],
  ['illumOnly', 'modo', 'solo lo puede usar tu propio Illuminati'],
  ['illumOrSecretAlign', 'modo', 'tu Illuminati o un Alineamiento secreto'],
  ['notDuringPrivileged', 'modo', 'no durante un Ataque Privilegiado'],
  ['noDictatorship', 'modo', 'no funciona contra Dictadura'],
  ['destroyOnly', 'modo', destroyOnlyEs],
  ['onPlay', 'modo', onPlayEs],
  ['hook', 'modo', hookEs],
  ['altUse', 'modo', altUseEs],
  ['rejectAttr', 'modo', 'rechaza objetivos con atributo <b>%s</b>'],
  ['requireAttr', 'modo', 'el objetivo debe tener el atributo <b>%s</b>'],
  ['requireAttrAny', 'modo', 'el objetivo debe tener uno de estos atributos: <b>%s</b>'],
  ['victimMayBeAided', 'modo', 'la victima puede recibir ayuda al ser atacada'],
  ['attackIsMagic', 'modo', 'cuenta como ataque Magia'],
  ['magicOnlyIfCasterHasMagic', 'modo', 'solo cuenta como Magia si el atacante tiene <b>%s</b>'],
  ['mayAddPowerFromAligns', 'modo', 'puede anadir Poder de sus Alineamientos'],
  ['alsoBlocks', 'modo', 'ademas bloquea el ataque rival'],
  ['privilegedPerTurn', 'modo', 'Ataque Privilegiado <b>%s</b> vez por turno'],
  ['keepOnFailedControl', 'modo', 'permanece en juego aunque falle el Control'],
  ['organizeAtEndOfTurn', 'modo', 'reorganizas al final de cada turno'],
  ['ownTurnOnly', 'modo', 'solo se juega en TU turno (no "at any time")'],
  ['movesRequired', 'modo', 'tienes que elegir al menos un grupo al que cambiar de maeastre'],
  ['freeMoving', 'modo', 'mover grupos NO cuesta 1 accion (es el efecto de la carta)'],
  ['immuneToAligns', 'modo', 'inmune a estos Alineamientos: <b>%s</b>'],
  ['plotHandLimit', 'modo', 'limita tu mano a <b>%s</b> Plot(s)'],
  ['tokensNotSameAttack', 'modo', 'los tokens no cuentan para el mismo ataque'],
  ['twice', 'modo', 'se resuelve dos veces'],
  ['addPerRivalNamed', 'modo', 'Poder extra por rival nombrado (<b>%s</b>)'],
  ['costsNoAction', 'modo', 'ninguno de sus usos cuenta como accion'],
  ['targetAnyOwner', 'obj', 'cualquier Resource en juego, sea de quien sea'],
  ['cancelsPair', 'modo', 'si se juega otro igual seguido, ambos se cancelan'],
  ['needsActionFromTarget', 'coste', 'la accion la aporta el grupo que la usa'],
  ['linksToTarget', 'modo', 'esta carta se enlaza al grupo'],
  ['targetOwnGroup', 'obj', 'un grupo tuyo'],
  ['byIlluminati', 'eff', 'si la usa tu Illuminati: <b>%s</b>'],
  ['byOtherGroup', 'eff', 'si la usa otro grupo: <b>%s</b>'],
  ['needsAction', 'coste', 'necesita una accion'],
  ['targetAnyRivalResource', 'obj', 'cualquier Resource de un rival'],
  ['roll', 'eff', 'tira <b>%s</b>'],
  ['on1', 'eff', 'al salir <b>1</b>: <b>%s</b>'],
  ['on2to5', 'eff', 'al salir <b>2-5</b>: <b>%s</b>'],
  ['on6', 'eff', 'al salir <b>6</b>: <b>%s</b>'],
  ['unique', 'modo', 'Unica: solo puede existir una copia'],
  ['stash', 'modo', 'guarda Resources escondidos bajo ella'],
  ['firstPlay', 'modo', 'al jugarla por primera vez: <b>%s</b>'],
  ['canHideNewResources', 'modo', 'puedes esconderle Resources nuevos'],
  ['mustExposeBeforeUse', 'modo', 'no se usan hasta exponerlos'],
  ['exposeOnce', 'modo', 'una vez expuestos siguen expuestos'],
  ['rivalsCannotSeeInside', 'modo', 'los rivales no pueden ni mirar lo de dentro'],
  ['goesWithIt', 'modo', 'si la capturan o destruyen, lo de dentro se va con ella'],
  ['printedRestrict', 'modo', 'el impreso pide: <b>%s</b> (limite declarado, ver §64)'],
  ['defenseBonus','eff','+<b>%s</b> de defensa contra cualquier Disaster (no toca el Poder del Place)'],
  ['freeAction','coste','jugarla es una <b>accion gratis</b>'],
  ['anyDisaster','eff','vale contra <b>cualquier</b> Disaster'],
  ['reliefPending','modo','el Place recibe <b>Relief</b> automatico'],
  ['reliefUntil','modo','el Relief llega <b>%s</b>'],
  ['triplesPower','eff','<b>triplica</b> el Poder del Place'],
  ['onlyThisDefense','modo','solo para <b>esta una</b> defensa'],
  ['exceptDisasters','eff','<b>NO</b> protege de: <b>%s</b>'],
  ['orSacrificeTopPlot','coste','o sacrificando la carta superior de tu mazo de Plots, <b>sin mirarla</b>'],
  ['aidAttr','obj','solo los grupos <b>%s</b> pueden oponerse'],
  ['printedCostAbsent','modo','el impreso <b>no dice coste</b>: se juega sin cobrar nada (limite declarado, ver 65)'],
  ['oncePerTurn','modo','<b>una vez por turno</b>'],
  ['boostsDisasters','eff','+<b>%s</b> al Poder de cualquier carta Disaster'],
  ['boostsDestroyAttack','eff','+<b>%s</b> al Poder de cualquier ataque a DESTRUIR un Place'],
  ['globalWhileInPlay','modo','alcance <b>global</b> mientras la carta este en juego'],
  ['windowTurnStart','modo','solo se juega en la ventana del <b>comienzo</b> del turno de un rival'],
  ['interruptTarget','obj','el turno que se interrumpe es el de un <b>rival</b>'],
  ['allGroupsGetTokens','eff','todos tus grupos reciben <b>1</b> ficha de accion'],
  ['noDrawForAnyReason','eff','no puedes robar Plot ni Grupo <b>por ningun motivo</b>'],
  ['oncePerGamePerPlayer','modo','<b>una sola vez</b> por partida y por jugador'],
  ['returnTurnAfter','fin','al terminar tu turno vuelve al jugador interrumpido'],
  ['unlessSomeoneWins','fin','salvo que alguien <b>ya haya ganado</b>'],
  ['costMode','coste','COSTE de esta carta: <i>power6</i> = Poder COMBINADO de grupos con ficha; <i>illumAllOrDiscard2</i> = todas las fichas de tu Illuminati O descartar N Plot de la cima; <i>groupOrIllum</i> = accion de un grupo con el atributo indicado, o de tu Illuminati si es el indicado'],
  ['discardsBoth','fin','los DOS Plots van al descarte, incluida la Plot anulada'],
  ['reaction','modo','carta de REACCION: solo se juega inmediatamente despues de que un rival juegue una Plot'],
  ['altCost','coste','<b>coste alternativo</b> printed, distinto del principal'],
  ['topDiscard','coste','ademas descarta <b>%s</b> Plot de la cima de TU mazo'],
  ['negateAnyPlot','eff','anula <b>cualquier</b> Plot'],
  ['illumTokenAll','coste','gasta <b>TODAS</b> las fichas de accion de tu Illuminati (minimo 1)'],
  ['oncePerTurn','modo','su ACCION se puede usar <b>una vez por turno</b>'],
  ['boostByAtkType','eff','el bonus depende del tipo de ataque: <b>%s</b>'],
  ['targetAttrsAny','eff','el objetivo del ataque debe ser de alguno de estos atributos: <b>%s</b>'],
  ['anyAttacker','eff','el bonus alcanza a los ataques de <b>cualquier</b> jugador'],
  ['countsMagic','eff','los ataques que aidan se consideran <b>Magic</b>'],
  ['needsOpenAttack','modo','su ACCION se usa con el ataque <b>abierto</b>, antes de la tirada'],
  ['needsTwoOfType','modo','exige DOS cartas del mismo tipo en tu mano'],
  ['comboType','modo','el tipo de ataque que se combina: Disaster o Assassination'],
  ['mainFullInstructions','modo','una de las dos es la <b>MAIN</b>: se siguen <b>todas</b> sus instrucciones'],
  ['secondaryPowerOnly','modo','la <b>SEGUNDA</b> solo aporta su Poder'],
  ['sameTarget','modo','las dos cartas van contra el <b>mismo</b> objetivo'],
  ['mustPlayBoth','modo','<b>hay que jugar las dos</b> cartas, no solo esta'],
];
var FIELD_MAP = {};
for (var _fi = 0; _fi < FIELD_ES.length; _fi++) FIELD_MAP[FIELD_ES[_fi][0]] = true;
/* Las 5 familias de meta de los Illuminati y sus 9 claves reales (`double` es objeto). */
var GOAL_ES = {
  basic: 'Meta basica', power_total: 'Suma total de Poder',
  destroy_reduce: 'La meta baja al destruir', peaceful_power_in_play: 'Poder Pacifico en juego',
  goal_cards: 'Cartas de meta'
};
var GOAL_FIELD = {
  magicResourceCountsAsGroup: 'cada Recurso Magia cuenta como un grupo',
  total: 'total: <b>%s</b>',
  needEachAlign: 'necesitas al menos un grupo de cada Alineamiento',
  reducePerDestroy: '<b>%s</b> menos por destruccion',
  winAt: 'ganas en <b>%s</b>',
  sharedVictory: 'victoria compartida',
  max: 'maximo <b>%s</b> cartas de meta'
};
function doubleEs(v) {
  if (!v || typeof v !== 'object') return 'doble: <b>' + esc(vEs(v)) + '</b>';
  var out = ['grupo duplicado'];
  if (v.align) out.push('Alineamiento <b>' + esc(v.align) + '</b>');
  if (v.attr) out.push('atributo <b>' + esc(v.attr) + '</b>');
  if (v.powerAtLeast != null) out.push('con Poder minimo <b>' + v.powerAtLeast + '</b>');
  return out.join(' · ');
}
function goalHtml(c) {
  var g = c.goal;
  if (!g || !g.type) return '';
  var h = '<div class="pk-eff">META · ' + esc(GOAL_ES[g.type] || g.type) + '</div>';
  var lines = [];
  Object.keys(GOAL_FIELD).forEach(function (k) {
    if (g[k] == null) return;
    lines.push('<div class="pk-effline"><em>Objetivo</em> ' + GOAL_FIELD[k].replace('%s', esc(vEs(g[k]))) + '</div>');
  });
  if (g.double != null) lines.push('<div class="pk-effline"><em>Objetivo</em> ' + doubleEs(g.double) + '</div>');
  Object.keys(g).forEach(function (k) {
    if (k === 'type' || k === 'double' || GOAL_FIELD[k]) return;
    lines.push('<div class="pk-effline"><em>Objetivo</em> <b>' + esc(k) + '</b> = ' + esc(vEs(g[k])) + '</div>');
  });
  return h + lines.join('');
}
/* Desglose de la carta. Solo imprime lo que la carta TIENE: una clave ausente no produce
 * ninguna linea. try/catch por entrada para que un valor inesperado no rompa la capa. */
function effHtml(c) {
  var e = c.effect;
  if (!e || !e.kind) return goalHtml(c);
  var h = '<div class="pk-eff">MECANICA · ' + esc(KIND_ES[e.kind] || e.kind) + '</div>';
  var seen = {}, lines = [];
  for (var i = 0; i < FIELD_ES.length; i++) {
    var k = FIELD_ES[i][0];
    if (!Object.prototype.hasOwnProperty.call(e, k)) continue;
    var v = e[k];
    if (v == null || v === false) continue;
    var txt = '';
    try { txt = typeof FIELD_ES[i][2] === 'function' ? FIELD_ES[i][2](v, e, c) : String(FIELD_ES[i][2]).replace('%s', esc(vEs(v))); }
    catch (err) { txt = esc(vEs(v)); }
    if (!txt) continue;
    var line = '<div class="pk-effline"><em>' + EFF_SEC[FIELD_ES[i][1]] + '</em> ' + txt + '</div>';
    if (!seen[line]) { seen[line] = 1; lines.push(line); }
  }
  /* Ningun dato oculto: lo que la tabla no declare sale con su nombre crudo. */
  Object.keys(e).forEach(function (k) {
    if (k === 'kind' || k === 't' || k === 'code' || FIELD_MAP[k]) return;
    lines.push('<div class="pk-effline"><em>' + EFF_SEC.eff + '</em> <b>' + esc(k) + '</b> = ' + esc(vEs(e[k])) + '</div>');
  });
  return h + lines.join('') + goalHtml(c);
}
/* Aviso HONESTO del estado real de la mecanica en el motor (leido de mechanicsStatus). */
function statusHtml(c) {
  var h = '', k = c.effect && c.effect.kind, s = c.mechanicsStatus;
  if (s === 'unverified' || k === 'unverified')
    h += '<div class="pk-warn">&#9888; <b>Mecanica pendiente de mapear</b> en el motor.</div>';
  else if (s === 'source-text-unmapped')
    h += '<div class="pk-warn">&#9888; El texto de fuente todavia no esta mapeado a una mecanica.</div>';
  else if (k === 'ability_unverified' || s === 'ability_unverified')
    h += '<div class="pk-warn">&#9888; <b>Habilidad pendiente de mapear</b> en el motor.</div>';
  else if (s === 'implemented-pending-engine')
    h += '<div class="pk-warn">&#9888; Mecanica mapeada en los datos. La marca del dataset dice que el motor aun no la ejecuta, pero esa marca puede ir retrasada respecto al motor.</div>';
  if (c.estimated)
    h += '<div class="pk-none">Valores estimados a partir del OCR de la imagen, sin confirmar con la fuente oficial.</div>';
  if (!h && !(c.effect && c.effect.kind) && !(c.goal && c.goal.type))
    h += '<div class="pk-none">El dataset no declara ninguna mecanica para esta carta.</div>';
  return h;
}
var PEEK_CIX = null;
function peekEl() {
  var el = $('cardPeek');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cardPeek'; el.className = 'cardPeek';
    el.setAttribute('role', 'tooltip');
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}
function peekHtml(c) {
  var tl = { illuminati: 'Illuminati', group: 'Grupo', resource: 'Recurso', plot: 'Plot' }[c.type] || c.type;
  var head = '<div class="pk-top">' +
    '<img class="pk-img" src="' + thumbSrc(c) + '" alt="' + esc(c.name) + '">' +
    '<div class="pk-head"><div class="pk-n">' + esc(c.name) + '</div>' +
    '<div class="pk-meta">' + esc(tl) + (c.subtype ? ' &middot; ' + esc(c.subtype) : '') + '</div>';
  if (c.power != null || c.resistance != null) {
    head += '<div class="pk-meta"><b>P</b> ' + (c.power == null ? '&ndash;' : c.power) +
      ' &middot; <b>R</b> ' + (c.resistance == null ? '&ndash;' : c.resistance) +
      ((c.alignments && c.alignments.length) ? ' &middot; <b>' + esc(c.alignments.join(', ')) + '</b>' : '') + '</div>';
  }
  head += '</div></div>';
  /* Texto impreso VERBATIM. `text` es el OCR de la carta; cuando falta (huecos
   * declarados en el audit) se cae a `textFull`, que es la transcripcion secundaria
   * mas limpia. Nunca se parafrasea: el jugador tiene que leer lo que esta impreso. */
  var txt = (c.text && String(c.text).trim()) ? String(c.text)
    : ((c.textFull && String(c.textFull).trim()) ? String(c.textFull) : '');
  var body = txt ? '<div class="pk-text">' + esc(txt) + '</div>'
    : '<div class="pk-none">&#128214; Esta carta no tiene texto OCR en el dataset. '
      + 'El texto oficial esta impreso en la imagen de la carta.</div>';
  /* P1-074 (M3): debajo del texto impreso, el desglose de la mecanica (que paga, a quien
   * va, que hace, cuando acaba, condiciones) leido de los campos estructurados del
   * dataset, mas el aviso honesto del estado de esa mecanica en el motor. */
  return head + body + effHtml(c) + statusHtml(c);
}
function peekShow(cix) {
  if (cix == null) return;
  var el = peekEl();
  if (!el) return;
  var key = /^[0-9]+$/.test(String(cix)) ? parseInt(cix, 10) : cix;
  var c = cardOf(key);
  if (!c) return;
  var k = String(cix);
  if (PEEK_CIX !== k) { PEEK_CIX = k; el.innerHTML = peekHtml(c); }
  el.hidden = false;
  peekPlace(key);
}
function peekHide() {
  var el = $('cardPeek');
  if (el) el.hidden = true;
  PEEK_CIX = null;
}
/* Ancla la capa sobre la carta, recortada al viewport. Se mide DESPUES de quitar
 * `hidden` (offsetHeight es 0 con display:none), por eso peekShow la llama al final. */
function peekPlace(ix) {
  var el = peekEl();
  if (!el || el.hidden) return;
  var bar = $('handCards');
  if (!bar || !bar.querySelectorAll) return;
  var nodes = bar.querySelectorAll('.handCard');
  var node = null;
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute('data-idx') === String(ix)) { node = nodes[i]; break; }
  }
  if (!node || typeof node.getBoundingClientRect !== 'function') return;
  var r = node.getBoundingClientRect();
  var w = el.offsetWidth || 330;
  var h = el.offsetHeight || 220;
  var gap = 10, M = 6;
  var x = r.left + r.width / 2 - w / 2;
  /* La mano esta anclada abajo: casi siempre hay sitio arriba. Si no cabe (viewport
   * bajo, o mano de una sola fila muy pegada al borde), se dibuja DEBAJO y, si tampoco
   * cabe, se recorta al borde inferior en vez de salirse de la pantalla. */
  var y = r.top - gap >= h ? r.top - gap - h : r.bottom + gap;
  if (x + w > window.innerWidth - M) x = window.innerWidth - w - M;
  if (x < M) x = M;
  if (y + h > window.innerHeight - M) y = window.innerHeight - h - M;
  if (y < M) y = M;
  el.style.left = Math.round(x) + 'px';
  el.style.top = Math.round(y) + 'px';
}
/* Confeti de victoria (sin imagenes: divs de color con animacion CSS). */
function confetti(host) {
  if (typeof document === 'undefined' || !document.createElement || !host || !host.appendChild) return;
  var colors = ['#FFB03A', '#35C4D9', '#4ADE80', '#E5484D', '#A78BFA', '#F5F7FF'];
  for (var i = 0; i < 70; i++) {
    var p = document.createElement('i');
    p.className = 'confetti';
    p.style.left = (Math.random() * 100).toFixed(1) + '%';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
    p.style.animationDuration = (1.6 + Math.random() * 1.4).toFixed(2) + 's';
    p.style.transform = 'rotate(' + Math.floor(Math.random() * 360) + 'deg)';
    host.appendChild(p);
  }
}
/* Sonido procedural (WebAudio, sin assets). Silencioso si no hay AudioContext. */
var _sfxCtx = null;
function sfx(kind) {
  if (typeof window === 'undefined') return;
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!_sfxCtx) _sfxCtx = new AC();
  var ctxS = _sfxCtx;
  if (ctxS.state === 'suspended' && ctxS.resume) ctxS.resume();
  var seq = kind === 'win'
    ? [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]]
    : kind === 'dice' ? [[180, 0], [140, 0.07]] : [[440, 0]];
  seq.forEach(function (n) {
    var o = ctxS.createOscillator(), g = ctxS.createGain();
    o.type = kind === 'dice' ? 'triangle' : 'sine';
    o.frequency.value = n[0];
    var t0 = ctxS.currentTime + n[1];
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(kind === 'win' ? 0.05 : 0.035, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (kind === 'win' ? 0.28 : 0.11));
    o.connect(g); g.connect(ctxS.destination);
    o.start(t0); o.stop(t0 + 0.3);
  });
}
var _diceSeen = 0;
function diceFx(d) {
  try {
    if (!d || typeof document === 'undefined' || !document.createElement) return;
    sfx('dice');
    var host = document.body || document.documentElement;
    if (!host || !host.appendChild) return;
    var el = document.createElement('div');
    el.className = 'dicefx';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="die">' + esc(d.a) + '</span><span class="die">' + esc(d.b) + '</span><span class="dsum">= ' + esc(d.sum) + '</span>';
    host.appendChild(el);
    setTimeout(function () { if (el.remove) el.remove(); else if (el.parentNode) el.parentNode.removeChild(el); }, 1150);
  } catch (e) {}
}
function fxFlash(ok) {
  var d = document.createElement('div');
  d.className = 'fxflash ' + (ok ? 'ok' : 'miss');
  d.textContent = ok ? '✔ ¡ÉXITO!' : '✖ FALLO';
  document.body.appendChild(d);
  setTimeout(function () { d.remove(); }, 750);
}
function toggleHelp() {
  var ex = $('helpOv');
  if (ex) { ex.remove(); return; }
  var ov = document.createElement('div');
  ov.className = 'overlay'; ov.id = 'helpOv';
  if (typeof ov.setAttribute === 'function') {
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
  }
  ov.tabIndex = -1;
  ov.innerHTML = '<div class="box ency"><h2>👁 ENCICLOPEDIA ILLUMINATI</h2>' +
    '<div class="tabs">' +
    '<button class="tabbtn on" data-tab="how">🎮 Cómo jugar</button>' +
    '<button class="tabbtn" data-tab="glo">🔤 Glosario</button>' +
    '<button class="tabbtn" data-tab="abo">👁 Sobre el juego</button></div>' +
    '<div class="tabpanel" id="tab-how"><table>' +
    '<tr><th>Fase</th><th>Qué puedes hacer</th></tr>' +
    '<tr><td>1 · Robar</td><td>Roba 1 Plot y 1 Grupo (opcional). Todos tus grupos reciben ● Action token.</td></tr>' +
    '<tr><td>2 · Colocar GRATIS</td><td><b>Takeover automático</b>: coloca 1 grupo/recurso de tu mano sin tirar dados. ¡Tu movimiento más importante!</td></tr>' +
    '<tr><td>3 · Acciones</td><td>Ilimitadas: <b>⚔ controlar</b> (robaste el grupo con sus títeres), <b>☠ destruir</b>, mover, recursos (1★). Clic en Plot de tu mano durante tu ataque = '+gspan('+10')+'.</td></tr>' +
    '<tr><td>4 · Extras</td><td>Cambia ★ Illuminati por cartas extra.</td></tr>' +
    '<tr><td>5 · Pasar</td><td>Termina tu turno.</td></tr>' +
    '<tr><td>Ataques</td><td>Fuerza = P − R ±4 alineamientos − defensa (+4 master, +10/+5 posición, ×2 autodefensa). Tira ≤ fuerza en 2d6; <b>11-12 fallan SIEMPRE</b>; fuerza &lt;2 ni tires.</td></tr>' +
     '<tr><td>Victoria</td><td>Cumple la meta de tu sociedad; el Illuminati cuenta como grupo controlado.</td></tr>' +
    '</table></div>' +
    '<div class="tabpanel" id="tab-glo" style="display:none"><div class="ggrid">' +
    ['peaceful','violent','liberal','conservative','weird','straight','government','fanatic','criminal','corporate','media','huge','computer','magic','science','bank','plot','resource','group','personality','place','illuminati'].map(function(t){return '<div class="gitem">'+gspan(t)+'</div>';}).join('') +
    '</div></div>' +
    '<div class="tabpanel" id="tab-abo" style="display:none"><div class="about">' +
    '<p><b>Illuminati: New World Order</b> (INWO) es el juego de cartas coleccionables de <b>Steve Jackson Games</b> (1995), diseñado por Steve Jackson como sucesor del clásico de tablero <i>Illuminati</i> (1982). Eres una sociedad secreta: controlas grupos —gobiernos, medios, mafias— para dominar el mundo.</p>' +
     '<p><b>¿Cómo funciona?</b> Cada grupo controlado suma poder hacia la meta de tu sociedad. Atacas con tus grupos usando tokens ●, tiras dados y te apropias de estructuras enemigas completas… o las destruyes.</p>' +
    '<h3>🕵️ LA LEYENDA URBANA</h3>' +
    '<p>Corre la leyenda de que «el gobierno americano prohibió el juego». Lo REAL es más extraño: el <b>1 de marzo de 1990</b> la <b>Secret Service</b> redó las oficinas de Steve Jackson Games («Operación Sundevil»), confiscó ordenadores y el manuscrito de GURPS Cyberpunk. El juego NUNCA fue prohibido — pero la redada, vista como censura, inspiró la fundación de la <b>EFF</b> (Electronic Frontier Foundation). La ironía eterna: la carta de la NSA del juego «predijo» el vigilismo masivo… años antes.</p>' +
    '<p class="muted">Juego original © Steve Jackson Games · sjgames.com/inwo — Esta implementación web: motor propio OBD v1.2, IA heurística, textos verbatim por OCR de las cartas originales.</p>' +
    '</div></div>' +
    '<button id="encyClose" class="primary">Cerrar</button></div>';
  $('overlays').appendChild(ov);
  if (window.I18N && window.I18N.sweep) window.I18N.sweep(ov);
  function closeHelp() {
    if (!ov.parentNode) return;
    document.removeEventListener('keydown', onHelpKey, true);
    ov.remove();
  }
  function onHelpKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeHelp(); }
  }
  ov.addEventListener('click', function (e) {
    if (e.target === ov) closeHelp();
  });
  document.addEventListener('keydown', onHelpKey, true);
  Array.prototype.forEach.call(ov.querySelectorAll('.tabbtn'), function (t) {
    t.onclick = function () {
      Array.prototype.forEach.call(ov.querySelectorAll('.tabbtn'), function (x) { x.classList.remove('on'); });
      t.classList.add('on');
      ['how', 'glo', 'abo'].forEach(function (k) { $('tab-' + k).style.display = (k === t.getAttribute('data-tab')) ? '' : 'none'; });
    };
  });
  var closeBtn = $('encyClose');
  if (closeBtn) {
    closeBtn.onclick = closeHelp;
    if (typeof closeBtn.focus === 'function') closeBtn.focus();
  }
}
/* App.start() llama UI.init(CB) en CADA arranque de partida, y init() llamaba
   bindEvents() sin guard. Todos los listeners de aqui son DELEGADOS sobre nodos
   estaticos de index.html (#hdrBtns, #board, #actionBtns, #handCards) que nunca
   se reemplazan: solo se reescribe su innerHTML. Asi que sin este flag, cada
   partida nueva anadia una COPIA mas de cada listener y un solo click ejecutaba
   el handler N veces. Medido en navegador: un unico click en "Terminar turno"
   llamaba Engine.endTurn() 2 veces (curBefore 0 y luego 1) desde el MISMO stack
   ui.js:965 -> app.js:79 -> app.js:174, con lo que el turno de la IA se creaba y
   se cerraba al instante sin jugar nunca (luego la IA receive "No es tu turno").
   Los handlers leen la variable de modulo CB, que init() reasigna, asi que un
   unico conjunto de listeners siempre usa los callbacks mas recientes. */
var evBound = false;
var hoverCix = null;   /* estado de hover del preview, sobrevive a init() */

function bindEvents() {
  if (evBound) return;   /* ya delegamos: NUNCA duplicar */
  evBound = true;
  $('hdrBtns').addEventListener('click', function (ev) {
    var nb = ev.target.closest ? ev.target.closest('button') : null;
    if (nb && nb.getAttribute('data-act') === 'newgame') location.reload();
  });
  $('board').addEventListener('click', function (ev) {
    var nd = ev.target.closest('.node,.slot,.cardChip');
    var chip = ev.target.closest('.cardChip');
    var uid = nd ? nd.getAttribute('data-uid') : (chip ? chip.getAttribute('data-uid') : null);
    if (!uid || !CB || !sel.mode) { if (!uid) return; }
    route(uid);
  });
  $('board').addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var target = ev.target && ev.target.closest ? ev.target.closest('.node,.slot,.cardChip') : null;
    if (!target || !target.getAttribute) return;
    var uid = target.getAttribute('data-uid');
    if (!uid || !CB || !sel.mode) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    route(uid);
  });
  $('actionBtns').addEventListener('click', function (ev) {
    var btn = ev.target.closest('button');
    if (!btn || !CB) return;
    var act = btn.getAttribute('data-act');
    try {
      if (act === 'attackctl') startAttackFlow('control');
      else if (act === 'attackdst') startAttackFlow('destroy');
      else if (act === 'takeover') startTakeoverFlow();
      else if (act === 'move') { sel = { mode: 'pickMover', data: {} }; log('🔀 PASO 1/2 — clic en el grupo tuyo a MOVER (debe tener ● token).'); render(curState); }
      else if (act === 'resource') startResourceFlow();
      else if (act === 'cancel') { clearSel(); render(curState); }
      else if (act === 'resolve') CB.onResolveAttack();
      else if (act === 'resolvepending') { clearSel(); CB.onResolvePendingAttack(); }
      else if (act === 'resolveroll') { clearSel(); CB.onResolvePendingRoll(); }
    else if (act === 'resolveevent') { clearSel(); CB.onResolvePendingEvent(); }
    /* L8b — ventana de eleccion de robo (233/367). Cada boton es una respuesta, asi
       que se resuelve al pulsar: no hay "aplicar resultado" aparte. Los dos de destino
       NO resuelven, solo cambian lo que se enviará. */
    else if (act === 'drawresttop') { drawRest = 'top'; render(curState); }
    else if (act === 'drawrestbot') { drawRest = 'bottom'; render(curState); }
  else if (act === 'drawpick') { clearSel(); CB.onResolveDraw({ pick: parseInt(btn.getAttribute('data-i'), 10), rest: drawRest }); }
  else if (act === 'drawtake') { clearSel(); CB.onResolveDraw({ take: btn.getAttribute('data-v') }); }
  /* L29 — Crop Circles (search): toggle de elegidas y resolución. */
  else if (act === 'cropPick') {
    var cpI = parseInt(btn.getAttribute('data-i'), 10);
    var cpAt = cropPicks.indexOf(cpI);
    if (cpAt >= 0) cropPicks.splice(cpAt, 1);
    else if (curState.pendingDraw && cropPicks.length < (curState.pendingDraw.max || 1)) cropPicks.push(cpI);
    render(curState);
  }
  else if (act === 'cropResolve') {
    clearSel();
    CB.onResolveDraw({ picks: cropPicks.slice() });
    cropPicks = [];
  }
      /* L26 · respuesta de la ventana de ESPIONAJE. Cada boton ES la decision (P1-151), asi
       * que no hay un "resolver" aparte. `actorPid` no se pasa aqui: lo elige `app.js` en
       * `onResolvePeek`, porque en la etapa 1 del 266 decide el rival y no quien la abrio. */
      else if (act === 'peekjanitor') { clearSel(); CB.onResolvePeek({ janitorPick: parseInt(btn.getAttribute('data-i'), 10) }); }
      else if (act === 'peekblind') { clearSel(); CB.onResolvePeek({ janitorBlind: btn.getAttribute('data-v') }); }
      else if (act === 'peekdiscard') { clearSel(); CB.onResolvePeek({ discardOne: parseInt(btn.getAttribute('data-i'), 10) }); }
      else if (act === 'peeksteal') { clearSel(); CB.onResolvePeek({ steal: parseInt(btn.getAttribute('data-i'), 10) }); }
      else if (act === 'peekexposeall') { clearSel(); CB.onResolvePeek({ exposeAll: true }); }
      else if (act === 'peekexposeeq') { clearSel(); CB.onResolvePeek({ exposeEqual: parseInt(btn.getAttribute('data-v'), 10) }); }
      else if (act === 'peeknone') { clearSel(); CB.onResolvePeek(null); }
    else if (act === 'turnstartplay') { clearSel(); CB.onTurnStartPlay(parseInt(btn.getAttribute('data-i'), 10), btn.getAttribute('data-c')); }
    else if (act === 'turnstartpass') { clearSel(); CB.onTurnStartPass(); }
    /* L31 — LYHF (el instigador elige la carta que pierde el rival) y
       Fraternal Orders (gasta la acción del grupo y roba un Grupo). */
  else if (act === 'lyhfpick') { clearSel(); CB.onResolveLyhf(parseInt(btn.getAttribute('data-v'), 10)); }
  else if (act === 'fraternaldraw') { clearSel(); CB.onFraternalDraw(btn.getAttribute('data-uid')); }
  else if (act === 'cwsrefuel') { CB.onCwsRefuel(); }
    /* L34 — Read My Lips y Death Mask (decisiones tras los dados). */
  else if (act === 'lipsuse') { clearSel(); CB.onLipsUse(); }
  else if (act === 'lipspass') { clearSel(); CB.onLipsPass(); }
  /* L37 — Cover-Up / Ark penalty. */
  else if (act === 'coverupuse') { clearSel(); CB.onCoverupUse(); }
  else if (act === 'coveruppass') { clearSel(); CB.onCoverupPass(); }
  else if (act === 'arkpen') { clearSel(); sel = { mode: 'arkPenaltyPick', data: {} }; log('📜 PASO 2/2 — clic en el grupo TUYO que perderas por el Ark of the Covenant.'); render(curState); }
  else if (act === 'maskjoin') { clearSel(); CB.onMaskJoin(); }
  else if (act === 'maskpass') { clearSel(); CB.onMaskPass(); }
    /* L9 — 332 Orbital Mind Control Lasers. `pick` es el paso 1 (elegir grupo): no
     * toca el motor, solo guarda el objetivo en `sel` como hace el resto de menus de
     * dos pasos (ver pickMover/attacker). `apply` y `pass` son el paso 2 y si
     * hablan con el motor. Todos empiezan por clearSel() para no arrastrar la
     * seleccion de un turno a otro. */
    else if (act === 'aligneditpick') { sel = { mode: 'alignEdit', data: { targetUid: btn.getAttribute('data-uid') } }; log('🎯 Paso 2/2 — elige operación y alineación, luego APLICA.'); render(curState); }
    else if (act === 'aligneditcancel') { clearSel(); render(curState); }
    else if (act === 'aligneditapply') {
      var aeOpV = ($('aeOp') && $('aeOp').value) || 'remove';
      var aeAlV = ($('aeAlign') && $('aeAlign').value) || '';
      if (!aeAlV) { log('⚠ Elige primero una alineación.'); return; }
      var aeUid = (sel && sel.mode === 'alignEdit') ? sel.data.targetUid : null;
      clearSel();
      if (!aeUid) { log('⚠ No hay grupo objetivo elegido.'); render(curState); return; }
      CB.onResolveAlignEdit({ targetUid: aeUid, op: aeOpV, align: aeAlV });
    }
    else if (act === 'aligneditpass') { clearSel(); CB.onResolveAlignEdit({ pass: true }); }
    /* L12 / P1-083 - accion de un Resource ya en juego (378 Suicide Squad). El boton
     * lo pone chipAct() en la fila de Resources del jugador. El `clearSel()` ANTES de
     * hablar con el motor es el mismo patron que aligneditapply: si el motor rechaza,
     * la seleccion queda limpia y no se queda un objetivo fantasma en la UI. */
    else if (act === 'resuse') { var rdUid0 = btn.getAttribute('data-uid'); if (!rdUid0) return; CB.onUseResDestroy(rdUid0); }
    /* 332 Orbital Mind Control Lasers. Este boton NO existia antes de L12: el motor
     * tenia E.useGadgetAction y la UI tenia el menu de la ventana, pero ningun boton
     * llegaba hasta el, asi que la carta era INJUGABLE aunque el motor la aceptara. */
    /* L13 / P1-091 - 245 Earthquake Projector. El motor ya valida el 'once per turn'
     * y el alcance global, asi que aqui no hay ventana: el boton ejecuta la accion y
     * el +2 se aplica al proximo Disaster o ataque a destruir que se anuncie. */
    else if (act === 'disasterboost') { var dbUid = btn.getAttribute('data-uid'); if (!dbUid) return; CB.onUseDisasterBoost(dbUid); }
    else if (act === 'attackbonus') { var abUid = btn.getAttribute('data-uid'); if (!abUid) return; CB.onUseAttackBonus(abUid); }
    /* L36 — acciones de Resource (P1-167): menu de modos; 'cancel' pide objetivo
     * via sel.resCancelPick, los bonos se aplican al ataque abierto. */
    else if (act === 'bfuse' || act === 'halluse' || act === 'nessuse') {
      var l36Uid = btn.getAttribute('data-uid'); if (!l36Uid) return;
      var l36Name = act === 'bfuse' ? 'Bigfoot' : act === 'halluse' ? 'Hallucinations' : 'Loch Ness';
      var l36Opts = [{ label: '🚫 Cancelar una accion ya tomada del objetivo', value: 'cancel' }];
      if (act === 'bfuse') l36Opts.push({ label: '✊ +3 al Intento de Control contra un grupo Green', value: 'boost' });
      if (act === 'halluse') l36Opts.push({ label: '💀 +3 al Intento de Destruir contra un Personality', value: 'boost' });
      if (act === 'nessuse') {
        l36Opts.push({ label: '💥 +4 al Intento de Destruir contra un lugar Coastal', value: 'destroy' });
        l36Opts.push({ label: '🌊 +4 al Disaster contra un lugar Coastal', value: 'disaster' });
      }
      prompt('▶ ' + l36Name + ' — ¿que haces con su accion?', l36Opts).then(function (vm) {
        if (!vm) return;
        if (vm === 'cancel') {
          sel = { mode: 'resCancelPick', data: { resUid: l36Uid, kind: act === 'bfuse' ? 'bigfoot_cancel' : act === 'halluse' ? 'hallu_cancel' : 'ness_cancel' } };
          log('🎯 PASO 2/2 — clic en el grupo objetivo de la cancelacion.');
          render(curState);
        } else {
          try {
            if (act === 'bfuse') CB.onUseBigfootBoost(l36Uid);
            else if (act === 'halluse') CB.onUseHallucinationsBoost(l36Uid);
            else CB.onUseLochNessBoost(l36Uid, vm);
          } catch (e) { log('⚠ ' + e.message); }
        }
      });
    }
    else if (act === 'froguse') { var fgUid = btn.getAttribute('data-uid'); if (!fgUid) return; CB.onUseFrogGod(fgUid); }
    /* L37 — serum/ark. */
    else if (act === 'serumuse') { var seUid = btn.getAttribute('data-uid'); if (!seUid) return; CB.onUseSerum(seUid); }
    else if (act === 'arkuse') {
      var akUid = btn.getAttribute('data-uid'); if (!akUid) return;
      sel = { mode: 'arkPick', data: { resUid: akUid } };
      log('📜 PASO 2/2 — clic en el grupo TUYO cuyo nombre ira bajo el Ark of the Covenant.');
      render(curState);
    }
    else if (act === 'ga') { var gaUid = btn.getAttribute('data-uid'); if (!gaUid) return;
      /* L69 - si la accion del grupo necesita objetivo (bring_relief), no se
         ejecuta al pulsar: entramos en modo seleccion y el objetivo lo elige
         el jugador con un clic (DoD 6). Las acciones sin objetivo siguen
         ejecutandose en el acto. */
      var gaN = findUiNode(gaUid);
      var gaC = gaN ? cardOf(gaN.cardId) : null;
      var gaA = gaC && gaC.effect && gaC.effect.ga ? String(gaC.effect.ga.act || '') : '';
      if (gaA === 'bring_relief') {
        sel = { mode: 'reliefTarget', data: { uid: gaUid } };
        log('\uD83E\uDE79 PASO 2/2 \u2014 haz CLIC en el Place DEVASTADO que recibe el Relief.');
        render(curState);
        return;
      }
      CB.onUseGroupAction(gaUid);
    }
    else if (act === 'gadgetuse') { var guUid = btn.getAttribute('data-uid'); if (!guUid) return; CB.onUseGadgetAction(guUid); }
    else if (act === 'resdestroypick') { sel = { mode: 'resDestroy', data: { resUid: btn.getAttribute('data-uid') } }; log('🎯 Paso 2/2 — elige el Resource objetivo y luego TIRA EL DADO.'); render(curState); }
    else if (act === 'resdestroycancel') { clearSel(); render(curState); }
    else if (act === 'resdestroyapply') {
      var rdU = (sel && sel.mode === 'resDestroy') ? sel.data.resUid : null;
      clearSel();
      if (!rdU) { log('⚠ Elige primero el Resource objetivo.'); render(curState); return; }
      CB.onResolveResDestroy({ resUid: rdU });
    }
    else if (act === 'resdestroypass') { clearSel(); CB.onResolveResDestroy({ pass: true }); }
    else if (act === 'privilege') { CB.onTogglePrivilege(); }
      else if (act === 'aid') { sel = { mode: 'aid', data: {} }; render(curState); }
      else if (act === 'oppose') { sel = { mode: 'oppose', data: {} }; render(curState); }
      else if (act === 'selfdef') CB.onSelfDefend();
      else if (act === 'drawplot') CB.onDrawPlot();
      else if (act === 'drawgroup') CB.onDrawGroup();
      else if (act === 'exchange') CB.onExchangeIllum();
      else if (act === 'extra') CB.onExtraGroupDraw();
      else if (act === 'hsort') { handSort = btn.getAttribute('data-v') || 'table'; render(curState); }
      else if (act === 'endturn') {
        if (curState.attack && !curState.attack.resolved) { log('⚠ Tienes un ataque sin resolver: pulsa 🎲 RESOLVER primero.'); return; }
        clearSel();
        var hls = null;
        try { hls = (window.Engine && window.Engine.plotHandStatus) ? window.Engine.plotHandStatus(curState.currentPid) : null; } catch (eHL) {}
        if (hls && hls.excess > 0) { showHandLimitPicker(hls, function (picks) { CB.onEndTurn(picks); }); render(curState); return; }
        CB.onEndTurn();
      }
    } catch (e) { log('\u26A0 ' + e.message); }
  });
  $('handCards').addEventListener('click', function (ev) {
    var hc = ev.target.closest('.handCard');
    if (!hc || !CB || !curState) return;
    var ix = parseInt(hc.getAttribute('data-idx'), 10);
    handClick(ix);
  });
  /* P1-073 (M2 de plan_mano_mtga.md): inspeccion de la carta de la mano por DELEGACION.
   * Se registra aqui y no en init() porque #handCards es un elemento ESTATICO de
   * index.html que se repinta con innerHTML en cada render: delegar en el contenedor
   * sobrevive a los repintados, igual que los listeners de las otras ramas de bindEvents.
   * NO se usa mousemove: la capa es FIJA mientras la carta no cambie (como en MTGA), no
   * un tooltip que persigue al raton, asi que no hace falta reposicionar por pixel. */
  $('handCards').addEventListener('mouseover', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('.handCard') : null;
    if (!t) { peekHide(); return; }
    peekShow(t.getAttribute('data-idx'));
  });
  $('handCards').addEventListener('mouseout', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('.handCard') : null;
    if (!t) return;
    /* relatedTarget dentro de la misma carta = el raton se ha movido al <img> interior:
     * NO es una salida real, hay que seguir mostrando. */
    if (ev.relatedTarget && t.contains(ev.relatedTarget)) return;
    peekHide();
  });
  /* Fase 2 movil: pulsacion larga (contextmenu) sobre una carta de la mano abre la
     ficha como bottom-sheet (el hover no existe en tactil). */
  $('handCards').addEventListener('contextmenu', function (ev) {
    var hc = ev.target && ev.target.closest ? ev.target.closest('.handCard') : null;
    if (!hc) return;
    if (ev.preventDefault) ev.preventDefault();
    peekShow(hc.getAttribute('data-idx'));
    setTimeout(function () {
      var hd = function () { peekHide(); document.removeEventListener('pointerdown', hd, true); };
      document.addEventListener('pointerdown', hd, true);
    }, 60);
  });
  $('handCards').addEventListener('focusin', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('.handCard') : null;
    if (t) peekShow(t.getAttribute('data-idx'));
  });
  $('handCards').addEventListener('focusout', function (ev) {
    if (!ev.relatedTarget) peekHide();
  });
}

function init(cb) {
  CB = cb;
  bindEvents();
  PV = $('cardPreview');
  var hb = $('helpBtn');
  if (hb) hb.onclick = toggleHelp;
  /* Preview flotante.
     ANTES: un `mouseover` de documento sin deduplicar. mouseover dispara en
     CADA transicion de elemento bajo el cursor (y varias veces al moverse
     dentro de una carta, que tiene <img> y <small> hijos), asi que se llamaba
     pvSet/hidePreview decenas de veces por segundo. Peor: pvSet ejecutaba
     writeCardInfo() ANTES del early-return `lastCix === v`, re-escribiendo
     infoBar().innerHTML aunque la carta no hubiera cambiado; y hidePreview()
     llamaba resetInfoBar() (otro innerHTML) para CUALQUIER elemento que no
     fuera [data-cix] => reconstruccion de DOM en cada pixel de raton. Con las
     cartas parpadeando bajo el cursor, el elemento bajo el cursor cambiaba sin
     parar y ese bucle se retroalimentaba.
     AHORA: se deduplica por cix (solo al cambiar de carta) y el reposicionado
     se limita a uno por frame con requestAnimationFrame. pvSet/hidePreview no
     tienen ningun otro punto de llamada, asi que esta deduplicacion es segura. */
  hoverCix = null;              /* partida nueva: el hover anterior no aplica */
  if (evBound) return;          /* listeners de preview ya puestos: no duplicarlos */
  document.addEventListener('mouseover', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-cix]') : null;
    /* P1-073 (M2): las cartas de la mano ya NO usan este tooltip flotante; las
     * inspecciona la capa fija #cardPeek (delegada en bindEvents). Sin esta supresion
     * la <img data-cix> de la mano abriria LAS DOS capas a la vez. Se oculta PV con
     * estilo directo y no con hidePreview() a proposito: hidePreview() llama a
     * resetInfoBar(), que reescribe #cardInfo en cada transicion de elemento bajo el
     * cursor (reconstruccion de DOM, la causa del parpadeo historico). */
    if (t && t.closest && t.closest('#handCards')) {
      hoverCix = null;
      if (PV) PV.style.display = 'none';
      return;
    }
    var cix = t ? t.getAttribute('data-cix') : null;
    if (cix === hoverCix) return;
    hoverCix = cix;
    if (cix != null) pvSet(cix); else hidePreview();
  });
  // Al salir de la ventana no llega mouseover, asi que el estado se queda
  // pegado y el preview se queda congelado visible.
  document.addEventListener('mouseout', function (ev) {
    if (ev.relatedTarget == null && hoverCix != null) { hoverCix = null; hidePreview(); }
  });
  // Un solo reposicionado por frame en vez de uno por evento mousemove.
  var mvQueued = false, mvEv = null;
  document.addEventListener('mousemove', function (ev) {
    mvEv = ev;
    if (mvQueued) return;
    mvQueued = true;
    requestAnimationFrame(function () {
      mvQueued = false;
      if (mvEv) movePreview(mvEv);
    });
  });
}

/* ---------- TUTORIAL A PRUEBA DE TODO ---------- */
function showHowTo(cb) {
  var ov = document.createElement('div');
  ov.className = 'overlay';
  ov.id = 'howToOv';
  if (typeof ov.setAttribute === 'function') {
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
  }
  ov.tabIndex = -1;
  ov.innerHTML = '<div class="box howto">' +
    '<h2>🎮 CÓMO JUGAR — 4 PASOS y ya sabes jugar</h2>' +
    '<ol>' +
    '<li><b>🎴 ROBAR</b> — Pulsa «Robar PLOT» y «Robar GRUPO». Son tus cartas nuevas.</li>' +
    '<li><b>🎁 TAKEOVER AUTOMÁTICO</b> — El botón verde que PARPADEA. Coloca un grupo de tu mano en tu estructura <u>gratis y sin dados</u>. Es tu movimiento más importante.</li>' +
    '<li><b>⚔ ATACAR (opcional)</b> — «Controlar» roba el grupo enemigo con todos sus títeres. «Destruir» lo elimina. El juego te guía: clic en tu atacante → clic en el objetivo verde → RESOLVER ▶ tira los dados.</li>' +
    '<li><b>✔ TERMINAR TURNO</b> — Cuando no quieras hacer más, pulsa el botón azul.</li>' +
    '</ol>' +
    '<p class="goal">🏆 <b>GANAS cumpliendo la meta de tu sociedad</b> (la tuya cuenta). Mira tu barra de progreso arriba en todo momento.</p>' +
    '<p class="muted">💡 Pasa el ratón por CUALQUIER carta para verla grande. El texto ℹ de abajo SIEMPRE te dice qué hacer ahora. La ? del menú tiene todas las reglas.</p>' +
    '<button id="howToBtn" class="primary bigbtn">¡ENTENDIDO, A JUGAR! ▶</button>' +
    '</div>';
  $('overlays').appendChild(ov);
  if (window.I18N && window.I18N.sweep) window.I18N.sweep(ov);
  function closeHowTo() {
    if (!ov.parentNode) return;
    document.removeEventListener('keydown', onHowToKey, true);
    ov.remove();
    if (cb) cb();
  }
  function onHowToKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeHowTo(); }
  }
  ov.addEventListener('click', function (e) {
    if (e.target === ov) closeHowTo();
  });
  document.addEventListener('keydown', onHowToKey, true);
  var howToBtn = $('howToBtn');
  if (howToBtn) {
    howToBtn.onclick = closeHowTo;
    if (typeof howToBtn.focus === 'function') howToBtn.focus();
  }
}

function resetForNewGame() {
  LOGARR.length = 0; engSeen = 0; curState = null;
  sel.mode = null; sel.data = {};
  var cp = document.getElementById('cardPreview'); if (cp) cp.style.display = 'none';
  peekHide();
}
window.UI = {
  init: init,
  render: render,
  log: log,
  prompt: prompt,
  showCurtain: showCurtain,
  showSetupScreen: showSetupScreen,
  showGameOver: showGameOver,
  showHowTo: showHowTo,
  fxFlash: fxFlash,
  resetForNewGame: resetForNewGame,
};
})();
