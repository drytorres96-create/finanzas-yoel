import Link from 'next/link'
import { getDatos, fixtureActivo } from '@/lib/data'
import { Marco, Flecha } from '@/components/Marco'
import Clasificador from '@/components/Clasificador'

export const dynamic = 'force-dynamic'

export default async function Confirmar() {
  const { cola, colaTotal, comerciosTotal } = await getDatos()

  return (
    <Marco
      volver
      titulo="Por confirmar"
      sub={
        colaTotal > 0
          ? `${colaTotal} movimientos que no supe clasificar solo. Cuando el mismo concepto se repite tres veces, se vuelve una regla que se aplica sola.`
          : 'No queda nada por confirmar de una en una.'
      }
    >
      {cola.length > 0 ? (
        <Clasificador cola={cola} total={colaTotal} sinApi={fixtureActivo} />
      ) : (
        <div className="panel">
          <p style={{ margin: 0, color: 'var(--ink-2)', fontSize: 13 }}>
            Esta cola solo trae movimientos raros — los que no encajan en ningún patrón. Las
            compras a comercios no entran aquí: son cientos y se repiten, así que se resuelven
            agrupadas por tienda.
          </p>
        </div>
      )}

      {comerciosTotal > 0 && (
        <Link href="/comercios" className="nav-card destacada" style={{ marginTop: 14 }}>
          <div className="nav-card-top">
            <span className="nav-card-k">Compras sin categoría</span>
            <Flecha />
          </div>
          <div className="nav-card-v">{comerciosTotal}</div>
          <div className="nav-card-d">agrupadas por comercio, un toque cierra toda la tienda</div>
        </Link>
      )}
    </Marco>
  )
}
