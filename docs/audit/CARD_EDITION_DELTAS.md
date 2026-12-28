# Deltas Limited Edition vs Unlimited / Factory Set

Decision del dueno (2026-12-27): **canon = Unlimited / Factory Set** (World Domination
Handbook v1.2). Los escaneos del repo son **Limited Edition (1994)**: su arte se conserva,
pero las REGLAS que manda el motor son las de la errata oficial
(`https://www.sjgames.com/inwo/errata/Card_Changes.html`, 6-may-1995).

## Aplicado en Fase 0 (2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| 11 "Reload": Bank Merger, Dollars for Decency, Flower Power, Freaking the Mundanes, Gang War, New Federal Budget, Pledge Drive, Red Scare, Reload!, Tax Breaks | Cuesta 1 accion del Illuminati; solo UN grupo X **o** dos o mas cuyo Poder ACTUAL sume <=5; no puede beneficiar a un grupo que ya tenga ficha ni a uno al que se le impida recibirla | `gen_cards.js` TOKEN_FX: `unlimitedReload:true` + texto Unlimited; `engine.js` `case 'token_gift'`: coste, pool elegible, seleccion determinista (maximo numero con suma <=5; si no, el de mayor Poder), pago despues de validar. `Full Moon` (reloadAny): cualquier numero de Fanaticos, cuesta igualmente la accion |
| Gnomes of Zurich | Pierde el +4 a controlar Corporate/Banks | `gen_cards.js` ILLN gnomes sin `bonus`; textos UI (`ui.js` ILLUDOC/tl/gloss) actualizados; test P1-009 #8 ahora afirma que NO hay +4 |

## Aplicado tras Fase 3 (lote A, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| The Oregon Crud | Poder 24; destruye si la tirada supera por > 10 | `gen_cards.js` (`power 24`, `destroyMargin 10`) + texto; regenerado `cards.js`; 3 aserciones en `test_fase1_rules.js` (S8) |
| Weather Satellite | +10/-4 a Hurricane, Rain of Frogs o Tornado | TEXTO actualizado en `gen_cards.js`. LIMITACION DECLARADA: el motor solo modifica `S.attack` (ataques declarados); Hurricane/Rain of Frogs/Tornado son Instant Attacks (`pendingAttack`) y no pasan por `E.weatherMod`, asi que el +10/-4 no esta cableado (el +4/-2 a otros ataques a Destroy contra Places si) |
| Eliza | "No group may have more than one Eliza" | `case eliza_link` rechaza segunda Eliza en el mismo anfitrion; texto actualizado; asercion en `test_fase1_rules.js` |
| Clipper Chip | "No player may have more than one Clipper Chip in play at a time" | `case clipper_chip` rechaza segundo Clipper del mismo jugador; texto actualizado; asercion en `test_fase1_rules.js` |

## Aplicado tras Fase 3 (lote B, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| China | -20 a cualquier intento de destruirla (tambien Disaster) | `gen_cards.js` L70 (`controller_token_if` + `destroyPenalty: -20`, que ya usa el mismo kind del token extra Corporate) + `destroyDefenseBonus` lee `effect.destroyPenalty` y lo pliega como bonificacion a la defensa. BUG DE SIGNO corregido en el mismo sitio: `destroyPenalty` (Red Cross -15) sumaba al atacante en vez de restarle; ahora `b -= value`. Tests L69 C actualizados |
| Video Games | +3 a controlar Computer groups; +1 Poder a los DEMAS Computer que controlas | `gen_cards.js` L70 `combo_bonus` con clausula `atk` vs attr computer y `computerBoost: 1`; `curPower` escanea la estructura del dueno (excluye el propio nodo). Nota: "Convenience Stores" no existe en este set; solo se cablea la clausula Computer |
| Nephews of God | 2d6 al empezar el turno; 6 o menos = 1 robo extra de cualquiera de tus mazos | `gen_cards.js` L70 kind `nephews`; `beginTurn` tira y pone `flags.nephewsExtra`; `drawPlot`/`drawGroup` consumen el flag como robo extra (patron `pentagonExtra`); `publicState.nephewsExtra` + botones "(extra)" en la UI; reglas i18n de los dos logs nuevos |

## Aplicado tras Fase 3 (lote C, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| Volcano | Poder 18; destruye si la tirada supera por > 2 | `gen_cards.js` (power 18, destroyMargin 2) + texto; regenerado `cards.js`; test L13 C de `test_fase2_rules.js` actualizado (margen 8>2 con tirada 10) |
| Book of Kells | Linkeado a Magic: ficha de accion extra cada turno; no puede hacer Attack to Destroy en ese turno | Texto Unlimited (el motor ya daba la ficha extra y bloqueaba Destroy) |
| Hawaii | Ficha extra EACH TURN | Texto (el motor ya la da cada beginTurn) |
| Flying Saucer | Texto del ultimo parrafo Unlimited (takeover extra solo para Resource, paga el Plot de arriba) | Texto (coincide con `E.saucerTakeover`) |
| Lawyers | Texto Unlimited + "You do not have to pay taxes to the IRS" | Texto. La clausula de impuestos es declarativa: el IRS de este juego es un grupo `unverified` sin sistema de impuestos cableado |
| A.M.A. | Texto Unlimited completo (+ "May aid or oppose any attack made by, or against, any Science group") | Texto (mechanica `combo_bonus` ya alineada) |
| Israel | "The privilege is negated." | Texto |
| Italy | "as a free move ... no Action token required" | Texto |
| S.M.O.F. | "Has an extra +4" | Texto |
| Hoax | "That card is canceled." | Texto |
| Center for Weird Studies | "discard any Plot card from your hand" | Texto |
| Assertiveness Training, Fundie Money, Jake Day, Kinder and Gentler, Liberal Agenda, Nationalization, Power Corrupts, Privatization, Straighten Up | fuera "either the Illuminati, or" de la 2a frase + parrafo "Alternatively, one Illuminati action will do the job." | Texto en las 9 entradas `force_align` |

## Aplicado tras Fase 3 (lote D, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| Orbit One | "Each Science group directly controlled by Orbit One lets you draw one extra Plot card per turn." + "not affected by any Disaster cards except Nuclear Accident and Meteor" | `gen_cards.js` L70 `combo_bonus` con `orbitExtra: true` y `disasterImmune: { except: [nuclearaccident, meteorstrike] }`; `beginTurn` suma 1 robo extra de Plot por hijo Science directo (mismo contador `pentagonExtra` que Pentagon, comprobado con `hasAttr(..., science)` porque Science es ATRIBUTO, no alineacion); texto Unlimited |
| Moonbase / familia disasterImmune | — (bug de alcance) | `applyPlotInstantAttack` comprobaba `disasterImmune` recorriendo TODA la estructura del dueno (cualquier carta con inmunidad volvia inmunes a todos sus grupos). Ahora se mira SOLO el nodo objetivo. Regresion en test_fase1_rules §11 |

## Aplicado tras Fase 3 (lote E, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| Voodoo Economics | Texto Unlimited: "You must spend your Illuminati action... No player may use this card more than once a game... Requires Illuminati Action and Discard" | `gen_cards.js` texto; `case deck_manip` modo burn: valida y gasta 1 accion del Illuminati y marca `flags.voodooUsed` (1 vez por jugador y partida), todo ANTES de quemar; pruebas en test_fase1_rules §12 |

## Aplicado tras Fase 3 (lote F, 2026-12-27)

| Cartas | Cambio Unlimited | Implementacion |
|---|---|---|
| Upheaval! | "may be played at any time, but only after all players have completed their first turns" | `gen_cards.js` `allFirstTurns: true` + texto; `case global_discard` rechaza si algun jugador tiene `turnsCompleted < 1` antes de validar/retirar nada. Fixture L20 ya usaba `allowTargetingRivals()` |
| Seize the Time! | "all your groups except your Illuminati get Action tokens"; "may not draw any cards for any reason, or play any Plot card"; "You must spend your Illuminati action"; "may not be used until each player has finished his first turn" | `gen_cards.js` (`illumAction`, `allFirstTurns` + texto Unlimited); `case turn_control` valida y gasta 1 ficha del Illuminati y marca `flags.noIllumGainNext` para que el turno especial NO reparta ficha de Illuminati; `playPlot` rechaza cualquier Plot del jugador durante el turno especial (`noDrawTurn`, que `endTurn` limpia al devolver el turno; `turn_control` exento para que el rechazo de "once a game" siga saliendo del case). Fixture `freshL14` fija `turnsCompleted>=1` |

### Comprobado ya vigente sin cambios (lista de pendientes estaba obsoleta)

- `+10 plots` (15 cartas): `BOOST10_TAIL` ya incluye "If used for defense, the bonus lasts until the end of the current turn and does not count toward any Goal" y Albino Alligators su variante ("Goals").
- `Clone Arrangers`: `E.cloneRevive` ya borra el cardId de `destroyedByMe`/`assassinatedBy` del asesino y el texto ya trae la frase Unlimited.
## Verificado que ya sigue el texto Unlimited (sin cambio)

- `Shangri-La`: +5 defensa contra ataques (incluye Instant). 
- `Bavarian`, `Diskordian/Discordian`, `Cthulhu`, `Network`, `UFOs`, `Adepts`, `Bermuda`: efectos y metas coinciden con la carta.

## Pendiente de revisar/implementar (Fase 1-4)

Lista oficial de cambios de `Card_Changes.html` que afectan a cartas del set:

- (lotes A-C hicieron: Oregon Crud, Weather Satellite, Eliza, Clipper Chip, China, Video Games, Nephews of God, Volcano y los textos de Card_Changes listados en los lotes B y C)
- (lote D hizo: Orbit One; y corrigio el alcance de `disasterImmune` de Moonbase)
- **+10 plots** (`Albino Alligators`, `Benefit Concert`, `The Big Score`, `Cold Fusion`,
  `Harmonica Virgins`, `Infobahn`, `Jihad`, `Just Say No`, `Martial Law`, `Martyrs`,
  `Pulitzer Prize`, `Save the Whales`, `Slush Fund`, `Stock Split`, `Terrorist Nuke`):
  Unlimited anade "if used for defense ... is good for defense only, and does not count
  toward Goals". El repo ya declara que "no cuenta para metas" no se implementa
  (registro de actuaciones). Revisar.
- `Upheaval!`: solo despues de que TODOS completen su primer turno.
- `Voodoo Economics`, `Seize the Time!`: textos Unlimited reescritos (limites de uso).
- `Orbit One`: inmune a Disaster salvo Nuclear Accident y Meteor (local: verificar).
- ~~`Eliza` y `Clipper Chip`: maximo 1 en juego por jugador.~~ HECHO (lote A).
- `The Oregon Crud`: P=24 y destruye si el margen > 10 (local: revisar datos).
- `Volcano`: P=18 y destruye si el margen > 2 (local: revisar datos).
- `Weather Satellite`: +10 / -4 (en vez de lo actual).
- `Combined Disasters`: texto aclarado.
- `China`: -20 a cualquier intento de destruirla (local: revisar).
- `Stonehenge`: inmune a grupos Magic **y** Plots/Resources Magic (motor: `immune` solo cubre ataques de grupos).
- `Druids`: "even if it is Secret".
- `Book of Kells`: +1 Poder regular y Global del Illuminati; grupo Magic ligado con token extra sin ataque a destruir.
- `Clone Arrangers`: la Personality original no cuenta como destruida para metas.
- `Nephews of God`: roll 2d6 antes de robar; 6 o menos -> roba carta extra del mazo elegido.
- `Video Games`: +1 Poder a los otros grupos Computer (local: revisar).
- `Lawyers`: +4 defensa vs Government/Corporate y "no pagas impuestos al IRS".
- `Hawaii`: token extra cada turno; `OPEC`: roll 2d6-2 al comienzo del turno; `Flying Saucer`: takeover extra de Resource; `Wall Street`; `Warehouse 23`; `A.M.A.`; `Air Magic` (arte); `Anti-Nuclear Activists`; `Assertiveness Training` y familia (ya anaden alternativa 1 accion Illuminati? revisar); `Center for Weird Studies`; `Early Warning`; `Hoax`; `Israel`; `Italy`; `March On Washington` ("Requires Discard"); `Mutual Betrayal` (arte); `S.M.O.F.`; `Spear of Longinus` (Factory Set wording); `Templars` (arte); `Texas` (arte); `Volunteer Aid` ("free move"); `World Cup Victory`.
- **NWO** (`A Thousand Points of Light`, `Fear and Loathing`, `Military-Industrial Complex`, `Political Correctness`, `Tax Reform`): textos reescritos con mas detalle; revisar cada NWO implementado.
- `Good Polls` (arte), `I Lied` (arte), `I.R.S.` (arte), `Immortality Serum` (arte), `L-4 Society` (arte).

> Nota: los escaneos PNG siguen siendo Limited; el inspector muestra el texto del
> dataset (`c.text`), que en estas cartas ya es Unlimited. Ambos registros estan en
> `c.referenceText`/`c.ocrText` (Limited) para trazabilidad.
