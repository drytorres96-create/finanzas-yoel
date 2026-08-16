# finanzas-yoel — dashboard

Next.js + Supabase + Vercel. Lee el estado que la skill `finanzas-flow` escribe en
Supabase y lo presenta en una sola columna. Incluye la cola de confirmación que
convierte cada corrección en una regla, la categorización por comercio y un agente
conversacional que consulta la base y lee documentos.

## Las rutas

| Ruta | Qué es |
|---|---|
| `/` | el titular, los tres números y lo que no puede esperar |
| `/confirmar` | cola de confirmación, **una transacción a la vez** |
| `/comercios` | compras sin categoría, **agrupadas por comercio** |
| `/tarjetas` | utilización y fechas de corte |
| `/dinero` | meta de colchón y gasto |
| `/huecos` | lo que el sistema no sabe |
| `/login`, `/auth/clave` | sesión |

**El agente no tiene ruta.** Es el botón *Preguntar* abajo a la derecha, que
`components/Marco.tsx` monta en todas las vistas. Se abre como panel flotante
encima de la página donde estés — no se navega a él. Sus rutas de API son
`/api/agente` (preguntar), `/api/agente/ejecutar` (aplicar un cambio ya
confirmado), `/api/documento` y `/api/documento/confirmar` (subir captura o PDF).

## Puesta en marcha

```bash
npm install
cp .env.example .env.local   # rellenar
npm run dev
```

| Variable | Para qué |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave publicable (`sb_publishable_…`) |
| `ANTHROPIC_API_KEY` | predicción del clasificador. Sin ella todo funciona igual, solo que la predicción sale de la regla y no del modelo |
| `ANTHROPIC_MODEL` | opcional, por defecto `claude-sonnet-5`. Para abaratar, `claude-haiku-4-5` |

Nada de esto se commitea: `.gitignore` excluye `.env*` salvo `.env.example`.

## Seguridad

- **Todo el sitio exige sesión.** `proxy.ts` redirige a `/login` cualquier ruta sin
  usuario, incluida la API.
- **RLS en las diez tablas**, con políticas `owner_id = auth.uid()`. La clave
  publicable sin sesión no devuelve ni una fila.
- La ruta `/api/predecir` **relee la transacción del servidor** en vez de confiar en
  lo que mande el cliente. `/comercios` hace lo mismo: el navegador manda el
  nombre del comercio, no la lista de transacciones, y el grupo se vuelve a armar
  en el servidor.
- **El agente no escribe.** Elige herramientas, nunca SQL, y todo lo que modifica
  la base sale como una propuesta con botón de confirmar. Las lecturas van bajo el
  RLS de la sesión, así que no puede leer más de lo que Yoel podría leer.
- Del reporte de crédito solo se extraen límites, saldos y fechas. El prompt
  prohíbe copiar SSN, fecha de nacimiento, direcciones y números de cuenta.
- El dashboard no muestra números de cuenta completos: solo los últimos cuatro.

## Las tablas

`accounts`, `transactions`, `classifications`, `rules`, `obligations`,
`snapshots`, `credit_reports`, más tres que no vienen del flujo de la skill:

- **`ajustes`** — configuración que edita Yoel o el agente tras confirmación
  (`meta_objetivo`, `analisis_guardados`). Lo que hay aquí manda sobre el snapshot.
- **`agent_log`** — la conversación con el agente: qué se dijo y qué consulta lo
  respaldó. No guarda los documentos que se suben.
- **`deploy_files`** — código fuente en texto plano, verificado por md5, para
  builds que no salen de git. Hoy está vacía: el despliegue va por repo.

## Modo fixture

Sirve una copia local del estado para desarrollar sin red hacia Supabase.

```bash
NEXT_PUBLIC_FIXTURE=1 npm run dev
```

Se activa solo con esa variable **y** fuera de Vercel (`!process.env.VERCEL`), así
que no puede quedar encendido en el despliegue. El `lib/fixture.json` del repo es
una **plantilla con los importes en cero** — existe para que el import estático
resuelva en el build. Para desarrollar con datos reales, sobrescríbelo y márcalo
para que git no lo siga:

```bash
git update-index --skip-worktree lib/fixture.json
```

Para regenerarlo desde la base:

```sql
select jsonb_build_object(
  'snapshot',    (select to_jsonb(s) from snapshots s order by run_at desc limit 1),
  'cuentas',     (select jsonb_agg(to_jsonb(a)) from accounts a where a.is_active),
  'obligaciones',(select jsonb_agg(to_jsonb(o)) from obligations o where o.status <> 'paid'),
  'colaTotal',   (select count(*) from classifications
                   where confirmed_by_user = false and confidence = 'low'
                     and subtype not in ('comercio','comercio_sin_categoria'))
);
```

## El clasificador

La cola pregunta por una transacción a la vez. La predicción sale de la API de
Anthropic, pero **el modelo no clasifica desde cero**: recibe las reglas vigentes
ordenadas por prioridad y el calendario real de cheques de Yanuvia, porque el
timing decide media clasificación (un Zelle de $800 es renta si cae junto al
segundo cheque del mes, y otra cosa si no).

El prompt de sistema fija las reglas que no puede violar: los reembolsos de bills
compartidos no son ingreso, los Zelle de "Yoel Torres" son transferencia propia,
y la lista de ingresos es cerrada. Si nada encaja, debe decirlo en vez de
inventar un concepto.

**Degrada, no se rompe.** Sin `ANTHROPIC_API_KEY`, con una clave inválida, con un
modelo retirado o sin red, la cola sigue funcionando con la predicción que ya
dedujo la regla. La etiqueta junto a "Predicción" dice de dónde vino: *modelo* o
*regla*.

**Se puede auditar.** Cada sugerencia se guarda en
`classifications.model_suggestion` antes de que Yoel responda. Después:

```sql
select * from acierto_clasificador('<owner_id>');
-- confirmadas | con_sugerencia | aciertos | pct
```

Si el porcentaje es bajo, el problema está en las reglas que se le pasan como
contexto, no en el modelo.

El lector de respuestas tolera markdown, prosa alrededor del JSON y campos
ausentes — los tres modos en que esto falla de verdad. Cubierto por pruebas que
corren sin clave ni red:

```bash
npm test
```

## Categorizar por comercio

La cola de `/confirmar` **excluye a propósito** los subtipos `comercio` y
`comercio_sin_categoria`. No es un olvido: son cientos de compras que se repiten,
y preguntarlas de una en una convierte la cola en un muro. Cuando ese cajón es lo
único que queda, `/confirmar` sale vacía y manda a `/comercios`.

`/comercios` hace la pregunta al nivel donde de verdad se decide: el comercio.
`lib/comercios.ts` convierte la descripción del banco en un nombre estable
quitando lo que cambia entre dos cargos de la misma tienda — el código de pedido
(`AMAZON MKTPL*BS6E27XF0`), el número de tienda (`PUBLIX #1384`), la pasarela
(`ABC*PLANET FITNESS` es Planet Fitness, no ABC), el verbo del ACH
(`CAPITAL ONE MOBILE PMT CA02CB…` es Capital One), el teléfono, la ciudad, el
estado y la fecha pegada al final.

Medido sobre los datos reales: **328 compras pendientes se agrupan en 84
comercios**. Los 48 que se repiten cubren 292 de ellas, y los diez primeros —
diez toques — cubren 187.

Lo que **no** hace: fundir `AMAZON MKTPL`, `AMAZON PRIME` y `AMZNPharma` en un
"Amazon". Son marketplace, suscripción y farmacia — tres categorías distintas.
Agrupar por marca ahorraría tres toques y metería la farmacia en compras.

Una respuesta cierra todas las compras del comercio de una vez, vía
`categorizar_comercio_lote` (`supabase/migrations/`). Esa función:

- solo toca lo que sigue en el cajón de comercio sin categoría — nunca reescribe
  algo confirmado ni algo que otra regla clasificó bien;
- **limita igual el barrido posterior**, que si no un patrón como `amazon` se
  llevaría por delante los 226 reembolsos de Amazon, que son otra cosa;
- mantiene el mismo umbral de 3: un comercio con 94 compras se vuelve regla fija
  al instante, uno con una sola compra queda provisional.

Los montos no se convierten en rango salvo que el concepto sea recurrente: un
comercio donde a veces gastas $6 y a veces $400 no tiene rango que aprender.

## Estructura

```
app/
  page.tsx                 dashboard (server component)
  confirmar/               cola de una en una
  comercios/               categorización agrupada por comercio
  tarjetas/ dinero/ huecos/
  login/ auth/clave/       sesión
  actions/clasificar.ts    confirmar y corregir; una corrección escribe una regla
  actions/comercios.ts     categorizar un comercio entero de una vez
  actions/ajustes.ts       edición manual de la meta
  api/predecir/            predicción del clasificador vía API de Anthropic
  api/agente/              el agente: preguntar y ejecutar lo confirmado
  api/documento/           subir captura o PDF y confirmar lo leído
components/
  Marco.tsx                cabecera común; monta el agente en todas las vistas
  Agente.tsx               el panel flotante (no tiene ruta propia)
  Clasificador.tsx         una transacción a la vez
  Comercios.tsx            una tarjeta por comercio
  TarjetaFlip.tsx MetaEditable.tsx Icon.tsx
lib/
  data.ts                  consultas y cálculo de "lo que necesita acción"
  comercios.ts             normalización y agrupación por comercio (pura)
  prediccion.ts            prompts y lectura de la respuesta (pura)
  agente/                  herramientas, acciones y sistema del agente
  format.ts                formato de moneda y fechas
  supabase/                clientes de servidor y de sesión
  *.test.mjs               40 pruebas, sin red ni clave
supabase/migrations/       la función que cierra un comercio completo
proxy.ts                   el candado de autenticación
```

## Decisiones que no son obvias

- **`current_balance` y `statement_balance` son columnas distintas.** Era muestra el
  balance de hoy; el buró ve el de la fecha de corte. Para el score cuenta el
  segundo. Mezclarlos hace que la estrategia de pagar antes del corte salga mal
  calculada.
- **El colchón real resta el apartado del 1099 completo**, no solo lo que falta.
  Ese dinero ya se debe aunque la factura llegue en abril.
- **Las transferencias entre cuentas propias y los pagos de tarjeta se excluyen del
  gasto.** Contarlos infló el gasto variable en ~$10,169 en la primera pasada.
- **Las acciones se ordenan por consecuencia, no por monto.** Un débito automático
  sin fondos pesa más que $300 en comida.
- **Las compras a comercios se preguntan por comercio, no por compra.** La unidad
  de decisión de Yoel no es la transacción: es la tienda. 328 preguntas se
  convierten en 84, y las diez primeras cubren 187 compras.
- **El agente vive en un panel flotante y no en una ruta.** Preguntar por el
  dinero pasa siempre estando mirando algo; mandarlo a otra página le quitaría el
  contexto que tenía delante.
- **La paleta pasó el validador de dataviz** en claro y oscuro (CVD ΔE 24.7 / 26.8,
  contraste ≥3:1). El rojo se reserva para lo que tiene una fecha o una
  consecuencia real.
