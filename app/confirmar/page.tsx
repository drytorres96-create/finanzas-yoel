import { getDatos, fixtureActivo } from '@/lib/data'
import { Marco } from '@/components/Marco'
import Clasificador from '@/components/Clasificador'

export const dynamic = 'force-dynamic'

export default async function Confirmar() {
  const { cola, colaTotal } = await getDatos()

  return (
    <Marco
      volver
      titulo="Por confirmar"
      sub={
        colaTotal > 0
          ? `${colaTotal} movimientos que no supe clasificar solo. Cuando el mismo concepto se repite tres veces, se vuelve una regla que se aplica sola.`
          : 'No queda nada por confirmar.'
      }
    >
      {cola.length > 0 ? (
        <Clasificador cola={cola} total={colaTotal} sinApi={fixtureActivo} />
      ) : (
        <div className="panel">
          <p style={{ margin: 0, color: 'var(--ink-2)', fontSize: 13 }}>
            Todo clasificado. Cuando entren movimientos nuevos que no encajen en ninguna regla,
            aparecerán aquí.
          </p>
        </div>
      )}
    </Marco>
  )
}
