# finanzas-yoel — dashboard

Next.js + Supabase + Vercel. Lee el estado que la skill `finanzas-flow` escribe en
Supabase y lo presenta en una sola columna. Incluye la cola de confirmación que
convierte cada corrección en una regla.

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
- **RLS en las siete tablas**, con políticas `owner_id = auth.uid()`. La clave
  publicable sin sesión no devuelve ni una fila.
- La ruta `/api/predecir` **relee la transacción del servidor** en vez de confiar en
  lo que mande el cliente.
- El dashboard no muestra números de cuenta completos: solo los últimos cuatro.

## Modo fixture

Sirve una copia local del estado para desarrollar sin red hacia Supabase.

```bash
NEXT_PUBLIC_FIXTURE=1 npm run dev
```

Se activa solo con esa variable **y** fuera de Vercel (`!process.env.VERCEL`), así
que no puede quedar encendido en el despliegue. El archivo `lib/fixture.json`
**no está en el repo** porque lleva balances reales; `lib/fixture.example.json` es
la misma forma con los importes en cero. Para regenerar el real:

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

## Estructura

```
app/
  page.tsx              dashboard (server component)
  login/                login + server actions de sesión
  actions/clasificar.ts confirmar y corregir; una corrección escribe una regla
  api/predecir/         predicción del clasificador vía API de Anthropic
lib/prediccion.ts       prompt y lectura de la respuesta (lógica pura, testeable)
lib/prediccion.test.mjs 13 pruebas del parseo, sin red
components/Clasificador.tsx
lib/
  data.ts               consultas y cálculo de "lo que necesita acción"
  format.ts             formato de moneda y fechas
  supabase/             clientes de servidor y de sesión
proxy.ts                el candado de autenticación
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
- **La paleta pasó el validador de dataviz** en claro y oscuro (CVD ΔE 24.7 / 26.8,
  contraste ≥3:1). El rojo se reserva para lo que tiene una fecha o una
  consecuencia real.
