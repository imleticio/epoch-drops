# Epoch Drops: propuesta de producto (borrador v2)

> Cardano DevX Hackathon 2026 · equipo: Leonel y Joel
> Documento de trabajo para definir el producto. Cuando las decisiones abiertas (sección 9) estén cerradas, se convierte en la spec final `spec/epoch-drop.md`, en inglés, y reemplaza a `spec/giftcard.md`.

---

## 1. La idea en una frase

**Epoch Drops** es una plataforma de **campañas de recompensas con vesting**. Un protocolo (un DEX, un lending, un proyecto NFT, un DRep, un stake pool) reparte tokens a muchos usuarios:

1. Deposita los tokens y sube un CSV con dos columnas, `address,amount`.
2. La plataforma publica on-chain la raíz del árbol merkle de esa lista.
3. Cada usuario reclama su parte mostrando una prueba merkle.
4. **Lo reclamado no va a la wallet del usuario**: va a un **vesting lineal de contracts-library** a su nombre, y se libera con el tiempo.
5. La plataforma cobra una **comisión del 2%**, y es el propio contrato el que obliga a pagarla al crear la campaña.

**Por qué importa:** los airdrops que se liberan todos de una vez terminan con la gente vendiendo apenas recibe ("airdrop and dump"). Con vesting, la comunidad recibe incentivos que se liberan de a poco, y el protocolo no tiene que operar ni confiar en nadie para hacerlo.

**Usuarios:**
- **Creador de campaña:** el protocolo que reparte.
- **Reclamante:** el usuario de la comunidad.
- **Plataforma:** nosotros, que cobramos la comisión.

---

## 2. Qué hay que entregar (según las bases)

Las bases oficiales están en https://alwaystrue.io/terms-hackathon. Se juzga **un solo commit**: el SHA que se indique en el formulario final.

| # | Entregable | Estado |
|---|---|---|
| 1 | Repo público con el primer commit de `cardano-init`, sin modificar | ✅ |
| 2 | Usar la **ContractsLibrary** | ⏳ La usamos para el vesting de cada claim |
| 3 | **Tests propios** de nuestros validators, con `just build` y `just test` en verde | ⏳ |
| 4 | **Deploy en preprod**, con las direcciones y los policy IDs en el README | ⏳ |
| 5 | **Frontend** que levante con un solo comando (`just frontend`) contra preprod, con `.env.example` y la key del provider | ⏳ El `.env.example` ya está |
| 6 | **README** con el equipo y una descripción general | ⏳ |
| 7 | **Pitch** de rentabilidad | ⏳ |
| 8 | **Formulario final** con el SHA del commit | ⏳ |

**Criterios de evaluación** (no se publican pesos): ejecución técnica, innovación y aplicabilidad, **completitud**, **seguridad**, y uso correcto de cardano-init y la ContractsLibrary.

**Fechas (UTC):**

| Fecha | Qué |
|---|---|
| 10/12, 23:59 | Kickoff form, uno por equipo. Además, cada integrante se registra por su cuenta en Luma |
| 13/12, 18:00 | Entrega final |
| 14/12 | Preselección |
| 15/12 | Presentación de unos 20 minutos, solo para los preseleccionados |

---

## 3. Cardano en cinco ideas (para ingenieros de software)

No existe un "backend que corre en la blockchain". La cadena guarda **salidas no gastadas** (UTxOs) y verifica reglas cuando alguien propone moverlas.

1. **Las UTxO son sobres, no saldos.** Cada UTxO es un sobre con una dirección, un valor (ADA y tokens) y, opcionalmente, datos adjuntos (el *datum*).
2. **Un validator es una cerradura pura.** Es una función `(datum, redeemer, tx) → Bool`. No corre sola, no tiene cron y no llama APIs: solo aprueba o rechaza una transacción.
3. **El datum es el estado y el redeemer es la acción.** El datum funciona como una fila guardada junto a los fondos. El redeemer es el verbo que se pide (`Claim`, `Close`).
4. **La transacción es atómica.** Consume sobres y crea sobres nuevos: se hace todo o nada. "Actualizar estado" quiere decir gastar el sobre viejo y crear uno nuevo con otro datum.
5. **La lógica activa vive afuera.** El off-chain (MeshJS) arma la transacción, la wallet la firma y los nodos ejecutan los validators.

### Traducción a arquitectura hexagonal

| Concepto Cardano | Lo que ya conocemos | Dónde vive |
|---|---|---|
| Validator (Aiken) | Dominio: reglas e invariantes | `on-chain/validators/` |
| Blueprint CIP-57 | El puerto o contrato de interfaz, como un OpenAPI generado | `blueprint/plutus.json` |
| Builders de transacciones | Casos de uso | `off-chain/src/` |
| Árbol merkle y pruebas | Servicio de dominio off-chain | `off-chain/src/merkle.ts` (a crear) |
| Provider (Demeter, Yaci) | Adaptador de infraestructura | se elige en `.env` |
| Wallet CIP-30 | Autenticación: el usuario firma | frontend |
| Devnet Yaci | Base de datos efímera para tests | `devnet/` |

---

## 4. Arquitectura

```mermaid
flowchart LR
    C[Creador] -->|CSV address,amount| FE[Frontend]
    R[Reclamante] -->|claim| FE
    FE -->|árbol y pruebas| MK[merkle.ts]
    FE -->|arma tx| OFF[off-chain / MeshJS]
    OFF -->|lee scripts| BP[(blueprint/plutus.json)]
    ON[on-chain / Aiken<br/>validator campaign<br/>mint + spend] -->|just build| BP
    LIB[contracts-library<br/>linear vesting] -.->|npm: lockParts, claimParts| OFF
    FE -->|firma CIP-30| W[Wallet]
    OFF -->|submit| P[Demeter / Yaci] --> CH[Cardano preprod]
    CH -->|Claim crea UTxO en| V[Vesting de la librería]
```

Las carpetas no se importan entre sí: se comunican solo a través de `blueprint/plutus.json` y de `.env`.

---

## 5. Diseño on-chain

### 5.1 Un solo validator con dos handlers (resuelve la dependencia circular)

La policy que mintea el NFT necesita saber la dirección del validator de la campaña. A su vez, el validator necesita saber cuál es la policy del NFT. Si cada uno recibe al otro como parámetro, **no se pueden compilar**.

**Solución:** un único validator de Aiken, `campaign`, con dos handlers: `mint` y `spend`. Como es un solo script, **el policy ID del NFT es igual al script hash de la dirección**, y cada handler conoce al otro sin parámetros cruzados.

```
validator campaign(platform: Address, fee_bps: Int, vesting_hash: ScriptHash) {
  mint(redeemer: MintAction, policy_id, tx)   // Create | Burn
  spend(datum: CampaignDatum, redeemer: SpendAction, own_ref, tx)  // Claim | Close
}
```

Parámetros:
- `platform`: la dirección que cobra la comisión.
- `fee_bps`: la comisión en puntos básicos. Vale 200, o sea 2%.
- `vesting_hash`: el script hash del linear vesting de contracts-library, al que van los claims.

### 5.2 Datum

```
CampaignDatum {
  owner:          VerificationKeyHash  // el creador; firma Close
  reward_token:   (PolicyId, AssetName)  // no puede ser ADA
  merkle_root:    ByteArray            // 32 bytes
  total_leaves:   Int                  // cantidad de beneficiarios (N)
  claimed:        ByteArray            // bitmap: el bit i = 1 si el índice i ya reclamó
  vesting_start:  POSIXTime
  vesting_end:    POSIXTime
  claim_deadline: POSIXTime
}
```

**Por qué un bitmap y no `List<Int>`:** una lista crece con cada claim y hay que recorrerla entera para saber si un índice ya reclamó. Con unos cientos de usuarios se pasa del tamaño máximo de la transacción o del presupuesto de ejecución, y **la campaña queda trabada con los tokens adentro**. El bitmap ocupa `ceil(N / 8)` bytes y se consulta en tiempo constante: 4.096 usuarios entran en 512 bytes.

**Límite del MVP:** `total_leaves ≤ 4096` (a confirmar con tests de presupuesto).

### 5.3 Handler `mint`

**`Create`**
- Se mintea **exactamente 1** token de esta policy, y no se mintea ni quema ningún otro bajo esta policy en la transacción. Esto hace que haya una sola campaña por transacción, lo que evita la doble satisfacción del pago de comisión.
- El nombre del token es `blake2b_256(seed.tx_id ++ int_to_bytes(seed.output_index))`, donde `seed` es un input gastado en la transacción. El nombre del seed va en el redeemer: `Create { seed: OutputReference }`.
- Hay exactamente **un output** a la dirección `campaign`, y ese output:
  - contiene el NFT y `total` del `reward_token`, con `total > 0`;
  - tiene un datum inline válido:
    - `claimed` es todo ceros, con largo `ceil(total_leaves / 8)`;
    - `merkle_root` mide 32 bytes;
    - `0 < total_leaves ≤ 4096`;
    - `vesting_start < vesting_end`;
    - `claim_deadline` es posterior al límite superior del validity range de la transacción;
    - `reward_token` no es ADA.
- Hay un output a `platform` con al menos `ceil(total × fee_bps / 10000)` del `reward_token`. La comisión se paga **aparte** del total depositado.

**`Burn`**
- Se quema exactamente −1 de esta policy, y no se mintea nada más.

> **Qué es "total":** on-chain no se puede verificar que la suma del CSV coincida con lo depositado. Por eso `total` es lo que efectivamente queda bloqueado en el output de la campaña. El off-chain verifica que la suma del CSV sea igual a `total` antes de armar la transacción.

### 5.4 Handler `spend`

**`Claim { index, beneficiary, amount, proof }`**
- **Exactamente un input** de la transacción viene de la dirección `campaign`. Esto evita la doble satisfacción entre claims.
- `index < total_leaves`, y el bit `index` de `claimed` está en 0.
- La prueba merkle de `leaf(index, beneficiary, amount)` llega a `merkle_root` (ver 5.5).
- El límite superior del validity range es ≤ `claim_deadline`.
- Hay **un output de continuación** a la misma dirección, y ese output:
  - tiene el mismo NFT;
  - tiene exactamente `amount` menos del `reward_token`;
  - mantiene el mismo ADA o más;
  - tiene el datum idéntico, salvo el bit `index` de `claimed`, que pasa a 1.
- Hay **un output a la dirección del vesting** (`vesting_hash`), y ese output:
  - tiene exactamente `amount` del `reward_token`;
  - tiene un `VestingDatum` con `beneficiary`, `vesting = [(reward_token, amount)]`, `start_time = vesting_start` y `end_time = vesting_end`;
  - tiene un `locker` y un `recovery_time` según la decisión de la sección 9.
- **No hace falta la firma del beneficiario**, a definir en la sección 9. Cualquiera puede enviar el claim, pero los tokens solo pueden terminar en el vesting del beneficiario de la hoja.
- El **min ADA** del output de vesting lo paga quien envía la transacción.

**`Close`**
- La transacción la firma `owner`.
- El límite inferior del validity range es mayor que `claim_deadline`.
- Se quema el NFT, con `Burn`.
- Los tokens que quedan sin reclamar los recupera el owner: van a la salida que el owner elija.

### 5.5 Formato del árbol merkle (tiene que ser idéntico en Aiken y TypeScript)

- **Hoja:** `blake2b_256(0x00 ++ int_be(index, 4) ++ beneficiary ++ int_be(amount, 16))`. `beneficiary` es el key hash de pago, de 28 bytes.
- **Nodo:** `blake2b_256(0x01 ++ left ++ right)`.
- Los prefijos `0x00` y `0x01` separan el hash de hoja del de nodo, lo que evita el ataque de segunda preimagen.
- **Orden posicional:** el bit *k* de `index` dice si en el nivel *k* el nodo actual va a la izquierda o a la derecha. La prueba es solo la lista de hermanos, sin flags de dirección.
- Si un nivel tiene una cantidad impar de nodos, el último se duplica.
- Se usan enteros big-endian de largo fijo en lugar de CBOR, porque son triviales de replicar byte por byte en TypeScript con `@noble/hashes/blake2b` (`dkLen: 32`).
- La elección entre `blake2b_256` y `sha2_256` está pendiente de investigar (tarea 2c).

### 5.6 Beneficiario

El CSV trae direcciones bech32. La herramienta off-chain extrae la **credencial de pago** y **rechaza las direcciones de script**. Hay que verificar que el tipo de `beneficiary` en el `VestingDatum` de la librería sea compatible.

---

## 6. Transacciones

| Transacción | Quién firma | Qué hace |
|---|---|---|
| **Create** | Creador | Gasta el seed, mintea el NFT, bloquea `total` en la campaña y paga la comisión a la plataforma |
| **Claim** | Cualquiera (normalmente el reclamante) | Prueba merkle, marca el bit, saca `amount` de la campaña y lo pone en el vesting del beneficiario |
| **Vesting claim** | Beneficiario | Builder `claimParts` de la librería: retira lo ya liberado |
| **Close** | Owner | Después del deadline, quema el NFT y recupera lo que no se reclamó |

**Distribución de las pruebas:** el árbol completo y las pruebas se publican como un JSON junto con la campaña. Para la demo, el frontend lo sirve y cada usuario busca su prueba por su dirección.

---

## 7. Amenazas y tests

Cada fila es al menos un test de Aiken que **tiene que fallar**.

| # | Ataque | Defensa |
|---|---|---|
| T1 | Crear sin pagar la comisión, o pagando de menos | `Create` exige el output a `platform` con al menos `ceil(total × fee_bps / 10000)` |
| T2 | Crear dos campañas pagando una sola comisión (doble satisfacción) | Exactamente 1 token minteado bajo la policy por transacción |
| T3 | Datum inicial inválido (bitmap sucio, fechas al revés, deadline pasado, el token es ADA) | Validación del datum en `Create` |
| T4 | Prueba merkle falsa | Verificación de la prueba contra `merkle_root` |
| T5 | Doble claim del mismo índice | Bit de `claimed` en 1 |
| T6 | Claim por más de lo asignado | `amount` es parte de la hoja, y la campaña baja exactamente `amount` |
| T7 | Tokens que no van al vesting, o vesting a nombre de otro | Output a `vesting_hash` con un `VestingDatum` exacto |
| T8 | Dos claims usando un solo output de vesting (doble satisfacción) | Exactamente un input de campaña por transacción |
| T9 | Claim después del deadline | Validity range ≤ `claim_deadline` |
| T10 | Close antes del deadline o sin la firma del owner | Firma y validity range |
| T11 | Robar el NFT, cambiar `merkle_root` u otro campo del datum | Continuación con el mismo NFT y el datum idéntico salvo un bit |
| T12 | Campaña trabada porque el datum crece sin límite | Bitmap de tamaño fijo y `total_leaves ≤ 4096` |

Además: un **test de presupuesto** de Claim con la prueba más profunda (N = 4096, 12 niveles), y un test de punta a punta en la devnet (Create, Claim, Vesting claim y Close).

---

## 8. Limitaciones y trabajo futuro

- **Un UTxO por campaña**, así que entra un claim por bloque (unos 20 segundos). A futuro: sharding de la campaña en varios UTxOs o un batcher.
- **Tope de 4096 beneficiarios** por campaña.
- **Escalones por época** en lugar del vesting lineal.
- **Pausa** de la campaña vía Settings de contracts-library.
- Comisión configurable por campaña o en ADA.

---

## 9. Decisiones abiertas (para definir entre Joel y Leonel)

1. **Quién es el `locker` del vesting creado en cada claim, y qué `recovery_time` usar.** Pendiente de la investigación 2b: qué puede hacer exactamente el locker con `Cancel`.
   - *Locker = beneficiario:* sin riesgo para el usuario. Después de `recovery_time` puede retirar todo, así que conviene un `recovery_time` posterior a `vesting_end`.
   - *Locker = owner de la campaña:* el protocolo puede recuperar lo no liberado. Funciona como *clawback*, pero obliga a confiar en el protocolo.
   - *Recomendación inicial:* locker = beneficiario, con `recovery_time = vesting_end + margen`.
2. **¿El claim requiere la firma del beneficiario?** *Recomendación:* no. Es más simple y permite que un tercero reclame por otros. Los fondos igual solo pueden ir al vesting del beneficiario.
3. **Hash del merkle:** `blake2b_256` o `sha2_256` (tarea 2c).
4. **Stack del frontend.** *Recomendación:* Vite, React y el conector de wallets de MeshJS.
5. **Reparto del trabajo.** *Sugerencia:* uno hace el validator y los tests en Aiken; el otro, `merkle.ts`, los builders y el frontend en TypeScript. El punto de contacto es el blueprint, más los vectores de prueba del merkle compartidos entre los dos.

---

## 10. Plan hasta la entrega

| Cuándo | On-chain | Off-chain y frontend | Entregables |
|---|---|---|---|
| **10/12** | Spec final y versiones alineadas | `merkle.ts` con vectores de prueba | Kickoff form antes de las 23:59 UTC |
| **11/12** | `campaign` (mint y spend) con tests T1–T12 | Builders de Create, Claim y Close | `just test` en verde |
| **12/12** | Deploy a preprod | Frontend: CSV → campaña, claim, ver vesting | Direcciones y policy IDs en el README |
| **13/12** | Margen para bugs | Pulido de la demo | README, pitch y formulario antes de las 18:00 UTC |

**Recorte si falta tiempo** (en este orden): Close, test de presupuesto y la UI del vesting claim (porque se puede usar la de la librería).

---

## 11. A verificar antes de programar

- **a) Versiones:** el template fija `contracts-library-aiken` v0.1.0 y `@contracts-library/meshjs` en 0.2.0. Hay que subir las dos a 0.2.0, verificar que `just build` y `just test` pasen, y ver si cambian el script hash o el formato del `VestingDatum`.
- **b) Cancel del vesting:** qué puede hacer exactamente el `locker` después de `recovery_time`.
- **c) Hash del merkle y replicación exacta en TypeScript.**
- Que el tipo de `beneficiary` en el `VestingDatum` sea compatible con un key hash.
- Que Aiken tenga funciones de bits sobre `ByteArray` para el bitmap.
- **Bug en `cancelParts`:** acepta `validFrom == recoveryTime`, pero la cadena exige que sea estrictamente mayor.
- **La librería no está auditada** (v0.x): hay que fijar las versiones y mencionarlo en el README.

---

## 12. Cómo arrancar

```bash
git clone https://github.com/imleticio/epoch-drops
cd epoch-drops
cp .env.example .env    # completar DEMETER_API_KEY (demeter.run, preprod)
just build              # compila Aiken y genera blueprint/plutus.json
just test               # tests de Aiken, MeshJS y devnet
```

Requisitos: `just`, Aiken v1.1.x, Node.js y Yaci DevKit. `cardano-init doctor` verifica qué falta.
