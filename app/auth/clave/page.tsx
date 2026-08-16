'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'

type Estado = 'comprobando' | 'listo' | 'sin-token' | 'guardando' | 'hecho'

export default function CambiarClave() {
  const router = useRouter()
  const [estado, setEstado] = useState<Estado>('comprobando')
  const [clave, setClave] = useState('')
  const [repetir, setRepetir] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [motivo, setMotivo] = useState<string | null>(null)

  useEffect(() => {
    const supabase = createClient()

    const arrancar = async () => {
      // El token puede llegar de tres formas distintas y no se puede confiar en
      // que el cliente lo detecte solo: con el doble salto raíz → login → aquí,
      // detectSessionInUrl se pierde el fragmento a menudo. Se lee a mano.
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
      const query = new URLSearchParams(window.location.search)

      // 1. Supabase rechazó el enlace y lo dice en la propia URL.
      const errDesc = hash.get('error_description') ?? query.get('error_description')
      if (errDesc) {
        setMotivo(decodeURIComponent(errDesc).replace(/\+/g, ' '))
        setEstado('sin-token')
        return
      }

      // 2. Flujo implícito: el enlace del panel de Supabase trae los tokens.
      const access = hash.get('access_token')
      const refresh = hash.get('refresh_token')
      if (access && refresh) {
        const { error } = await supabase.auth.setSession({
          access_token: access,
          refresh_token: refresh,
        })
        if (error) {
          setMotivo(error.message)
          setEstado('sin-token')
          return
        }
        // Se limpia la URL para que el token no quede en el historial.
        window.history.replaceState({}, '', '/auth/clave')
        setEstado('listo')
        return
      }

      // 3. Flujo PKCE: llega un código que hay que canjear.
      const code = query.get('code')
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (error) {
          setMotivo(error.message)
          setEstado('sin-token')
          return
        }
        window.history.replaceState({}, '', '/auth/clave')
        setEstado('listo')
        return
      }

      // 4. Sin nada en la URL: quizá ya hay sesión (entró y quiere cambiarla).
      const { data } = await supabase.auth.getSession()
      if (data.session) {
        setEstado('listo')
        return
      }

      setMotivo('La dirección no traía ni token ni código.')
      setEstado('sin-token')
    }

    arrancar()
  }, [])

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)

    if (clave.length < 10) {
      setErr('Usa al menos 10 caracteres.')
      return
    }
    if (clave !== repetir) {
      setErr('Las dos contraseñas no coinciden.')
      return
    }

    setEstado('guardando')
    const supabase = createClient()
    const { error } = await supabase.auth.updateUser({ password: clave })

    if (error) {
      setErr(error.message)
      setEstado('listo')
      return
    }

    setEstado('hecho')
    setTimeout(() => {
      router.push('/')
      router.refresh()
    }, 1200)
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <h1 className="login-title">Nueva contraseña</h1>

        {estado === 'comprobando' && <p className="login-sub">Comprobando el enlace…</p>}

        {estado === 'sin-token' && (
          <>
            <p className="login-sub">Este enlace no sirve para fijar la contraseña.</p>

            {motivo && (
              <div className="gap-item" style={{ marginBottom: 14 }}>
                <strong>Motivo:</strong> {motivo}
              </div>
            )}

            <p className="note" style={{ marginTop: 0 }}>
              Lo más probable: el enlace caducó (duran una hora), ya se usó, o la{' '}
              <strong>Site URL</strong> del proyecto todavía no apunta a este dominio. Comprueba en
              Supabase → Authentication → URL Configuration que la Site URL sea{' '}
              <strong>https://finanzas-yoel.vercel.app/auth/clave</strong> y pide otro correo desde
              Users → Send password recovery.
            </p>

            <a href="/login" style={{ fontSize: 14 }}>
              Volver al inicio de sesión
            </a>
          </>
        )}

        {estado === 'hecho' && <p className="login-sub">Contraseña guardada. Entrando…</p>}

        {(estado === 'listo' || estado === 'guardando') && (
          <form onSubmit={guardar}>
            <p className="login-sub">Elige una que no uses en ningún otro sitio.</p>

            <div className="field">
              <label htmlFor="clave">Contraseña</label>
              <input
                id="clave"
                type="password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                autoComplete="new-password"
                autoFocus
                required
              />
            </div>

            <div className="field">
              <label htmlFor="repetir">Repítela</label>
              <input
                id="repetir"
                type="password"
                value={repetir}
                onChange={(e) => setRepetir(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>

            <button className="btn-primary" type="submit" disabled={estado === 'guardando'}>
              {estado === 'guardando' ? 'Guardando…' : 'Guardar contraseña'}
            </button>

            {err && <p className="error">{err}</p>}
          </form>
        )}
      </div>
    </div>
  )
}
