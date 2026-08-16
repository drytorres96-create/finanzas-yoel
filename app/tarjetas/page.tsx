import { getDatos } from '@/lib/data'
import { usd } from '@/lib/format'
import { Marco } from '@/components/Marco'
import TarjetaFlip from '@/components/TarjetaFlip'

export const dynamic = 'force-dynamic'

export default async function Tarjetas() {
  const { cuentas } = await getDatos()

  const tarjetas = cuentas
    .filter((c) => c.kind === 'credit_card' && (c.credit_limit ?? 0) > 0)
    .map((c) => {
      const bal = c.statement_balance ?? c.current_balance ?? 0
      return { ...c, bal, util: (bal / (c.credit_limit as number)) * 100 }
    })
    .sort((a, b) => b.util - a.util)

  const enUso = tarjetas.filter((t) => t.util > 0)
  const enCero = tarjetas.filter((t) => t.util === 0)
  const bal = tarjetas.reduce((s, c) => s + (c.current_balance ?? 0), 0)
  const lim = tarjetas.reduce((s, c) => s + (c.credit_limit ?? 0), 0)
  const emisor = (n: string) => (n.includes('Goldman') ? 'Apple Card' : n.split(' / ')[0])

  return (
    <Marco
      volver
      titulo="Tarjetas"
      sub={`${usd(bal)} sobre ${usd(lim)} de límite · ${((bal / lim) * 100).toFixed(1)}% global. Toca una tarjeta para ver su detalle.`}
    >
      <div className="cards">
        {enUso.map((t) => (
          <TarjetaFlip key={t.id} t={t} />
        ))}
      </div>

      {enCero.length > 0 && (
        <p className="zeroes">
          <strong>{enCero.length} en cero</strong>
          <span>{enCero.map((t) => `${emisor(t.institution)} …${t.mask}`).join(' · ')}</span>
        </p>
      )}

      <p className="note">
        La marca en la barra es el 30%. Para el score cuenta el balance en la fecha de corte, no el
        de hoy — por eso se muestra el del statement cuando existe.
      </p>
    </Marco>
  )
}
