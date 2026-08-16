import { getDatos, calcularBien } from '@/lib/data'
import { usd, usdShort } from '@/lib/format'
import { Marco } from '@/components/Marco'
import { IconCheck } from '@/components/Icon'
import MetaEditable from '@/components/MetaEditable'

export const dynamic = 'force-dynamic'

export default async function Dinero() {
  const { snapshot, cuentas, obligaciones } = await getDatos()

  const colchon = snapshot?.colchon_real ?? null
  const meta = snapshot?.meta_objetivo ?? 3000
  const progreso = colchon !== null ? Math.max(0, Math.min(100, (colchon / meta) * 100)) : 0

  const fijo = snapshot?.gasto_fijo_conocido ?? 0
  const variable = snapshot?.gasto_variable ?? 0
  const total = fijo + variable
  const pctFijo = total > 0 ? (fijo / total) * 100 : 0
  const bien = calcularBien(cuentas, obligaciones)

  return (
    <Marco volver titulo="Meta y gasto" sub="Últimos 30 días">
      <div className="panel">
        <div className="goal-head">
          <span className={`goal-now${colchon !== null && colchon < 0 ? ' neg' : ''}`}>
            {usd(colchon)}
          </span>
          <MetaEditable meta={meta} etiqueta={`de ${usdShort(meta)}`} />
        </div>
        <div className="bar">
          {progreso > 0 ? (
            <div className="bar-fill" style={{ width: `${progreso}%` }} />
          ) : (
            <span className="bar-empty">aún por debajo de cero</span>
          )}
        </div>
        <p className="note">
          {colchon !== null && colchon < 0
            ? 'Primero se tapa el hueco del 1099. Construir el colchón antes es ilusorio: en abril la factura se lo come y vuelve a cero.'
            : 'Colchón real = líquido menos el apartado del 1099 completo. Nunca el saldo bruto.'}
        </p>
      </div>

      <div className="panel">
        <div className="income">
          <div className="income-cell">
            <div className="income-k">W2 · Yanuvia</div>
            <div className="income-v">{usd(snapshot?.ingresos_w2)}</div>
          </div>
          <div className="income-cell">
            <div className="income-k">1099 · Handshake</div>
            <div className="income-v">{usd(snapshot?.ingresos_1099)}</div>
          </div>
        </div>

        {total > 0 && (
          <>
            <div
              className="stack"
              role="img"
              aria-label={`Gasto fijo ${usd(fijo)}, gasto variable ${usd(variable)}`}
            >
              <div className="seg fijo" style={{ width: `${pctFijo}%` }} />
              <div className="seg variable" style={{ width: `${100 - pctFijo}%` }} />
            </div>
            <div className="legend">
              <span className="legend-item">
                <span className="swatch fijo" aria-hidden />
                Fijo <span className="legend-val">{usd(fijo)}</span>
              </span>
              <span className="legend-item">
                <span className="swatch variable" aria-hidden />
                Variable <span className="legend-val">{usd(variable)}</span>
              </span>
            </div>
            <p className="note">
              El variable es donde vive el dinero de la meta. Las transferencias entre cuentas
              propias y los pagos de tarjeta quedan fuera: contarlos infla el total.
            </p>
          </>
        )}
      </div>

      {bien.length > 0 && (
        <>
          <div className="eyebrow">
            <span className="idx">·</span>
            <span>Lo que está bien</span>
            <span className="rule" />
          </div>
          <div className="panel">
            {bien.map((b, i) => (
              <div className="ok-line" key={i}>
                <IconCheck />
                <span>{b}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Marco>
  )
}
