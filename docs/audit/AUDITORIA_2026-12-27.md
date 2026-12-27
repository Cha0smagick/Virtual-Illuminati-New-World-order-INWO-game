# Auditoría integral — INWO Web Edition
**Fecha:** 2026-12-27 · **Proyecto:** `D:\13. PAGINAS WEB\Illuminati NWO` · **Commit auditado:** `741c493` (L74 Moonbase)
**Método:** lectura de código + ejecución de tests + medición en Chrome real (BrowserOS) + simulación headless IA-vs-IA + contraste con fuentes oficiales de Steve Jackson Games.

---

## 0. Conclusión primero

El proyecto está **mucho más avanzado de lo que aparenta**: 421 cartas cargadas, 351 con mecánica implementada, 0 Plots/Resources sin mecánica, 17 suites en verde, 141 commits, y un motor de reglas serio (11.400 líneas) con una auditoría quirúrgica detrás.

Pero hoy **no es fiel ni divertido**, por tres razones que no son de "un bug suelto":

1. **Las cartas son Limited Edition (1994) y las reglas son WDH v1.2 (Unlimited/2002).** Los escaneos y los textos implementados son la edición antigua; la errata oficial de Unlimited (Card Changes, 6-may-1995) cambia cartas que hoy están implementadas con el texto viejo (los 11 "Reload", Gnomes of Zurich, Albino Alligators/+10, Voodoo Economics, Seize the Time, etc.). Hay además 1 carta mal tipada (`Xanadu`, es Resource, está como Plot), 2 nombres mal escritos (`Imposter`→Impostor, `Eco-Guerillas`→Eco-Guerrillas) y 2 reglas de mano/área neutral invertidas respecto a la spec y a One Big Deck.
2. **La IA está lobotomizada por un filtro de estado obsoleto.** `ai.js` exige `mechanicsStatus === 'implemented'`, estado que en el dataset actual tienen **0 Plots y 0 Resources**. Resultado medido en 30 partidas: **0 Resources jugados, 0 acciones de grupo, ~0,07 Plots/turno**, 37% de ataques rechazados por objetivos inválidos, 6,85 Plots + 3,63 Resources pudriéndose en mano, y 10% de partidas que mueren al tope de 80 turnos. El motor sí sabe ejecutar esas cartas: es la IA la que no las intenta.
3. **La UI es el "AI slop".** No es sólo estética: `#handBar` (382 px, sticky) **tapa el registro de juego**; en móvil mide **1.128 px** de alto y ocupa la pantalla; las fuentes del diseño (Cinzel, Special Elite) **nunca se cargan**; hay 13 botones planos en una columna con scroll donde "Terminar turno" queda fuera; la mano de 13 cartas son miniaturas de 112 px en 2 filas; los emojis son el sistema de iconos; y se cargan **~10 MB** en el arranque (9 PNG de ~1 MB) de un total de **456 MB** de arte sin optimizar (`818×1111`).

La buena noticia: los tres problemas son atacables sin reescribir el motor. La ruta está al final (§7).

---

## 1. Estado real verificado (qué hay y dónde está)

| Comprobación | Resultado |
|---|---|
| Repo | `main`, limpio, último commit `741c493` (L74 Moonbase, 2026-11-10), 141 commits, remote GitHub `Cha0smagick/Virtual-Illuminati-New-World-order-INWO-game` |
| `npm test` | **ALL TESTS PASSED (17)** |
| `test_fase4_cards.js` | FASE 4 COVERAGE PASSED: 351 clasificadas, 0 Plots/Resources sin mecánica, 0 bloqueadas, 3 ramas muertas declaradas, 4 huecos de texto |
| `audit_mechanics --report-only` | 0 NaN, 0 errores de ejecución, 0 familias no manejadas sin bloquear |
| Dataset | 421 cartas: **167 group / 18 illuminati (9×2) / 201 plot / 35 resource**; 412 nombres únicos = **412 de la lista oficial SJG** (coincide en número exacto) |
| `mechanicsStatus` | implemented-pending-engine 332 · source-text-unmapped 26 · unverified 44 · implemented 1 · implemented-special 18 |
| Stats de grupos | 124/167 con P y R; **43 power null · 24 resistance null · 37 sin alineación**; 44 `unverified` (sólo 18 de ellos con stats completos) |
| `globalPower` | **0 cartas** lo tienen (deuda de datos confirmada) |
| Carga en Chrome real | 22 recursos; ~10,1 MB de transferencia; 9 PNG = 7,6 MB decodificados; 12 JS = 2,3 MB; DOMContentLoaded 165 ms, load 256 ms (localhost) |
| Peso de arte | Groups 211,6 MB (167) · Plots 230,9 MB (236) · Illuminati 14 MB (18) · ~456 MB total; cada PNG 818×1111 ≈ 1 MB; **421/421 imágenes existen y 0 assets sin usar** |
| Documentación | El propio repo está desactualizado: README habla de 8 suites y 399/421 OCR; `ROADMAP_RESTANTE.md` dice suite 13/13 y "tras L70"; `plan_mano_mtga.md` marca commits pendientes que ya están; `BIBLIA.md` describe sólo las familias iniciales |
| Limpieza | 13 directorios vacíos basura (`node gen_cards.js`, `undefined`…), ~1,97 MB de temporales trackeados (`_f2dbg.js` 691 KB, `tmp_*.txt`) |
| Memoria (`renor`) | El MCP no está expuesto en esta sesión (el catálogo sólo lista `browseros-neo`), pero la CLI `renor-engine` funciona; **no hay nota previa** de Illuminati NWO. Queda pendiente guardar lecciones con el MCP conectado. |

---

## 2. Fidelidad al juego original (reglas, cartas, lore)

### 2.1 P0 — La colección es **Limited Edition**, las reglas son **Unlimited/WDH v1.2**

Verificado en imagen: `Plots/INWO - Bank Merger.png` imprime el texto Limited ("Place an Action token on each of your Bank groups…"), `Illuminati/…Gnomes of Zurich 1.png` imprime "+4 on any attempt to control Corporate groups or Banks", `Albino Alligators` imprime el texto Limited. La página oficial **Card Changes Limited → Unlimited** (sjgames.com/inwo/errata/Card_Changes.html) dice que para torneo vale el texto NUEVO:

- **11 cartas "Reload"** (`Bank Merger`, `Dollars for Decency`, `Flower Power`, `Freaking the Mundanes`, `Gang War`, `New Federal Budget`, `Pledge Drive`, `Red Scare`, `Reload!`, `Tax Breaks`, `Full Moon`): en Unlimited **cuestan acción de Illuminati** y normalmente sólo pueden dar token a 1 grupo o a grupos cuyo Poder sume ≤5 (no a todos los del alineamiento). En el repo están implementadas como `token_gift` sobre todos los grupos del alineamiento (`plan.md` L1; `gen_cards.js`/`engine.js`). **11 cartas implementadas con el texto obsoleto.**
- **Gnomes of Zurich**: en Unlimited **pierde** el +4 a controlar Corporate/Banks. El motor/data lo mantiene (`bonus.control 4`).
- **+10 plots** (`Albino Alligators` y familia): Unlimited añade "good for defense only, and does not count toward Goals"; el repo declaró "no se implementa `does not count toward Goals`" (`plan.md` L5c).
- **Otros afectados por la errata** (no todos implementados): `Upheaval!` (solo tras el primer turno de todos), `Voodoo Economics`, `Seize the Time!`, `Orbit One` (inmunidad a Disaster salvo Nuclear Accident/Meteor), `Eliza` y `Clipper Chip` (máx. 1 en juego), `The Oregon Crud` (P=24, destruye con margen >10), `Volcano` (P=18, margen >2), `Combined Disasters`, `Weather Satellite` (+10/−4), `China` (−20 a destruir), `Book of Kells` (Poder regular y Global +1 al Illuminati; grupo Magic ligado con token extra sin ataque a destruir), `Clone Arrangers` ("no longer counts as destroyed"), `Druids` ("even if it is Secret"), `Stonehenge` ("Magic Plots or Magic Resources", el repo solo bloquea grupos Magic), `Liberal Agenda`/`Assertiveness Training` y familia, `Terrorist Nuke`, `Save the Whales`, `Slush Fund`…

**Decisión que debes tomar (te la planteo explícitamente):** (A) adoptar **Unlimited/Factory Set** como canon (recomendado: es el estándar oficial y el que entiende cualquiera que haya jugado) aunque haya que rehacer ~20 cartas implementadas y generar un overlay de textos corregidos; o (B) declarar el juego como **Limited Edition** y documentar que las reglas v1.2 se aplican sólo donde no contradigan el texto impreso. Lo que no vale es lo actual: escaneos Limited + reglas v1.2 + data implementada con el texto Limited sin decirlo.

### 2.2 P0/P1 — Reglas: huecos y desviaciones vivas (auditoría de motor)

| Sev | Hallazgo | Evidencia |
|---|---|---|
| **P0** | **Ataque a carta de mano invertido.** En `applyAttackResult`, éxito contra carta de la mano → va a `S.neutralArea` y se pierde; fallo → descarte. La regla oficial (OBD "uncontrolled area") dice: **fallo** al intentar controlar desde tu mano → va al área neutral; éxito → capturada y a tu Power Structure. La spec local dice lo de OBD, y el test `test_fase2_rules.js:468-481` codifica la conducta invertida. | `engine.js:5478-5499`, `test_fase2_rules.js:468-481` |
| **P0** | **Atacar la propia mano sigue sin existir** (regla oficial: puedes atacar grupos de tu propia mano gastando su acción; si falla, la carta va al neutral y puedes reintentar; al final del turno se limpia). Spec y motor se contradicen. | `engine.js:3576-3584`, `SPEC-RULES.md:36` |
| **P0** | **Setup OBD incompleto**: falta (a) elegir 1 Group de la mano como primer títere en simultáneo (duplicados se devuelven), (b) repartir 4 Groups al área neutral al inicio. | `engine.js:1774-1807` |
| **P0** | **Sin ventana de reacción a la victoria**: `checkVictory` fija `gameover` al instante; el rulebook dice que los demás tienen ocasión de usar Plots/habilidades para impedirlo. | `engine.js:11205`, `11330-11350` |
| **P1** | Grupo capturado recibe `tokens=1` (la regla: no recibe Action token). | `engine.js:5506`, `5620` |
| **P1** | `placeCapturedSubtree` ignora el límite de flechas si no hay hueco al cerrar el ataque. | `engine.js:5616-5627` |
| **P1** | Guardia de primer turno mal: sólo bloquea ataques y en 2 jugadores; bloquea de más al 2.º jugador en su primer turno e impide que se usen Plots/habilidades sobre quien no ha jugado. | `engine.js:3477-3480` |
| **P1** | Eliminación incompleta: no retira mano/mazos/Resources del eliminado, no salta su turno (impacto real sólo con 3+ jugadores). | `engine.js:1810-1819`, `11224` |
| **P1** | Duplicados de Illuminati prohibidos (OBD los permite como facciones rivales; habilita Shangri-La compartida y botines). | `engine.js:1762-1765` |
| **P2** | `exchangeForPlot` exige `requireOwnMain` pero la regla es "Any Time". | `engine.js:2193-2194` |
| **P2** | Límite de 5 Plots auto-descarta las primeras al final del turno, sin elección ni disparo al excederse. | `engine.js:11169-11187` |
| **P2** | `globalPower` ausente (0 cartas) y 3 Illuminati-groups con `unverified` bloqueados (Cable TV, Subliminals, Hollywood). | dataset |
| **P2** | 3 `declared_noop` (`I Lied`, `Opportunity Knocks`, `Power for its Own Sake`) sin subsistema de triggers; se queman sin efecto. | `engine.js:8634-8641` |

**Lo verificado como correcto** (no tocar): matemática de ataque (P−R, ±4 alineaciones sólo del líder, +4 del maestro, +10/+5 posición, autodefensa multi-token, 11-12 siempre falla, <2 auto-fallo), privilegio, instant attacks (Assassination/Disaster), límite de mano 5 (Gnomes 6), intercambio 1 Illuminati ó 2 tokens → Plot, economía de tokens, victoria/eliminación básica, área neutral OBD (el fallo de control desde mano rival → neutral está en línea con OBD; el problema es el éxito), inmunidades, duplicados-agente, captura de subárbol, recursos linkados, slots de flechas de la UI.

### 2.3 Datos de cartas — exactitud

- **Cobertura oficial**: 412 nombres únicos vs 412 de la lista oficial ASCII de SJG. Cuadra el total.
- **Tipo incorrecto**: `Xanadu` (`Plots/INWO - Xanadu.png`, carta púrpura "Unique") es **Resource**, el dataset la tiene `type:'plot'`, `kind:'xanadu_loyal'`. Su texto es una habilidad pasiva de duplicados, no una Plot.
- **Nombres**: `Imposter` (la imagen dice **Impostor**), `Eco-Guerillas` (la imagen dice **Eco-Guerrillas**). Variantes legítimas de edición/impresión: `18 and a Half Minute Gap` (oficial `18 1/2-Minute Gap`), `Multinational Oil Companies` (imagen local; oficial `…Corporations`), `World War Three` (imagen local con cabecera NEW WORLD ORDER; oficial `NWO: World War 3`).
- **Deuda de stats**: 43 groups sin Power, 24 sin Resistance, 37 sin alineaciones, 91 sin atributos, `globalPower` 0; 44 grupos `unverified` y 26 `source-text-unmapped` (19 grupos + 7 plots).
- **4 huecos de texto**: `california`, `margaretthatcher`, `ollienorth`, `vaticancity` (los dos últimos además sin texto ninguno).
- **Lore/ediciones**: los 18 ficheros de Illuminati están girados 90°; el set no incluye Assassins ni SubGenius (es el base). Los textos de las 9 sociedades y sus metas especiales están implementados (`implemented-special` 18).

### 2.4 Lo que está genuinamente bien

Motor de 11.400 líneas con 159 `case` de efectos; 351 cartas clasificadas; 17 suites; guards estructurales en `gen_cards.js`; 3 taxonomías (`implemented*`/`source-text-unmapped`/`unverified`) honestas; 0 NaN/errores en auditoría mecánica; ventanas de reacción con contrato de dos pasos; no hay trampas de diseño en las reglas de ataque. La materia prima es buena.

---

## 3. Interfaz y UX — por qué se siente "AI slop"

### 3.1 Diagnóstico medido (Chrome real)

| Sev | Problema | Medición/evidencia |
|---|---|---|
| **P0** | **El registro queda tapado por la barra de mano** | `#handBar` sticky 382 px (y=609..991); `#logPanel` y=657..892, w=831; documento 1288 px en viewport 991. La barra cubre el log |
| **P0** | **13 botones planos en vez de una interfaz de juego** | `#actionBtns` 330 px, `max-height:240px`, `overflow-y:auto`; "5 · End turn" fuera del scroll; pasos como texto decorado, no como estado |
| **P0** | **Móvil inutilizable** | 390×844: `#handBar` **1128 px de alto**, empieza en y=1573, cartas de 92 px apiladas; no hay tap-to-zoom (`#cardPeek` sólo por hover); no hay handlers `touch`/`pointer` |
| **P0** | **Las fuentes del diseño nunca cargan** | CSS declara Cinzel y Special Elite sin `@font-face` ni `<link>`: todo cae a Georgia/Consolas |
| **P0** | **456 MB de arte** | 424 PNG 818×1111 (~1,1 MB); sin `srcset`, `loading=lazy`, `width/height`; `render()` reescribe `innerHTML` y `attach` de imágenes de nuevo; arranque real ~10 MB |
| **P1** | **Sin preview de combate ni dados** | `previewStrength()` existe pero la UI no muestra fuerza objetivo ni % de éxito; la tirada es un flash ✔/✖ y una línea de texto |
| **P1** | **El árbol de Poder no parece un árbol** | `.kids` es flex-wrap; el Illuminati raíz mide igual que un grupo; las flechas son texto ("N flechas libres"); no hay conectores ni sockets |
| **P1** | **Estado de selección en una frase** | Objetivos legales por 4 colores + leyenda de emojis; `#actionHint` cambia toda la frase; no hay chip persistente "Atacando X → Y" ni atenuación global |
| **P1** | **Log mezclado EN/ES y sin agrupar** | Log del motor en inglés + UI en ES; `i18n.sweep` sólo toca selectores concretos; sin colapso ni filtros por turno/tipo |
| **P1** | **Emojis como iconografía** | >30 en `ui.js` y 48 en `app.js`; cambian según SO y no heredan color/tamaño |
| **P1** | **Onboarding = muro de texto** | `showHowTo` de 4 pasos con emojis; `hint()` es una frase que se sustituye entera; setup con detalle por hover (inútil en táctil) |
| **P1** | **Mano sin separar Plot/Grupo** | Todo mezclado con 3 ordenaciones; un solo contador; no ves cuántas Plots llevas de 5 ni tu límite |
| **P2** | **Cromo de "expediente" compitiendo** | 4 fondos, marcos interiores, sello TOP SECRET rotado, "EXPEDIENTE CLASIFICADO…"; no comunica estado |
| **P2** | **Tablero invertido y vacío** | Rival arriba-izquierda, yo arriba-derecha; paneles sin campo; con 2 grupos el 60% es vacío |
| **P2** | **Sin ajustes** | Velocidad e idioma en localStorage suelto; sin sonido, sin opciones de accesibilidad |
| **P2** | **No hay guardar partida** | `localStorage` sólo guarda `inwo_speed` e `inwo_lang`; refrescar pierde la partida |

### 3.2 Rediseño estilo MTG Arena (resumen operativo; detalle completo en §6 del informe de UI)

**Principios:** la carta es protagonista; una acción primaria por estado; campo espejo (rival arriba, yo abajo, neutral al centro); el estado se ve (fase, paso, fuerza, %), no se lee; lo legal se ilumina *in situ* y lo inválido se atenúa; táctil primero; color con semántica fija (ámbar = tú/acción, cian = selección, verde = legal, rojo = objetivo/peligro, violeta = Plot/NWO).

**Wireframe escritorio 1440×900 (sin scroll de página):**
```
TopBar 48: logo | Turno · Fase · Paso 2/5 | Meta 4/12 | ★3 ●7 | [Registro] [⚙] [?]
RIVAL 250: [Illuminati 150 + 4 sockets] ── hijos con conectores ── mano 4P/2G
NEUTRAL 96: carril horizontal de cartas + contador
TÚ 280: árbol con conectores (Illuminati raíz 160) ─ Recursos ─ Plots expuestos
ActionDock 52: [Paso 3/5: elige atacante] [Robar Plot] [Takeover] [Atacar] [Más▾] [Fin ▶]
MANO 176: abanico, 13 cartas 132×180, solape, hover 1.5× + inspector lateral 360
```
Registro y ajustes: drawers laterales de 320 px que se abren **encima** sin mover el campo.

**Móvil 390×844:** top 44 (Turno·Paso·★), rival plegado 64, neutral 88 scroll-x, mi campo 240, dock 56 con UN botón primario, mano en carril horizontal con `scroll-snap`; **tap en carta → bottom sheet 70vh** con carta 340 px, texto y botones contextuales (Jugar/Colocar/…).

**Sistema visual:** base `#0A0D14`, superficie `#121722`, elevada `#1B2230`; tinta `#F2F4F8`, mute `#9AA3B2`; ámbar `#F5B841`, cian `#4CC9E0`, verde `#52D273`, rojo `#F0555A`, violeta `#B598FF`. **Dos fuentes woff2 locales** (OFL) con `@font-face` + `preload`, o si no se empaquetan, `system-ui` y se quita la promesa de Cinzel. **Sprite SVG** de 24×24 con `currentColor` y cero emojis en la UI. Espaciado 4/8/12/16/24/32; foco `2px solid cian`.

**Componentes clave:**
- `Card` 132×180 con `srcset` (160/240/360) AVIF/WebP, `width/height`, `loading="lazy"` fuera de la mano.
- `HandFan` (conserva `#handCards` sin max-height, `align-items:flex-end`, hover ≥1.4, `transform-origin:bottom center`, delegación `mouseover/mouseout` que exige `test_hand_peek.js`).
- `CardInspector` único (fusiona `#cardPreview` y `#cardPeek`): lateral 360 / bottom sheet.
- `ActionDock + TurnTracker`: stepper de 5 pasos y **un botón primario contextual** + "Más acciones" en popover; motivos en `title` de los deshabilitados.
- `TreeView`: Illuminati raíz grande con 4 sockets + hijos en columnas con conectores + hueco `+` + tokens como puntos.
- `CombatPreview`: fuerza = `previewStrength()`, **% de éxito = P(2d6 ≤ F) con 11-12 fuera** (tabla `W2D6` ya está en ai.js:84-89), suma visible de aliados/oposiciones, dados animados y resultado grande.
- `ReactionTray`: bandeja centrada sobre la mano para las ventanas (`pendingAttack/Roll/Event/Negation/Peek`), sin temporizador.
- `LogDrawer` por turno y filtros; `SettingsSheet` (velocidad IA, idioma, sonido WebAudio sintético, reducir movimiento, reiniciar).

**Fases de UI propuestas** (con criterios de aceptación en `plan.md`): F0 red de seguridad/capturas → F1 shell y layout (sin sticky, log visible, 13 cartas en una fila ≥120 px, móvil handBar ≤260 px) → F2 tipografía + iconos SVG → F3 pipeline de imágenes (<1,5 MB inicial) → F4 dock contextual + combate con % y dados → F5 móvil/tap, onboarding, ajustes → F6 QA (axe, teclado, reduced motion).

---

## 4. IA y diversión / game feel

### 4.1 Hechos verificados

- **Los filtros de `mechanicsStatus` en `ai.js:127, 164, 235`** exigen `implemented`/`implemented-special`; en el dataset **no hay ningún Plot ni Resource con ese estado** (están `implemented-pending-engine`). El motor sí los ejecuta (`rejectUnverifiedCard` sólo bloquea unverified/unmapped genéricos; `E.playPlot` tiene ~96 cases). La IA juega con ~10% del mazo.
- Medición de 30 partidas IA-vs-IA (819 turnos): 0 Resources, 0 acciones de grupo, ~0,07 Plots/turno (sólo reactivas de ventana como Bribery/Murphy's Law, quemadas sin valorar), 2.403 ataques declarados, **893 rechazados (37%)** por inmunidades/objetivos ilegales que `candidateAttacks` no filtra, 840 canjes ★→Plot, 819 extra draws, 819 takeovers, **6,85 Plots y 3,63 Resources en mano** al cerrar turno, 27,3 turnos/partida, **~10% sin acabar al tope de 80**.
- Ventanas: `settleWindows` cubre negación, LYHF, Lips, Mask, AlignEdit, Draw, Event, Roll, pero **no** `pendingPeek`, `pendingCoverup`, `pendingResDestroy`, `pendingTurnStart`, `pendingAttack`; `settleDrawWindow` no comprueba `byPid` humano. Si la IA empieza a jugar cartas, hay que cerrar antes estas ventanas o `E.endTurn` lanzará y la partida se colgará.
- Competencia estratégica: `goalInfo` sólo mira `progress.groups` (Cthulhu/Shangri-La/UFOs mal modelados; nunca llama a `declareGoalVictory`); `leaderPid` ordena por grupos, no por distancia a la victoria; `placeUnder` elige el host más profundo (peor bonus +0 en vez de +10); `estimateControl` ignora poder actual/bonuses; defensa razonable (autodefensa si fuerza ≥7), oposición/ayuda eligen el grupo más fuerte sin comprobar alineamiento (el `catch` se come el intento). Muestra de 60 partidas: gana Discordian 13, Adepts 9, Gnomes 8, Bavarian 7, Network 7, Cthulhu 6, Bermuda 2, **Shangri-La 0, UFOs 0**; todas por meta básica.
- Game feel: sin audio en todo el proyecto; sin tirada animada (sólo número); sin preview de probabilidad; sin confeti/victoria animada; sin "¿seguro?" en acciones destructivas; sin dificultad; sin semilla/reto diario; sin historial; la velocidad de IA es 4 s/acción base (partida IA-vs-IA de 27 turnos = larga); la IA rival en vs-humano "parpadea" sin narrativa. Log sin resumen de turno.

### 4.2 IA v4 — qué hay que construir (resumen; playbook completo en el informe de IA)

1. **Contrato con el motor**: quitar filtros de estado; tabla `kind → {play, ventana, resolver, coste, target/opts}` derivada de `engine.js`; driver genérico que cierre TODAS las ventanas (`pendingPeek/…`); no tocar `pendingDraw` humano.
2. **Lector de meta real**: `victoryStatus().progress` (groups, destroyed, peacefulPower, powerTotal, goalCards); distancia normalizada por rival; reloj de carrera.
3. **Evaluación**: valor de nodo (poder actual, subárbol, sinergia, posición, meta, riesgo); valor de carta en mano; presupuesto de tokens/fichas/mano con coste de oportunidad.
4. **Playbook por familia** (15 familias de kinds): victoria/goals, economía/recursos, control de mesa (boosts), ataques, negación/interacción, espionaje/robo, globales/impuestos, temporales, reactivas de Illuminati.
5. **Riesgo y oposición**: P(éxito) con W2D6, iterar candidatos legibles, ayudar al líder/meta.
6. **Dificultad** Fácil/Normal/Difícil con ruido y omisiones controladas; **semilla determinista** y runner headless con winrate por Illuminati, cobertura de kinds jugados, 0 ataques rechazados, 0 ventanas abiertas al cerrar turno.

### 4.3 Diversión — mejoras ordenadas (impacto/esfuerzo)

**P0 (alto impacto, bajo esfuerzo):** (1) arreglar filtros IA + cerrar ventanas; (2) preview de ataque con % y desglose; (3) dados animados + banner de resultado; (4) "¿seguro?" en acciones destructivas; (5) sonido procedural WebAudio (~40 líneas); (6) resumen de turno narrado ("Turno 7 · robaste 2 · colocaste X · 2 ataques (1 ✔)").

**P1:** confeti/victoria + pantalla de estadísticas; selector de dificultad; reto diario/semilla; **modo 3-4 jugadores hot-seat / multi-IA** (el motor está pensado para N; la UI sólo permite 2, y el usuario pide "oponentes y las IAs"); feedback de amenaza y "te faltan N"; IA con voz/personalidad por Illuminati.

**P2:** tutorial interactivo de 3 pasos; replay/espectador con pausa y salto; ranking/historial local.

---

## 5. Rendimiento, carga y calidad web

- **Arranque medido (localhost)**: 22 peticiones, ~10,1 MB transferidos; 9 PNG = 7,6 MB (las cartas visibles); 12 JS = 2,3 MB (`cards.js` 1,14 MB + `engine.js` 641 KB); DOMContentLoaded 165 ms / load 256 ms. En 4G (~5 Mbps) los 10 MB son ~16 s sólo la primera pantalla; en una partida con 20 cartas visibles, decenas de MB.
- **Assets**: 456 MB de PNG 818×1111 (~1 MB/carta). No hay `srcset`, `loading=lazy`, `decoding=async`, `width/height`; `render()` reescribe `innerHTML` de `#board`/`#handCards` y recrea `<img>` (re-fetch de caché/decodificación por cambio de nodo).
- **Datos duplicados**: `cards.js` ya contiene `text`; `cardtexts_data.js` (101 KB) duplica OCR; `cardstats_known.js`, `cardstats_fix.js`, `statsfix.js`, `texts.js` son parches encadenados; 13 `<script>` clásicos sin `defer` (orden obligatorio imágenes→cards→…→i18n).
- **Rutas de imagen**: verificar todas contra disco antes de tocar `img` (el manifiesto `images.js` se generó del disco; `cards.js` referencia 421 `img` distintas sin duplicados).
- **Plan P0/P1/P2**: script offline de imágenes → 3 tamaños (240/360/540) WebP/AVIF + JPEG de respaldo y manifiesto; `imgTag` con `srcset/sizes/width/height/loading=lazy` (excepto cartas de la mano); `Card` con relación fija; fusionar/minificar datos o cargar `cards.js` diferido tras pintar el shell; service worker opcional/PWA respetando `file://` (no usar `fetch`/ES modules: el juego debe seguir abriendo `game/index.html` directamente); fuentes woff2 locales pequeñas (≤60 KB) o `system-ui`; CSS crítico; cache-busting por hash en vez de `?v=72`.
- **Limpieza**: borrar 13 directorios vacíos, `_f2dbg.js` y `tmp_*.txt` trackeados (~2 MB); actualizar README/ROADMAP/BIBLIA/AUDITORIA_ATOMICA al estado real (17 suites, 351 clasificadas, L74).

---

## 6. Accesibilidad (WCAG 2.2 AA)

- **Contraste**: la paleta es buena en general (bone/navy 17,6:1; muted/panel 7,9:1; cyan 8,1:1; gold 9,3:1). **Falla el rojo `#E5484D` sobre panel `#131A3A` = 4,34:1** (<4,5 para texto normal; vale para botones danger y textos de error). Depender sólo de color (bordes verde/rojo/cian/violeta) en objetivos y alineaciones no cumple "use of color" (1.4.1): hace falta icono/patrón/etiqueta.
- **Teclado**: los `.node` y `.slot` tienen `role="button" tabindex="0" aria-label` y `#board` maneja Enter/Espacio (`ui.js:2946`); las cartas de mano son `<button>`. Faltan handlers de `touch`/`pointer` (0 en todo el JS) → **en móvil no hay forma de inspeccionar una carta antes de jugarla** (el peek es sólo hover). Los overlays tienen `tabIndex=-1` y algunos focusables, pero revisar focus-trap en `showHowTo`/`showGameOver` (sólo `prompt()` implementa trap).
- **Semántica**: `lang="en"` por defecto pero la UI se muestra en español si `localStorage` tiene `es` (y el setup se pinta con literales ES antes del sweep); iconos son emojis sin `aria-hidden` en varios casos; `#logLines` tiene `aria-live="polite"`; las imágenes tienen alt con nombre de carta (bien); `h1::after` "NEW WORLD ORDER" es CSS, no traducible.
- **Movimiento**: `prefers-reduced-motion` está implementado; `.hpill.atk` y `.pulse`/`.blinkAtk` parpadean (revisar frecuencia <3 Hz).
- **Móvil**: fallo de layout P0 (handBar 1128 px) + ausencia de tap-to-zoom.
- **Acciones concretas**: sustituir emojis por sprite SVG con `aria-hidden` + `aria-label`; unificar idioma (i18n por claves, no por texto literal); `aria-disabled` + motivo visible en acciones no legales; focus visible en todo; zoom de texto; objetivos con icono además de color; contraste del rojo a ≥4,5; `lang` dinámico y `<html lang>` correcto al cambiar idioma.

---

## 7. Plan por fases (a aprobar antes de ejecutar)

**Regla de oro:** cada fase termina con `node --check`, `npm test` (17+ suites), `FASE 4` en el mismo estado o mejor, y verificación en navegador real (Playwright/BrowserOS) — los tests de Node no vieron el P0 de la mano injugable (P1-075) ni el rechazo silencioso (P1-076).

### Fase 0 — Saneado y quick wins (1-2 días)
1. **Decisión de canon**: Limited vs Unlimited. Recomendado: Unlimited/Factory Set (fuente: Card Changes oficial). Crear `textUnlimited`/overlay de errata y aplicar a las cartas implementadas afectadas (11 Reload, Gnomes, +10, …).
2. **Datos**: `Xanadu` → resource; `Imposter`→`Impostor`; `Eco-Guerillas`→`Eco-Guerrillas`; añadir guardas al generador para tipo/nombre (comparación con lista oficial en CI); limpiar basura de root (dirs vacíos, `_f2dbg.js`, `tmp_*`).
3. **IA P0**: quitar los filtros `mechanicsStatus` de `ai.js:127/164/235`; implementar cierre de todas las ventanas (`pendingPeek`, `pendingCoverup`, `pendingResDestroy`, `pendingTurnStart`, `pendingAttack`) y `byPid` en `pendingDraw`; ampliar `test_ai_vs_ai.js` con métricas (kinds usados, 0 rechazos, 0 ventanas abiertas).
4. **UI P0**: quitar `sticky` de `#handBar` y la superposición con el log; hacer que "Terminar turno" sea siempre visible; cargar fuentes reales (woff2 locales) o pasar a `system-ui`; primer corte móvil (barra ≤ 260 px).
5. **Docs**: actualizar README/ROADMAP/S BIBLIA/AUDITORIA_ATOMICA al estado real; informe de esta auditoría en `docs/audit/`.

### Fase 1 — Fidelidad de reglas (3-5 días)
1. Invertir la rama de mano (`applyAttackResult`) y **reescribir el test P1-004**; implementar atacar la propia mano (con reintento y limpieza al final del turno).
2. Ventana de reacción a la victoria (reusar `pendingEvent`/`pendingNegation`) antes de fijar `gameover`.
3. Setup OBD: primer títere simultáneo + 4 grupos al área neutral + guardia de primer turno correcta (ataque + Plots/habilidades).
4. Grupo capturado sin ficha; `placeCapturedSubtree` con flechas; eliminación completa (mano/mazos/Resources, salto de turno, check fuera de `endTurn`); duplicados de Illuminati permitidos; `exchangeForPlot` Any Time; límite de mano con elección.
5. Tests de regresión para cada punto; probar 3-4 jugadores en motor.
6. Datos: rellenar `globalPower` desde imagen/FAQ (o documentar bloqueo); cerrar 44 unverified + 26 unmapped con la misma disciplina (lotes); 4 huecos de texto.

### Fase 2 — Rediseño UI/UX estilo MTGA (7-10 días, por sub-fases F0-F6 de §3.2)
Shell + campo espejo + dock contextual + stepper + mano en abanico + inspector + preview de combate con % + dados animados + log drawer + setup rediseñado + móvil (tap-to-zoom, bottom sheet, carril) + fuentes/iconos propios + pipeline de imágenes + ajustes. Gates medibles: 1440×900 sin scroll de página; 13 cartas en una fila; log visible sin tapar; móvil handBar ≤260 px; carga inicial <1,5 MB; 0 emojis en DOM; contraste AA.

### Fase 3 — IA v4 y diversión (4-6 días)
Contrato de ventanas + lector de meta + evaluación + playbook por familias + dificultad + semilla; preview de % y dados (si no entró en F2); sonido WebAudio; resumen de turno; confeti/victoria; "¿seguro?"; 3-4 jugadores vs varias IAs; reto diario; tutorial contextual; ranking local.

### Fase 4 — Datos y pulido (continuo)
Cerrar deuda de estadísticas con fuente oficial carta a carta; catálogo de recursos Gadget/Artifact; triggers de suceso (`I Lied`, `Opportunity Knocks`, `Power for its Own Sake`); reauditoría visual en Chrome real.

---

## 8. Qué quedó fuera / no verificado

- No edité ni commiteé nada (auditoría de solo lectura).
- No ejecuté `npm run build:cards` ni `gen_cards.js` (habrían reescrito `cards.js`).
- No verifiqué las 421 cartas una a una contra su imagen (sólo contra la lista oficial de nombres/tipos y una muestra visual: Xanadu, Impostor, Eco-Guerrillas, Multinational Oil, World War Three, Gnomes, Bank Merger, Albino Alligators).
- No medí rendimiento en red móvil real ni con device throttling (sólo localhost).
- No probé partidas humanas completas E2E en navegador (sólo carga, setup, inicio y una partida vs IA observada).
- El subagente de datos y el de accesibilidad cayeron por modelo no disponible (`nvidia/glm-5.3-flash`); esas dos áreas las cubrí yo directamente.
- Los subagentes de motor/IA no ejecutaron `npm test` (lo ejecuté yo: 17/17).

## 9. Fuentes oficiales consultadas

- Lista oficial de cartas INWO (ASCII, 18-abr-1995): https://www.sjgames.com/inwo/lists/il_ascii.txt
- World Domination Handbook v1.2 / reglas: https://www.sjgames.com/inwo/rules/
- One Big Deck (reglas oficiales del variante): https://www.sjgames.com/inwo/rules/variants/onebigdeck.html
- Card Changes Limited vs Unlimited (6-may-1995): https://www.sjgames.com/inwo/errata/Card_Changes.html
- FAQ/erratas: https://www.sjgames.com/inwo/errata/ y https://www.sjgames.com/errata/illuminati/
- Wikipedia INWO (ediciones, 403 cartas base + Illuminati, historia): https://en.wikipedia.org/wiki/Illuminati:_New_World_Order


---

## Anexo — Fase 0 ejecutada (2026-12-27, tras el OK del dueno)

Decisiones del dueno: canon **Unlimited / Factory Set**; **solo 2 jugadores** por ahora; arrancar ya.

Cambios aplicados:
- **0.1 Unlimited**: 11 cartas "Reload" implementan la errata 1995 (accion del Illuminati; un grupo o
  varios con Poder actual <=5; excluye grupos con ficha o impedidos). Gnomes of Zurich pierde el +4.
  Textos, UI y tests actualizados. Deltas pendientes listados en docs/audit/CARD_EDITION_DELTAS.md.
- **0.2 Datos**: Xanadu -> resource (13-linea: type override + caso en playResource + veto de
  duplicados por Resource); Imposter -> "Impostor"; Eco-Guerillas -> "Eco-Guerrillas"; guardas en
  gen_cards.js + test_card_data_integrity.js.
- **0.3 Limpieza**: borrados 13 dirs vacios (node *, undefined), _f2dbg.js, tmp_*.txt; .gitignore.
- **0.4 IA**: quitados los filtros mechanicsStatus de ai.js (127/164/235) -> juega Plots y Resources;
  settlePeekWindow, settleCoverupWindow, settleResDestroyWindow, settlePendingAttackWindow,
  guarda humana en pendingDraw; prefiltro de ataques legales (immuneFrom, Discordian, attack_immune).
  Medido: 10 partidas IA-vs-IA, 0 ataques rechazados (antes 37%), Resources en juego (1-6), 8-16
  jugadas por partida, 0 cuelgues. pendingTurnStart NO se cierra (motor solo lo abre para humanos).
- **0.5 UI**: shell flex (header fijo, main con scroll, mano al pie, sin sticky que tape el log);
  #logPanel a todo el ancho; #actionBtns sin scroll interno (End turn visible); fuentes locales
  woff2 (Cinzel 26 KB, Special Elite 53 KB) con @font-face+preload; movil: handBar 1128px -> 257px,
  mano en carril horizontal, acciones en fila desplazable, #cardInfo oculto.
  Medido en Chrome 1440x900: docH=900 (sin scroll de pagina), main 453px con scroll interno,
  log dentro de main (no tapado), End turn en y=814 (visible), 2 filas de cartas.
- **0.6 Docs**: README, ROADMAP, AUDITORIA_ATOMICA, CARD_EDITION_DELTAS; este informe copiado a
  docs/audit/AUDITORIA_2026-12-27.md.

Verificacion: `npm test` -> ALL TESTS PASSED (18) tras regenerar cards.js (node gen_cards.js);
test_fase4_cards -> FASE 4 COVERAGE PASSED (351; 0 sin mecanica; 0 bloqueadas); test_i18n_logrules
-> PASSED (0 pass-through en 40 partidas IA-vs-IA con la IA jugando recursos); Chrome sin errores.

Pendiente de Fase 1 (no tocado): ataque a mano invertido/ataque a propia mano, ventana de reaccion a
la victoria, setup OBD (lead + 4 neutral), ficha de capturado, eliminacion completa, duplicados de
Illuminati, etc. (ver hallazgos del informe).


---

## Anexo — Fase 1 ejecutada (2026-12-27, segundo lote)

Reglas corregidas (rulebook WDH + One Big Deck):
- **Ataque a la propia mano** (OBD): se ataca SOLO una carta de TU mano; exito => capturada bajo la
  flecha del grupo atacante, sin ficha; fallo => AREA NEUTRAL (antes el motor invertia exito/fallo y
  atacaba la mano rival). Excepciones Adepts of Hermes y The Bronze Head: permanece en la mano.
- **Interferencia**: en ataque a la propia mano ningun otro jugador puede ayudar/oponerse.
- **Captura normal**: el grupo capturado nace con tokens=0 (antes 1); se coloca bajo la flecha del
  atacante si cabe (si no, siguiente flecha libre); sin hueco => se descarta (rulebook 607-608).
- **Guardia de primer turno** (rulebook 79-84): no se puede atacar, atacar instantaneo ni targetear
  con cartas a un rival que aun no ha completado su primer turno; el 2.o jugador si puede atacar al
  1.o en su primer turno (antes twoPlayerGuard bloqueaba a ambos).
- **Eliminacion**: arreglado countControlled (incluia al Illuminati -> nunca eliminaba). Ahora usa
  countPuppets; su mano de grupos va al AREA NEUTRAL, Resources y Plots salen de juego, se salta su
  turno; si solo queda un jugador vivo, gana (checkVictory). Eliminacion comprobada tras ataques y
  en endTurn. Desviacion declarada: exige hadPuppet (haber tenido algun titere).
- **Duplicados de Illuminati** permitidos (facciones rivales); setup UI y concreteIds actualizados.
- **exchangeForPlot** permitido en cualquier momento de fase main (antes solo tu turno).
- Tests: nuevo test_fase1_rules.js (25 aserciones) + actualizaciones en test_fase2_rules.js,
  test_p0_invariants.js; fixture drains para ventanas aleatorias.

Pendiente de Fase 1 (no tocado): ventana de reaccion a la victoria; setup OBD con eleccion
simultanea de primer titere y 4 grupos al area neutral; limite de mano con eleccion del jugador.

Verificacion: npm test -> ALL TESTS PASSED (19); test_fase2_rules 4/4 corridas; test_fase1_rules
5/5; Chrome smoke sin errores; mismo Illuminati para ambos jugadores permitido en setup.


---

## Anexo — Fase 2 + Fase 3 ejecutadas (2026-12-27, tercer lote)

**Fase 2 (UI/UX MTGA, primer corte fuerte)**
- Miniaturas JPEG 360px para las 421 cartas en thumbs/ (script reproducible scripts/build_thumbs.ps1):
  16,5 MB total (~40 KB/carta) frente a ~456 MB de PNG. La carga inicial de imagenes baja de ~7,6 MB
  a ~0,26 MB. imgTag, preview, cardPeek, setup y game over usan la miniatura.
- Mano en UNA fila con solape (abanico) en escritorio: 13 cartas en 1 fila, hover 1.45x z-index 30;
  en movil carril horizontal.
- TurnTracker en cabecera: stepper 1 Robar - 2 Takeover - 3 Acciones - 4 Extras - 5 Fin con el paso
  actual resaltado (oculto en movil).
- CombatPreview: en la barra de ataque se muestra Fuerza actual y % real de exito (tabla 2d6 con
  11-12 fallo automatico; <2 = 0%) y el desglose en el title.
- Animacion de dados 2d6 (diceFx) con el par real que genero el motor (S.lastDice) + sonido procedural.
- Pulido visual: paneles planos con borde redondeado, sin marco "EXPEDIENTE CLASIFICADO", sin las 4
  capas de fondo, botones redondeados; layout flex sin solapes (mantenido).
- Verificado en Chrome: 1440x900 docH=900, mano 1 fila, 18 imagenes thumbs (0 PNG), sin errores;
  movil 390x844 handBar 257px, 1 fila, docH=844.

**Fase 3 (IA + diversion, primer corte)**
- IA: goalInfo lee el progreso REAL por faccion (groups / destroyed / peacefulPower / powerTotal /
  goalCards). Playbook ampliado: token_gift (Unlimited), bulk_power, resource_recover, token_wither,
  tax_reform, peek_* (resueltas por settlePeekWindow), buffs con objetivo (def_triple,
  resistance_increase, group_boost_timed, tripled_once, control_arrows, link_effect, messiah),
  feud_pick; habilidades activas de grupo via useGroupActions (group_action / combo_bonus.ga).
- i18n: +35 reglas LOG_RULES para cubrir los 557 logs nuevos (pass-through 0 en 40 partidas).
- Confeti de victoria + sonido WebAudio (dados y victoria) sin assets.
- 8 partidas IA-vs-IA: todas terminan (13-26 turnos), mas recursos y acciones en juego.
- Tests: npm test -> ALL TESTS PASSED (19).

Pendiente honesto: Fase 1 (ventana de reaccion a la victoria, setup OBD con lead+4 neutrales, limite
de mano con eleccion); Fase 2 (iconos SVG propios, tap-to-zoom movil, inspector lateral, dock
contextual de un boton); Fase 3 (dificultad, semilla, resumen de turno); Fase 4 (datos).
