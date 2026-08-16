import Link from 'next/link'
import { getDatos, calcularAcciones, fixtureActivo } from '@/lib/data'
import { usd, usdShort, diasHasta } from '@/lib/format'
import { ICONOS } from '@/components/Icon'
import { Marco, Flecha } from '@/components/Marco'
import { supabaseConfigurado } from '@/lib/supabase/config'

export const dynamic = 'force-dynamic'

/** El inicio cabe en una pantalla: el titular, los tres números, lo que no
 *  puede esperar, y las puertas al resto. Todo lo demás vive en su vista. */
export default async function Inicio() {
  if (!supabaseConfigurado && !fixtureActivo) {
    return (
      <Marco titulo="Falta conectar la base">
        <div className="panel">
          <p style={{ marginTop: 0, color: 'var(--ink-2)', fontSize: 13 }}>
            El despliegue funciona pero no tiene a dónde leer. Añade estas dos variables en Vercel
            → Settings → Environment Variables y vuelve a desplegar:
          </p>
          <div className="gap-item">
            <strong>NEXT_PUBLIC_SUPABASE_URL</strong>
          </div>
          <div className="gap-item">
            <strong>NEXT_PUBLIC_SUPABASE_ANON_KEY</strong>
          </div>
        </div>
      </Marco>
    )
  }

  const { snapshot, cuentas, obligaciones, colaTotal, comerciosTotal, error } = await getDatos()

  if (error) {
    return (
      <Marco>
        <p className="error">No se pudo leer la base: {error}</p>
      </Marco>
    )
  }

  const acciones = calcularAcciones(cuentas, obligaciones, snapshot, colaTotal, comerciosTotal)
  const colchon = snapshot?.colchon_real ?? null
  const meta = snapshot?.meta_objetivo ?? 3000
  const gap1099 = snapshot?.apartado_1099_gap ?? null

  const irs = obligaciones.find((o) => o.kind === 'irs_installment')
  const diasIrs = irs?.next_due_date ? diasHasta(irs.next_due_date) : null

  let headline: React.ReactNode = <>Nada reclama tu atención esta semana.</>
  if (acciones[0]) {
    if (gap1099 && gap1099 > 0 && diasIrs !== null && diasIrs <= 7) {
      headline = (
        <>
          Te faltan <span className="hot">{usd(gap1099)}</span> del 1099, y el IRS vence en{' '}
          {diasIrs} día{diasIrs === 1 ? '' : 's'}.
        </>
      )
    } else {
      headline = <>{acciones[0].titulo}.</>
    }
  }

  const tarjetas = cuentas.filter((c) => c.kind === 'credit_card' && (c.credit_limit ?? 0) > 0)
  const balTarjetas = tarjetas.reduce((s, c) => s + (c.current_balance ?? 0), 0)
  const limTarjetas = tarjetas.reduce((s, c) => s + (c.credit_limit ?? 0), 0)
  const utilGlobal = limTarjetas > 0 ? (balTarjetas / limTarjetas) * 100 : 0
  const enRojo = tarjetas.filter(
    (c) => ((c.statement_balance ?? c.current_balance ?? 0) / (c.credit_limit as number)) * 100 > 30
  ).length

  const progreso = colchon !== null ? Math.max(0, Math.min(100, (colchon / meta) * 100)) : 0
  const huecos = snapshot?.data_gaps.length ?? 0

  // Solo las tres que más pesan. El resto está en su vista.
  const urgentes = acciones.slice(0, 3)

  return (
    <Marco>
      <h1 className="headline">{headline}</h1>

      <section className="metrics">
        <div className="metric lead">
          <div>
            <div className="metric-label">Colchón real</div>
            <div className={`metric-value${colchon !== null && colchon < 0 ? ' neg' : ''}`}>
              {usdShort(colchon)}
            </div>
          </div>
          <div className="metric-sub">
            {usd(snapshot?.liquido)} líquido menos {usd(snapshot?.apartado_1099_target)} que ya le
            debes al IRS
          </div>
        </div>

        <div className="metric">
          <div className="metric-label">Apartado 1099</div>
          <div className="metric-value">{usdShort(snapshot?.apartado_1099_actual)}</div>
          <div className="metric-sub">
            faltan <strong>{usd(gap1099)}</strong>
          </div>
        </div>

        <div className="metric">
          <div className="metric-label">Deuda total</div>
          <div className="metric-value">{usdShort(snapshot?.deuda_total)}</div>
          <div className="metric-sub">
            <strong>{usd(balTarjetas)}</strong> en tarjetas
          </div>
        </div>
      </section>

      {urgentes.length > 0 && (
        <>
          <div className="eyebrow">
            <span className="idx">01</span>
            <span>No puede esperar</span>
            <span className="rule" />
          </div>
          <div className="actions">
            {urgentes.map((a, i) => {
              const Ico = ICONOS[a.icono]
              return (
                <div className={`action ${a.nivel}`} key={i}>
                  <span className="action-icon">
                    <Ico />
                  </span>
                  <div className="action-body">
                    <div className="action-head">
                      <span className="action-title">{a.titulo}</span>
                      {a.monto && <span className="action-amount">{a.monto}</span>}
                    </div>
                    <div className="action-do">{a.hacer}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Puertas al resto. Cada una navega dentro de la app. */}
      <nav className="nav-grid">
        <Link href="/confirmar" className={`nav-card${colaTotal > 0 ? ' destacada' : ''}`}>
          <div className="nav-card-top">
            <span className="nav-card-k">Por confirmar</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{colaTotal}</div>
          <div className="nav-card-d">
            {colaTotal > 0 ? 'Cada una enseña una regla nueva' : 'Nada pendiente'}
          </div>
        </Link>

        <Link
          href="/comercios"
          className={`nav-card${comerciosTotal > 0 ? ' destacada' : ''}`}
        >
          <div className="nav-card-top">
            <span className="nav-card-k">Sin categoría</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{comerciosTotal}</div>
          <div className="nav-card-d">
            {comerciosTotal > 0 ? 'compras, agrupadas por comercio' : 'todo categorizado'}
          </div>
        </Link>

        <Link href="/tarjetas" className="nav-card">
          <div className="nav-card-top">
            <span className="nav-card-k">Tarjetas</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{utilGlobal.toFixed(0)}%</div>
          <div className="nav-card-d">
            {enRojo > 0 ? `${enRojo} por encima del 30%` : 'todas por debajo del 30%'}
          </div>
        </Link>

        <Link href="/dinero" className="nav-card">
          <div className="nav-card-top">
            <span className="nav-card-k">Meta y gasto</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{progreso.toFixed(0)}%</div>
          <div className="nav-card-d">de los {usdShort(meta)} de colchón</div>
        </Link>

        <Link href="/huecos" className="nav-card">
          <div className="nav-card-top">
            <span className="nav-card-k">Huecos</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{huecos}</div>
          <div className="nav-card-d">lo que este sistema no sabe</div>
        </Link>
      </nav>
    </Marco>
  )
}
