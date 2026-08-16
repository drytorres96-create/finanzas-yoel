import { getComerciosPendientes } from '@/lib/data'
import { Marco } from '@/components/Marco'
import Comercios from '@/components/Comercios'

export const dynamic = 'force-dynamic'

export default async function ComerciosPage() {
  const { grupos, transacciones, categorias, error } = await getComerciosPendientes()

  if (error) {
    return (
      <Marco volver titulo="Comercios">
        <p className="error">No se pudo leer la base: {error}</p>
      </Marco>
    )
  }

  return (
    <Marco
      volver
      titulo="Comercios sin categoría"
      sub={
        grupos.length > 0
          ? `${transacciones} compras que el clasificador reconoció como compras pero no supo dónde poner. Agrupadas quedan ${grupos.length} comercios: se responde una vez por comercio, no una vez por compra.`
          : 'No hay compras esperando categoría.'
      }
    >
      {grupos.length > 0 ? (
        <Comercios grupos={grupos} categorias={categorias} />
      ) : (
        <div className="panel">
          <p style={{ margin: 0, color: 'var(--ink-2)', fontSize: 13 }}>
            Todos los comercios están categorizados. Los cargos nuevos que no encajen en ninguna
            regla volverán a aparecer aquí, ya agrupados.
          </p>
        </div>
      )}
    </Marco>
  )
}
