'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type Turno = { rol: 'usuario' | 'agente'; texto: string; herramientas?: string[] }

type Propuesta = { accion: string; params: Record<string, unknown>; resumen: string }
type Analisis = { nombre: string; pregunta: string }

type LineaDoc = {
  posted_at?: string
  amount?: number
  direction?: string
  merchant?: string
  raw_description?: string
  account_mask?: string | null
}

type Borrador = {
  clase?: string
  resumen?: string
  transacciones?: LineaDoc[]
  statement?: Record<string, unknown>
  reporte_credito?: { bureau?: string; report_date?: string; lineas?: Record<string, unknown>[] }
  dudas?: string[]
}

const usd = (v: number) =>
  v.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

const NOMBRES: Record<string, string> = {
  buscar_transacciones: 'buscó transacciones',
  resumen_gasto: 'sumó el gasto',
  estado_liquidez: 'miró la liquidez',
  simular_compra: 'simuló la compra',
  detalle_tarjetas: 'revisó las tarjetas',
}

export default function Agente() {
  const router = useRouter()
  const [abierto, setAbierto] = useState(false)
  const [turnos, setTurnos] = useState<Turno[]>([])
  const [texto, setTexto] = useState('')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [borrador, setBorrador] = useState<Borrador | null>(null)
  const [docRef, setDocRef] = useState<string | null>(null)
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set())
  const [propuestas, setPropuestas] = useState<Propuesta[]>([])
  const [analisis, setAnalisis] = useState<Analisis[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  // Los análisis guardados son los atajos del panel.
  useEffect(() => {
    if (!abierto) return
    fetch('/api/agente')
      .then((r) => (r.ok ? r.json() : { analisis: [] }))
      .then((j) => setAnalisis(Array.isArray(j.analisis) ? j.analisis : []))
      .catch(() => {})
  }, [abierto])

  async function preguntar(e?: React.FormEvent) {
    e?.preventDefault()
    const pregunta = texto.trim()
    if (!pregunta || cargando) return

    setTexto('')
    setError(null)
    const previos = turnos
    setTurnos([...previos, { rol: 'usuario', texto: pregunta }])
    setCargando(true)

    try {
      const r = await fetch('/api/agente', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pregunta,
          historial: previos.map((t) => ({ rol: t.rol, texto: t.texto })),
        }),
      })
      const j = await r.json()
      setTurnos((t) => [
        ...t,
        { rol: 'agente', texto: j.respuesta ?? j.error ?? 'sin respuesta', herramientas: j.herramientas },
      ])
      if (Array.isArray(j.propuestas) && j.propuestas.length > 0) {
        setPropuestas((p) => [...p, ...j.propuestas])
      }
    } catch {
      setTurnos((t) => [...t, { rol: 'agente', texto: 'No se pudo conectar con el servidor.' }])
    } finally {
      setCargando(false)
    }
  }

  async function subir(f: File) {
    setError(null)
    setCargando(true)
    setBorrador(null)
    try {
      const fd = new FormData()
      fd.append('archivo', f)
      const r = await fetch('/api/documento', { method: 'POST', body: fd })
      const j = await r.json()
      if (!r.ok) {
        setError(j.error ?? 'no se pudo leer el documento')
        return
      }
      setDocRef(j.doc_ref)
      setBorrador(j.borrador as Borrador)
      setExcluidas(new Set())
    } catch {
      setError('No se pudo subir el archivo.')
    } finally {
      setCargando(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function guardarBorrador() {
    if (!borrador || !docRef) return
    setCargando(true)
    setError(null)
    try {
      const trans = (borrador.transacciones ?? []).filter((_, i) => !excluidas.has(i))
      const r = await fetch('/api/documento/confirmar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          doc_ref: docRef,
          clase: borrador.clase,
          transacciones: trans,
          statement: borrador.statement,
          reporte_credito: borrador.reporte_credito,
        }),
      })
      const j = await r.json()
      if (!r.ok) {
        setError(j.error ?? 'no se pudo guardar')
        return
      }
      const t = j.hecho?.transacciones
      const rec = j.hecho?.reconciliacion
      const partes: string[] = []
      if (t) partes.push(`${t.insertadas} movimiento${t.insertadas === 1 ? '' : 's'} guardado${t.insertadas === 1 ? '' : 's'}${t.repetidas ? `, ${t.repetidas} ya estaban` : ''}`)
      if (rec?.ascendidas) partes.push(`${rec.ascendidas} se fundió con lo que ya traía Era`)
      if (j.hecho?.statement?.aplicado) partes.push('fecha de corte actualizada')
      if (j.hecho?.reporte_credito) partes.push(`${j.hecho.reporte_credito.insertadas} líneas del buró`)

      setTurnos((x) => [
        ...x,
        { rol: 'agente', texto: partes.join('. ') + '.' },
      ])
      setBorrador(null)
      setDocRef(null)
      router.refresh()
    } catch {
      setError('No se pudo guardar.')
    } finally {
      setCargando(false)
    }
  }

  async function confirmarPropuesta(p: Propuesta, i: number) {
    setCargando(true)
    setError(null)
    try {
      const r = await fetch('/api/agente/ejecutar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accion: p.accion, params: p.params }),
      })
      const j = await r.json()
      if (!r.ok) {
        setError(j.error ?? 'no se pudo ejecutar')
        return
      }
      setPropuestas((xs) => xs.filter((_, k) => k !== i))
      setTurnos((t) => [...t, { rol: 'agente', texto: j.hecho }])
      if (p.accion.includes('analisis')) {
        const rr = await fetch('/api/agente').then((x) => x.json()).catch(() => null)
        if (rr?.analisis) setAnalisis(rr.analisis)
      }
      router.refresh()
    } catch {
      setError('No se pudo ejecutar.')
    } finally {
      setCargando(false)
    }
  }

  const trans = borrador?.transacciones ?? []
  const aGuardar = trans.length - excluidas.size

  return (
    <>
      <button
        className={`agente-fab${abierto ? ' activo' : ''}`}
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-label={abierto ? 'Cerrar el agente' : 'Abrir el agente'}
      >
        {abierto ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        ) : (
          <>
            <span className="fab-punto" />
            Preguntar
          </>
        )}
      </button>

      {abierto && (
        <div className="agente-panel" role="dialog" aria-label="Agente financiero">
          <div className="agente-head">
            <span className="agente-titulo">Agente</span>
            <span className="agente-nota">pregunta o sube un documento</span>
          </div>

          <div className="agente-cuerpo">
            {turnos.length === 0 && !borrador && (
              <div className="agente-sugerencias">
                {analisis.map((a) => (
                  <button key={a.nombre} className="sug guardado" onClick={() => setTexto(a.pregunta)}>
                    <span className="sug-pin" aria-hidden>◆</span> {a.nombre}
                  </button>
                ))}
                {[
                  '¿gasté algo en Publix la semana pasada?',
                  'si gasto $250 en Amazon, ¿cómo quedo antes del cheque?',
                  'cambia mi meta de ahorro a $4,000',
                ].map((s) => (
                  <button key={s} className="sug" onClick={() => setTexto(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}

            {turnos.map((t, i) => (
              <div key={i} className={`burbuja ${t.rol}`}>
                {t.texto}
                {t.herramientas && t.herramientas.length > 0 && (
                  <span className="fuente">
                    {[...new Set(t.herramientas)].map((h) => NOMBRES[h] ?? h).join(' · ')}
                  </span>
                )}
              </div>
            ))}

            {propuestas.map((p, i) => (
              <div className="propuesta" key={`${p.accion}-${i}`}>
                <div className="propuesta-texto">{p.resumen}</div>
                <div className="borrador-pie">
                  <button
                    className="btn-fantasma"
                    onClick={() => setPropuestas((xs) => xs.filter((_, k) => k !== i))}
                  >
                    No
                  </button>
                  <button
                    className="btn-solido"
                    onClick={() => confirmarPropuesta(p, i)}
                    disabled={cargando}
                  >
                    Confirmar
                  </button>
                </div>
              </div>
            ))}

            {cargando && <div className="burbuja agente pensando">consultando la base…</div>}
            {error && <div className="agente-error">{error}</div>}

            {borrador && (
              <div className="borrador">
                <div className="borrador-head">
                  <strong>Esto es lo que leí</strong>
                  <span>{borrador.resumen}</span>
                </div>

                {trans.map((l, i) => (
                  <label key={i} className={`borrador-linea${excluidas.has(i) ? ' fuera' : ''}`}>
                    <input
                      type="checkbox"
                      checked={!excluidas.has(i)}
                      onChange={() =>
                        setExcluidas((s) => {
                          const n = new Set(s)
                          if (n.has(i)) n.delete(i)
                          else n.add(i)
                          return n
                        })
                      }
                    />
                    <span className="bl-fecha">{l.posted_at ?? '—'}</span>
                    <span className="bl-com">{l.merchant ?? l.raw_description ?? '—'}</span>
                    <span className={`bl-monto${l.direction === 'credit' ? ' entra' : ''}`}>
                      {l.direction === 'credit' ? '+' : '−'}
                      {usd(Math.abs(Number(l.amount ?? 0)))}
                    </span>
                  </label>
                ))}

                {borrador.statement && (
                  <div className="borrador-bloque">
                    Statement de …{String(borrador.statement.account_mask ?? '?')} · corte{' '}
                    {String(borrador.statement.close_date ?? '—')} · saldo{' '}
                    {borrador.statement.statement_balance !== null &&
                    borrador.statement.statement_balance !== undefined
                      ? usd(Number(borrador.statement.statement_balance))
                      : '—'}
                  </div>
                )}

                {borrador.reporte_credito?.lineas && (
                  <div className="borrador-bloque">
                    Reporte de {borrador.reporte_credito.bureau ?? '—'} ·{' '}
                    {borrador.reporte_credito.lineas.length} cuentas. Solo se guardan límites,
                    saldos, fechas y estado.
                  </div>
                )}

                {borrador.dudas && borrador.dudas.length > 0 && (
                  <div className="borrador-dudas">
                    No se leyó con seguridad: {borrador.dudas.join('; ')}.
                  </div>
                )}

                <div className="borrador-pie">
                  <button className="btn-fantasma" onClick={() => setBorrador(null)}>
                    Descartar
                  </button>
                  <button className="btn-solido" onClick={guardarBorrador} disabled={cargando}>
                    Guardar {aGuardar > 0 ? aGuardar : ''}
                  </button>
                </div>
              </div>
            )}
          </div>

          <form className="agente-pie" onSubmit={preguntar}>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) subir(f)
              }}
            />
            <button
              type="button"
              className="clip"
              onClick={() => fileRef.current?.click()}
              aria-label="Subir captura o PDF"
              disabled={cargando}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            <textarea
              className="agente-input"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) preguntar(e)
              }}
              placeholder="¿gasté en Publix esta semana?"
              rows={1}
            />
            <button className="btn-solido enviar" type="submit" disabled={cargando || !texto.trim()}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h13M12 5l7 7-7 7" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </>
  )
}
