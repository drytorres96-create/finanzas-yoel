# ESTADO — sistema financiero

Al 16 de agosto de 2026 (noche).

## Nuevo en esta versión

**Categorizar por comercio, no por compra.** `/confirmar` salía vacía teniendo 309
pendientes: todas eran `comercio_sin_categoria`, y la cola excluye ese subtipo a
propósito — preguntar 309 compras de una en una es un muro, no una cola.

La vista nueva `/comercios` hace la pregunta donde de verdad se decide.
`lib/comercios.ts` quita de la descripción del banco lo que cambia entre dos
cargos de la misma tienda (código de pedido, número de tienda, pasarela, verbo
del ACH, teléfono, ciudad, estado, fecha pegada al final) y deja un nombre
estable. Contando también los 19 de subtipo `comercio`, el cajón entero son
**328 compras que se agrupan en 84 comercios**: los 48 que se repiten cubren 292,
y los diez primeros cubren 187.

Una respuesta cierra toda la tienda vía `categorizar_comercio_lote`, con el mismo
umbral de 3 para volverse regla fija. Probado contra los datos reales en una
transacción revertida: los 94 cargos de `AMAZON MKTPL` se cierran en una sola
llamada y los 226 reembolsos de Amazon quedan intactos.

**El agente no tiene ruta, y eso confundía.** Es el botón *Preguntar* abajo a la
derecha que `Marco.tsx` monta en todas las vistas — incluida `/confirmar`. No se
navega a él: se abre encima de lo que estés mirando. Ahora está documentado en el
README, que era lo que faltaba.

**Agente en la esquina de la app.** Botón flotante en las cinco vistas. Responde
preguntas sobre tus datos con herramientas cerradas — el modelo nunca escribe
SQL ni inventa cifras: elige herramienta y parámetros, Postgres responde.
Herramientas: buscar_transacciones, resumen_gasto, estado_liquidez,
simular_compra (margen tras una compra: líquido − apartado 1099 − pagos
comprometidos hasta el próximo cheque, con opinión clara incluida),
detalle_tarjetas.

**El agente también edita, pero nunca solo.** Las herramientas proponer_* generan
una tarjeta con Confirmar/No: cambiar la meta de ahorro, registrar un ingreso o
gasto manual (entra como provisional y se funde si el banco lo trae después),
guardar/borrar análisis recurrentes que aparecen como atajos. Solo el toque de
Yoel ejecuta, vía /api/agente/ejecutar contra una lista cerrada de acciones
validadas. La meta también se edita a mano con el lápiz en /dinero.

**Documentos.** Clip en el panel: sube captura, statement o reporte de crédito.
El modelo extrae un borrador, tú confirmas línea por línea, y entra como
provisional. reconciliar_provisionales() lo funde con lo que Era traiga después
(mismo monto ±1¢, fecha ±3 días, comercio compatible) — sin dobles conteos.
Los archivos se leen y se descartan; de los reportes de crédito solo se extraen
límites, saldos, fechas y estado. Nunca SSN, DOB ni direcciones.

**Automatización.** Tarea programada "Finanzas — ronda completa del lunes"
(lunes 6:00 ET): Era + Gmail → ingesta → clasificar → reconciliar → snapshot →
aviso al teléfono. La vigilancia corta del jueves fue bloqueada por el
clasificador de seguridad del entorno; se puede crear a mano si se quiere.

Pruebas: 40/40 sin red (`npm test`). Build de producción limpio.

---

## Hecho

### Fase 1 — Supabase
Proyecto **`finanzas-yoel`** (`qrofrgnrtnsqmymtdvmp`, us-east-1). Las siete tablas
con RLS y cuatro políticas cada una (`owner_id = auth.uid()`). **Advisor de
seguridad: 0 errores.**

- **18 cuentas**: las 14 de Era, más Apple Card, las dos de Affirm, la
  SYNCB/PayPal …0819 y el Ally cerrado (inactivo).
- **18 tradelines** de los tres burós — solo límites, balances, fechas de apertura
  y estado. Sin SSN, fecha de nacimiento, direcciones ni números completos.
- **7 obligaciones** abiertas · **18 reglas** activas.
- Índice único en `transactions(source, external_id)`, probado reinyectando filas
  existentes: 5 recibidas, 0 insertadas.

### Fase 2 — Ingesta y clasificación
**878 transacciones** (17-feb → 14-ago 2026). 0 duplicados, 0 huérfanas, 0 sin
`raw_description`. Clasificadas: 386 alta · 88 media · 404 baja, **ninguna en alta
sin una regla que la respalde**.

Fechas de corte extraídas de Gmail para 6 de 9 tarjetas. La de Chase …1848 es
textual y resolvió la discrepancia: statement del 27-jul, **$520.91**, vence el
23-ago. Era mostraba $364.58 porque es el saldo de hoy.

Tres errores de clasificación encontrados y corregidos: transferencias internas
contadas como gasto (**$10,169**), el auto loan tratado como comercio, y un Zelle
con memo de un tercero atribuido a Dairon.

### Fase 3 y 4 — Dashboard y clasificador
Next.js 16 + Supabase, autenticación en todo el sitio. Dirección visual
**"tinta y latón"**: superficies neutras cálidas, acentos ciruela / magenta /
latón, cifras en serif contra interfaz sans, jerarquía asimétrica y
microinteracciones a 240–340 ms. Paleta validada con el script de dataviz en
ambos modos.

**Navegación en cinco vistas** en vez de una página larga: inicio (titular, tres
cifras, las tres acciones de más peso y una rejilla 2×2 de entradas), `/tarjetas`,
`/confirmar`, `/dinero` y `/huecos`. Cada subvista lleva botón "inicio" y se abre
con `<Link>` — misma pestaña, sin recarga. El inicio cabe en una pantalla.

Las tarjetas se voltean al pulsarlas (`aria-pressed` + `rotateY`, 620 ms). Cara
frontal: emisor, utilización, barra con la marca del 30% y días para el corte.
Reverso: saldo al corte, saldo de hoy, disponible, fecha de corte y el aviso de
que el buró ve el saldo del corte, no el de hoy.

El clasificador predice con `claude-sonnet-5` sobre el contexto de las reglas
vigentes y el calendario real de cheques. Cada corrección escribe una regla nueva
con prioridad máxima. Degrada a la predicción de la regla ante cualquier fallo.
13 pruebas del parseo, sin red (`npm test`).

---

## Estado de los bloqueos anteriores

### 0. Resuelto — el repo existe y el código con agente está en él

`drytorres96-create/finanzas-yoel` quedó creado y el commit `b4495e4` **sí trae
el agente completo** (`components/Agente.tsx`, `app/api/agente/`, `lib/agente/`).
Lo que estaba desfasado no era el código sino el README, que no mencionaba ni el
agente ni las tablas `ajustes`, `agent_log` y `deploy_files`. Corregido.

El mecanismo de deploy por archivos vía `deploy_files` queda como vía muerta: la
tabla existe pero está vacía y el despliegue va por repo → Vercel.

### 1. La clave de Anthropic no está en el entorno
El código está integrado y probado en todo lo que no requiere red. Lo que falta
es la clave: sácala de `console.anthropic.com` y ponla en Vercel como
`ANTHROPIC_API_KEY`. Sin ella el dashboard funciona igual, solo que la predicción
la firma "regla" en vez de "modelo".

### 2. Este contenedor no alcanza Supabase
Red restringida por allowlist: el conector MCP funciona, pero la app local no
puede autenticarse. Por eso existe el modo fixture, y por eso el dashboard se
revisó con una copia local del estado. En Vercel no aplica.

---

## Los cinco minutos que faltan

**1. Variables en Vercel** → proyecto `finanzas-yoel` → Settings → Environment
Variables → Production:

```
NEXT_PUBLIC_SUPABASE_URL       https://qrofrgnrtnsqmymtdvmp.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY  (la publicable, en Supabase → Settings → API Keys)
ANTHROPIC_API_KEY              (opcional — de console.anthropic.com)
```

Luego Deployments → el último → **Redeploy**. Con eso el dashboard queda vivo.

**2. Tu contraseña** → Supabase → Authentication → Users → `drytorres96@gmail.com`
→ Reset password. La temporal se rotó a un valor que nadie conserva.

**3. Dos toggles de seguridad** → Supabase → Authentication: activar *leaked
password protection* y desactivar *signups*.

---

## Te toca a ti (lo demás)

| Qué | Dónde | Por qué |
|---|---|---|
| **Fijar tu contraseña** | Supabase → Authentication → Users → Reset password | La temporal se rotó a un valor aleatorio que nadie conserva |
| **Activar leaked password protection** | Supabase → Authentication → Policies | Único WARN del advisor; no se puede tocar por MCP |
| **Desactivar signups** | Supabase → Authentication | Hoy cualquiera puede registrarse (no vería tus datos, RLS filtra, pero sobra) |
| **Marcar el reparto de Dairon** | los 7 depósitos, en el punto de control 2 | Ese dato no existe en ninguna fuente. Sin él no hay cuenta que cobrar en diciembre |
| **Confirmar la naturaleza del acuerdo IRS** | irs.gov | Cero correspondencia en Gmail. Si es formal, deber en abril 2027 puede tumbarlo |
| **Resolver el W-9 de Pareto.ai** | tu cuenta de Pareto/Tipalti | El TIN quedó inválido en enero y no hay confirmación de arreglo. Backup withholding del 24% |

---

## Lo que sigue, en orden

1. **Redesplegar.** El código nuevo (comercios) está en el repo; falta que Vercel
   lo tome.
2. **Vaciar `/comercios`.** Son 84 tarjetas, no 328 preguntas, y las diez primeras
   cubren 187 compras. Esto es lo que desbloquea la fase 5.
3. **Vaciar la cola rara de `/confirmar`.** Lo que queda ahí son los movimientos
   que no encajan en ningún patrón: pocos y con información.
4. **Programar las dos tareas recurrentes** — lunes briefing, jueves watch.
5. **Fase 5: análisis de gasto.** No antes. Con las compras sin categorizar,
   buscar los ~$2,400/mes de gasto variable sería analizar ruido.

---

## Números al cierre

| | |
|---|---:|
| Líquido | $727.34 |
| Apartado 1099 — tiene / debería | $360.22 / $1,024.48 |
| **Colchón real** | **−$297.14** |
| Deuda total | $20,027.95 |
| Utilización de tarjetas | 16.1% sobre $5,800 |
| En la cola de confirmación (rara) | 0 |
| Compras sin categoría | 328, en 84 comercios |

**Con fecha encima:** el auto loan de $354.11 se debita el día 16 y Capital One
…7753 tiene $3.92. El pago del IRS vence el día 20 y no ha salido.
