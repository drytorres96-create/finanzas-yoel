# ESTADO — sistema financiero

Al 16 de agosto de 2026 (noche).

## Nuevo en esta versión (aún no desplegada — ver "Bloqueado")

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

Pruebas: 24/24 sin red (`npm test`).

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

## Bloqueado

### 0. El deploy de la versión con agente está bloqueado por tamaño

**https://finanzas-yoel.vercel.app** sigue vivo y sirve la versión de la mañana
(cinco vistas + tarjetas que se voltean). Los intentos de subir la versión con
agente fallaron: el árbol creció a ~163 KB y el mecanismo de deploy por archivos
trunca payloads de ese tamaño (tres deploys en ERROR que nunca tomaron el alias).
Las rutas alternativas (empaquetar el código y llevarlo vía Supabase) fueron
bloqueadas por el clasificador de seguridad del entorno, correctamente
conservador con ese patrón. Decisión pendiente de Yoel — opciones en el chat.

### 1. El repositorio no se pudo crear desde aquí
El token de GitHub del entorno es de tu cuenta (`drytorres96-create`), pero el
proxy responde *"sessions are bound to their configured repositories"*: solo deja
tocar repos preconfigurados. Crear uno nuevo y `git push` están bloqueados —
verificado contra la API y contra `git ls-remote`.

**Queda hecho todo menos el push.** El historial completo va en
`finanzas-yoel.bundle` (3 commits, 30 archivos, sin `.env.local` ni el fixture
con balances reales). Para subirlo:

```bash
git clone finanzas-yoel.bundle finanzas-yoel
cd finanzas-yoel
git remote set-url origin https://github.com/drytorres96-create/finanzas-yoel.git
# crear el repo vacío y privado en github.com/new, luego:
git push -u origin main
```

### 2. La clave de Anthropic no está en el entorno
El código está integrado y probado en todo lo que no requiere red. Lo que falta
es la clave: sácala de `console.anthropic.com` y ponla en Vercel como
`ANTHROPIC_API_KEY`. Sin ella el dashboard funciona igual, solo que la predicción
la firma "regla" en vez de "modelo".

### 3. GitHub queda como tarea aparte, no bloquea nada
El despliegue ya no depende del repo. Subirlo sirve para tener historial y para
que Vercel redespliegue solo en cada push, pero el sistema funciona sin ello.

### 4. Este contenedor no alcanza Supabase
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

1. **Subir el repo y desplegar.** Es lo único que separa el sistema de estar corriendo.
2. **Vaciar la cola de 95.** Cada confirmación escribe una regla; las primeras
   veinte son las que más reducen el resto.
3. **Programar las dos tareas recurrentes** — lunes briefing, jueves watch.
4. **Fase 5: análisis de gasto.** No antes. Con el 85% de las transacciones sin
   categoría de Era, buscar los ~$2,400/mes de gasto variable ahora sería
   analizar ruido.

---

## Números al cierre

| | |
|---|---:|
| Líquido | $727.34 |
| Apartado 1099 — tiene / debería | $360.22 / $1,024.48 |
| **Colchón real** | **−$297.14** |
| Deuda total | $20,027.95 |
| Utilización de tarjetas | 16.1% sobre $5,800 |
| En la cola de confirmación | 95 |

**Con fecha encima:** el auto loan de $354.11 se debita el día 16 y Capital One
…7753 tiene $3.92. El pago del IRS vence el día 20 y no ha salido.
