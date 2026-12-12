# Análisis competitivo — Epoch Drops

> Nota interna del equipo (para Joel), 2026-12-12. Compara Epoch Drops con
> otras entradas de la hackatón. No es material para el jurado.

## Veredicto

Tenemos chances reales. Técnicamente estamos en el grupo de arriba. Donde
perdemos hoy es en lo que un jurado ve en los primeros 2 minutos: no hay URL
pública (README: `Hosted frontend URL | TBD`), no hay video, y no hay una tabla
que le diga al juez dónde está la evidencia de cada criterio. Los proyectos
fuertes tienen las tres cosas.

## Criterios

Citados en el README de PQ Treasury (no vimos las bases oficiales): Technical
execution, Innovation, Completion, Security, Tools. Tanda menciona además una
"business phase" con pitch.

## Competidores

| Proyecto | Qué hace | App pública | Fuerte en | Se pisa con nosotros |
|---|---|---|---|---|
| [PQ Treasury](https://github.com/pabl0ramirez/pq-treasury) (Matrix CR) | Tesorería con firmas post-cuánticas (Winternitz) | ✅ <https://pq-treasury.vercel.app> | Tabla "5 criterios → evidencia", 93 tests Aiken, 5 ataques rechazados en devnet, bug propio documentado | No |
| [Hyperfluid](https://x.com/itsNikku876/status/2131452894046298594) | Streaming de tokens por segundo, payroll en lote (hasta 5 streams por tx) | ? | Tracción: 1.836 vistas, 48 likes en X | Sí: vesting y recompensas para contributors |
| [Taper](https://x.com/fexx_off/status/2131486057892073678) | Venta de token con precio decreciente, cada compra con vesting | ? | Narrativa anti-bots | Sí: vesting validado on-chain |
| [Kickback](https://x.com/megalo_Pj/status/2131402821824028729) | Sueldos en streaming con adelantos | ❌ (devnet) | Idea | Parcial |
| [TreasuryGuard](https://github.com/yaseenyaazz/treasury-guard) | Tesorería DAO con políticas + payroll con vesting | ✅ | Usa DAO, Settings, Smart Wallet y vesting de contracts-library | Parcial |
| [Mandate](https://github.com/khoragee/mandate) | Débito directo en stablecoin | ✅ <https://usemandateada.vercel.app> | Video de 2:50, Smart Wallet + Settings | No |
| [Estela](https://github.com/marili-mn/estela) | Prueba de fondos para visas (pase CIP-68) | ✅ <https://estela.amplify.app> | Problema humano, producto pulido, STRIDE/OWASP, pitch PDF | No |
| [SplitLedger](https://github.com/helijunior4545-glitch/SplitLedger) | Facturas con split de pagos | ✅ <https://splitledger.lojasnova.com.br> | Verificador público, video corto | No |
| [Safe Subscription](https://github.com/Walter185/safe-subscription) | Suscripciones con tope | ✅ <https://safe-subscription.vercel.app> | Producto/UX, v2.0 | No |
| [RIFT](https://github.com/annatchijova/rift) | Estado on-chain de activos del mundo real | ✅ verify | `docs/JUDGE.md` y `RED_TEAM_ROUNDS.md` | No |
| [Glasswing](https://glasswing.brimble.app/) | Límites de gasto para agentes IA (x402) | ✅ | Landing nivel startup con pricing | No |
| [Meridian](https://x.com/MeridianOnADA/status/2131386399139983470) | Revenue-based financing | ? | Pitch de negocio | No |
| [coLab](https://colab-pot.vercel.app/), Tanda, [Anticipo](https://github.com/walteru/anticipo) | Revenue share, ROSCA, factoring | ✅/? | Tanda hizo security review | No |

Notas: el link de agensi.io no es un proyecto de la hackatón;
rhestra.aiazimara.com estaba caído (HTTP 522). Tracker de builders:
<https://newman5.github.io/builder-watch/>

## Dónde ya ganamos

- **Protocolo original:** Merkle + bitmap de tamaño fijo (4096 usuarios en
  512 bytes); un validator mint+spend; fee 0,5% exigido on-chain; vesting de
  contracts-library.
- **Seguridad:** 16 amenazas con tests nombrados, 116 tests Aiken (medido con
  `aiken check` el 2026-12-12; antes estimábamos ~107), golden vectors
  Aiken↔TS.
- **Completitud:** ciclo entero en preprod con 6 txs (mint, create, claim, 2
  withdraw, close), e2e en devnet, CI.
- **Negocio:** fee concreto + whitepaper.

## Qué falta, por impacto

| # | Tarea | Estado |
|---|---|---|
| 1 | Deploy del frontend con URL pública (**crítico**). Resolver la API key con proxy propio o Koios sin key (como Mandate/Anticipo). | Pendiente |
| 2 | Video de 2–3 min del ciclo create → claim → vesting → withdraw → close. | Pendiente |
| 3 | Tabla criterios → evidencia arriba del README (estilo PQ Treasury). | Hecho en esta rama |
| 4 | Tabla "ataques que el contrato rechaza" (T1–T16 → test). Ideal: sumar rechazos reales en devnet (hoy el e2e solo prueba el doble claim). | Hecho (tabla); rechazos extra en devnet pendientes |
| 5 | Diferenciarse de Hyperfluid y Taper: "Hyperfluid paga a 5 por transacción; Epoch Drops distribuye a 4096 con un solo UTxO y vesting obligatorio: airdrop sin dump". | Pendiente |
| 6 | Usar más contracts-library (pause vía Settings). Toca el validator: riesgo con poco margen; dejar para el final. | Pendiente |
| 7 | Post en X con @alwaystrueio y link a app + video. | Pendiente |
| 8 | UX del claim: link `/claim?campaign=<url>` en vez de pasar el JSON (la vista Claim ya acepta URLs). | Pendiente |

Con 1–3 pasamos de "buen repo" a candidatos al podio; 4 y 5 nos separan de PQ
Treasury y Hyperfluid.
