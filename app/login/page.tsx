'use client'

import { useActionState, useEffect } from 'react'
import { login } from './actions'

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(login, null)

  // Supabase manda el enlace de recuperación a la Site URL, o sea a la raíz, y
  // el proxy la reenvía aquí. El fragmento (#access_token=…) sobrevive a esa
  // redirección porque el navegador lo conserva, pero nunca llega al servidor.
  // Se recoge aquí y se pasa a la pantalla que sí sabe qué hacer con él.
  useEffect(() => {
    const hash = window.location.hash
    if (hash.includes('access_token') || hash.includes('type=recovery')) {
      window.location.replace('/auth/clave' + hash)
    }
  }, [])

  return (
    <div className="login-wrap">
      <form className="login-card" action={formAction}>
        <h1 className="login-title">Finanzas</h1>
        <p className="login-sub">Entra para ver tu estado.</p>

        <div className="field">
          <label htmlFor="email">Correo</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>

        <div className="field">
          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
        </div>

        <button className="btn-primary" type="submit" disabled={pending}>
          {pending ? 'Entrando…' : 'Entrar'}
        </button>

        {state?.error && <p className="error">{state.error}</p>}
      </form>
    </div>
  )
}
