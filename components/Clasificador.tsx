'use client'

import { useEffect, useState, useTransition } from 'react'
import type { Pendiente } from '@/lib/data'
import { confirmar, corregirConTexto, type ResultadoCorreccion } from '@/app/actions/clasificar'
import { usd, fecha } from '@/lib/format'
import { IconSpark, IconCheck } from '@/components/Icon'

export default function Clasificador({
  cola,
  total,
  sinApi = false,
}: {
  cola: Pendiente[]
  total: number
  /** En modo fixture no hay API: se muestra la predicción de la regla. */
  sinApi?: boolean
}) {
  const [i, setI] = useState(0)
  const [pred, setPred] = useState<{ etiqueta: string; porque: string; fuente: string } | null>(null)
  const [cargando, setCargando] = useState(true)
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [texto, setTexto] = useState('')
  const [res, setRes] = useState<ResultadoCorreccion | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const tx = cola[i]

  useEffect(() => {
    if (!tx) return
    let vivo = true
    setCargando(true)
    setPred(null)

    const ctrl = new AbortController()
    const corte = setTimeout(() => ctrl.abort(), 15000)

    const local = {
      etiqueta: tx.subtype ? `${tx.type} / ${tx.subtype}` : tx.type,
      porque: tx.rationale ?? 'Sin regla que la respalde.',
      fuente: 'reglas',
    }

    if (sinApi) {
      setPred(local)
      setCargando(false)
      clearTimeout(corte)
      return () => {
        vivo = false
      }
    }

    fetch('/api/predecir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction_id: tx.transaction_id }),
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then((d) => {
        if (vivo) setPred(d?.error ? local : d)
      })
      .catch(() => {
        if (vivo) setPred(local)
      })
      .finally(() => {
        clearTimeout(corte)
        if (vivo) setCargando(false)
      })

    return () => {
      vivo = false
      clearTimeout(corte)
      ctrl.abort()
    }
  }, [tx, sinApi])

  const siguiente = () => {
    setCorrigiendo(false)
    setTexto('')
    setErr(null)
    setRes(null)
    setI((n) => n + 1)
  }

  if (!tx) {
    return (
      <div className="panel">
        <p style={{ margin: 0, color: 'var(--ink-2)' }}>
          Revisaste todo lo que había en esta tanda.
        </p>
      </div>
    )
  }

  const signo = tx.direction === 'debit' ? '−' : '+'
  const quien = tx.counterparty ?? 'sin contraparte identificada'

  // ── Resultado tras guardar una corrección ────────────────────
  if (res?.ok) {
    const r = res.regla
    return (
      <div className="panel">
        <div className="aprendido-head">
          <IconCheck size={16} />
          <span>Aprendido</span>
        </div>

        <div className="aprendido-label">{res.entendido?.etiqueta}</div>
        {res.entendido?.porque && <p className="aprendido-why">{res.entendido.porque}</p>}

        {r && (
          <div className={`madurez${r.promovida ? ' promovida' : ''}`}>
            {r.promovida ? (
              <>
                <div className="madurez-titulo">Ya es una regla fija</div>
                <p className="madurez-texto">
                  Se confirmó {r.hits} veces, así que a partir de ahora se aplica sola.
                  {r.aplicadas > 0 ? (
                    <>
                      {' '}
                      Acaba de resolver <strong>{r.aplicadas}</strong> transacción
                      {r.aplicadas === 1 ? '' : 'es'} pendiente
                      {r.aplicadas === 1 ? '' : 's'} que encajaban.
                    </>
                  ) : (
                    ' No había nada pendiente que encajara todavía.'
                  )}
                  {r.rango.min !== null && (
                    <>
                      {' '}
                      Rango aprendido: {usd(r.rango.min)} – {usd(r.rango.max)}.
                    </>
                  )}
                </p>
              </>
            ) : r.yaActiva ? (
              <p className="madurez-texto">
                Ya era una regla fija. Van {r.hits} confirmaciones.
              </p>
            ) : (
              <>
                <div className="madurez-barra">
                  {Array.from({ length: r.hits + r.faltan }, (_, k) => (
                    <span key={k} className={k < r.hits ? 'on' : ''} />
                  ))}
                </div>
                <p className="madurez-texto">
                  {r.faltan === 1
                    ? 'Una confirmación más y se convierte en regla automática.'
                    : `Faltan ${r.faltan} confirmaciones para que se vuelva regla automática.`}{' '}
                  Hasta entonces no clasifica nada por su cuenta.
                </p>
              </>
            )}
          </div>
        )}

        <div className="q-actions" style={{ marginTop: 16 }}>
          <button className="btn-yes" onClick={siguiente}>
            Siguiente
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="q-progress">
        <span>
          {i + 1} / {Math.min(cola.length, total)}
        </span>
        <span className="track">
          <i style={{ width: `${((i + 1) / Math.max(1, Math.min(cola.length, total))) * 100}%` }} />
        </span>
        <span>{total - i} sin confirmar</span>
      </div>

      <div className="q-amount">
        {signo}
        {usd(tx.amount)}
      </div>
      <div className="q-who">{quien}</div>
      <div className="q-meta">
        {fecha(tx.posted_at)} · {tx.raw_description}
      </div>

      <div className="q-pred">
        <div className="q-pred-label">
          <IconSpark />
          Predicción
          {pred && <span className="src">{pred.fuente === 'anthropic' ? 'modelo' : 'regla'}</span>}
        </div>
        {cargando ? (
          <div className="q-pred-text" style={{ color: 'var(--ink-3)' }}>
            Pensando…
          </div>
        ) : pred ? (
          <>
            <div className="q-pred-text">{pred.etiqueta}</div>
            <div className="q-pred-why">{pred.porque}</div>
          </>
        ) : (
          <div className="q-pred-text" style={{ color: 'var(--ink-3)' }}>
            Sin predicción disponible.
          </div>
        )}
      </div>

      {!corrigiendo ? (
        <div className="q-actions">
          <button
            className="btn-yes"
            disabled={pending || cargando}
            onClick={() =>
              start(async () => {
                const r = await confirmar(tx.transaction_id)
                if (r.ok) siguiente()
                else setErr(r.error ?? 'No se pudo guardar.')
              })
            }
          >
            Sí, confirmo
          </button>
          <button className="btn-no" onClick={() => setCorrigiendo(true)} disabled={pending}>
            No, fue otra cosa
          </button>
          <button className="btn-skip" onClick={siguiente} disabled={pending}>
            Después
          </button>
        </div>
      ) : (
        <div className="correction">
          <label htmlFor="quefue">Cuéntamelo con tus palabras</label>
          <textarea
            id="quefue"
            value={texto}
            rows={2}
            placeholder="le pagué a Dairon la comida de la quincena"
            onChange={(e) => setTexto(e.target.value)}
            autoFocus
          />
          <p className="note" style={{ marginTop: 8 }}>
            Escríbelo como se lo dirías a alguien. Yo lo convierto en etiqueta, y si el mismo
            concepto se repite tres veces se vuelve una regla que se aplica sola.
          </p>

          <div className="q-actions" style={{ marginTop: 14 }}>
            <button
              className="btn-yes"
              disabled={pending || texto.trim().length < 3}
              onClick={() =>
                start(async () => {
                  const r = await corregirConTexto(tx.transaction_id, texto)
                  if (r.ok) setRes(r)
                  else setErr(r.error ?? 'No se pudo guardar.')
                })
              }
            >
              {pending ? 'Procesando…' : 'Guardar'}
            </button>
            <button className="btn-no" onClick={() => setCorrigiendo(false)} disabled={pending}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {err && <p className="error">{err}</p>}
    </div>
  )
}
