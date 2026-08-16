import Link from 'next/link'
import { logout } from '@/app/login/actions'
import Agente from '@/components/Agente'

/** Cabecera común. En el inicio muestra la marca; en las demás vistas,
 *  un botón de volver que navega dentro de la app, sin recargar ni abrir nada. */
export function Marco({
  volver,
  titulo,
  sub,
  children,
}: {
  volver?: boolean
  titulo?: string
  sub?: string
  children: React.ReactNode
}) {
  return (
    <main className="shell">
      <div className="topbar">
        {volver ? (
          <Link href="/" className="volver">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            Inicio
          </Link>
        ) : (
          <span className="brandmark">
            <span className="dot" />
            Finanzas
          </span>
        )}
        <form action={logout}>
          <button className="link-btn" type="submit">
            Salir
          </button>
        </form>
      </div>

      {titulo && <h1 className="vista-titulo">{titulo}</h1>}
      {sub && <p className="vista-sub">{sub}</p>}

      {children}

      <Agente />
    </main>
  )
}

export function Flecha() {
  return (
    <svg className="flecha" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h13M12 5l7 7-7 7" />
    </svg>
  )
}
