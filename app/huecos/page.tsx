import { getDatos } from '@/lib/data'
import { fecha } from '@/lib/format'
import { Marco } from '@/components/Marco'

export const dynamic = 'force-dynamic'

export default async function Huecos() {
  const { snapshot } = await getDatos()
  const huecos = snapshot?.data_gaps ?? []

  return (
    <Marco
      volver
      titulo="Lo que este sistema no sabe"
      sub="Cada número del dashboard sale de algún sitio. Esto es lo que no sale de ninguno."
    >
      <div className="panel">
        {huecos.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ink-2)', fontSize: 13 }}>Sin huecos registrados.</p>
        ) : (
          huecos.map((g, i) => (
            <div className="gap-item" key={i}>
              <strong>{g.hueco}.</strong> {g.impacto}.{' '}
              <span style={{ color: 'var(--ink-3)' }}>Fuente: {g.fuente}.</span>
            </div>
          ))
        )}
      </div>

      <p className="note">
        Actualizado {snapshot ? fecha(snapshot.run_at) : '—'}. Un hueco no es un cero: es un dato
        que falta, y por eso se declara en vez de rellenarse con una estimación.
      </p>
    </Marco>
  )
}
