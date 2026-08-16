'use client'

import { useMemo, useState, useTransition } from 'react'
import type { GrupoComercio } from '@/lib/comercios'
import type { Categoria } from '@/lib/data'
import { categorizarComercio, type ResultadoComercio } from '@/app/actions/comercios'
import { usd, fecha } from '@/lib/format'
import { IconCheck } from '@/components/Icon'

/**
 * Una tarjeta por comercio, no por compra. Se responde una vez y se cierran
 * todas sus compras — las que hay y las que vengan.
 *
 * El orden importa: arriba el comercio que más decisiones ahorra. Con 87
 * comercios, las diez primeras tarjetas cubren más de la mitad del cajón.
 */
export default function Comercios({
  grupos,
  categorias,
}: {
  grupos: GrupoComercio[]
  categorias: Categoria[]
}) {
  const [i, setI] = useState(0)
  const [texto, setTexto] = useState('')
  const [escribiendo, setEscribiendo] = useState(false)
  const [res, setRes] = useState<ResultadoComercio | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [hechos, setHechos] = useState({ comercios: 0, compras: 0 })
  const [pending, start] = useTransition()

  const g = grupos[i]

  const restantes = useMemo(
    () => grupos.slice(i).reduce((s, x) => s + x.veces, 0),
    [grupos, i]
  )

  const siguiente = () => {
    setTexto('')
    setEscribiendo(false)
    setRes(null)
    setErr(null)
    setI((n) => n + 1)
  }

  const aplicar = (entrada: { texto?: string; subtipo?: string }) =>
    start(async () => {
      setErr(null)
      const r = await categorizarComercio(g.clave, entrada)
      if (!r.ok) {
        setErr(r.error ?? 'No se pudo guardar.')
        return
      }
      setRes(r)
      setHechos((h) => ({
        comercios: h.comercios + 1,
        compras: h.compras + (r.hecho?.actualizadas ?? 0) + (r.hecho?.aplicadas ?? 0),
      }))
    })

  if (!g) {
    return (
      <div className="panel">
        <div className="aprendido-head">
          <IconCheck size={16} />
          <span>{hechos.comercios > 0 ? 'Tanda terminada' : 'Nada pendiente'}</span>
        </div>
        <p style={{ margin: '10px 0 0', color: 'var(--ink-2)', fontSize: 13 }}>
          {hechos.comercios > 0
            ? `Categorizaste ${hechos.comercios} comercio${
                hechos.comercios === 1 ? '' : 's'
              } y con ellos ${hechos.compras} compra${hechos.compras === 1 ? '' : 's'}. Recarga para ver lo que quede.`
            : 'No hay compras esperando categoría.'}
        </p>
      </div>
    )
  }

  // ── Lo que acaba de pasar ──────────────────────────────────────────
  if (res?.ok) {
    const h = res.hecho
    return (
      <div className="panel">
        <div className="aprendido-head">
          <IconCheck size={16} />
          <span>{res.comercio}</span>
        </div>

        <div className="aprendido-label">{res.entendido?.etiqueta}</div>
        {res.entendido?.porque && <p className="aprendido-why">{res.entendido.porque}</p>}

        {h && (
          <div className={`madurez${h.promovida || h.yaActiva ? ' promovida' : ''}`}>
            <div className="madurez-titulo">
              {h.actualizadas} compra{h.actualizadas === 1 ? '' : 's'} cerrada
              {h.actualizadas === 1 ? '' : 's'} de una vez
            </div>
            <p className="madurez-texto">
              {h.promovida ? (
                <>
                  Ya es una regla fija: los próximos cargos de este comercio se clasifican solos.
                  {h.aplicadas > 0 && (
                    <>
                      {' '}
                      Además barrió <strong>{h.aplicadas}</strong> compra
                      {h.aplicadas === 1 ? '' : 's'} de otros comercios que encajaban.
                    </>
                  )}
                </>
              ) : h.yaActiva ? (
                <>Se sumó a una regla que ya estaba activa. Van {h.hits} confirmaciones.</>
              ) : (
                <>
                  {h.faltan === 1
                    ? 'Falta una confirmación más para que la regla se aplique sola.'
                    : `Faltan ${h.faltan} confirmaciones para que la regla se aplique sola.`}
                </>
              )}
            </p>
          </div>
        )}

        <div className="q-actions" style={{ marginTop: 16 }}>
          <button className="btn-yes" onClick={siguiente}>
            Siguiente comercio
          </button>
        </div>
      </div>
    )
  }

  const signo = g.direccion === 'credit' ? '+' : g.direccion === 'mixto' ? '±' : '−'

  return (
    <div className="panel">
      <div className="q-progress">
        <span>
          {i + 1} / {grupos.length} comercios
        </span>
        <span className="track">
          <i style={{ width: `${((i + 1) / grupos.length) * 100}%` }} />
        </span>
        <span>{restantes} compras sin categoría</span>
      </div>

      <div className="com-head">
        <div className="com-nombre">{g.clave}</div>
        <div className="com-peso">
          {signo}
          {usd(g.total)}
        </div>
      </div>

      <div className="com-datos">
        <span className="com-chip fuerte">
          {g.veces} compra{g.veces === 1 ? '' : 's'}
        </span>
        <span className="com-chip">
          {g.min === g.max ? usd(g.min) : `${usd(g.min)} – ${usd(g.max)}`}
        </span>
        <span className="com-chip">
          {fecha(g.desde)} → {fecha(g.hasta)}
        </span>
        {g.direccion === 'mixto' && <span className="com-chip">cobros y devoluciones</span>}
      </div>

      <div className="com-ejemplo">{g.ejemplo}</div>

      {!escribiendo ? (
        <>
          {categorias.length > 0 && (
            <>
              <div className="com-label">Ponlo en una que ya usas</div>
              <div className="com-cats">
                {categorias.map((c) => (
                  <button
                    key={c.subtype}
                    className="com-cat"
                    disabled={pending}
                    onClick={() => aplicar({ subtipo: c.subtype })}
                  >
                    {c.etiqueta}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="q-actions" style={{ marginTop: 16 }}>
            <button className="btn-yes" onClick={() => setEscribiendo(true)} disabled={pending}>
              Es otra cosa
            </button>
            <button className="btn-skip" onClick={siguiente} disabled={pending}>
              Después
            </button>
          </div>
        </>
      ) : (
        <div className="correction">
          <label htmlFor="quees">¿Qué es este comercio para ti?</label>
          <textarea
            id="quees"
            value={texto}
            rows={2}
            placeholder="ahí compro cosas de la casa y del carro"
            onChange={(e) => setTexto(e.target.value)}
            autoFocus
          />
          <p className="note" style={{ marginTop: 8 }}>
            Lo que escribas se aplica a las {g.veces} compra{g.veces === 1 ? '' : 's'} de{' '}
            {g.clave} y a las que vengan.
          </p>

          <div className="q-actions" style={{ marginTop: 14 }}>
            <button
              className="btn-yes"
              disabled={pending || texto.trim().length < 3}
              onClick={() => aplicar({ texto })}
            >
              {pending ? 'Guardando…' : `Guardar ${g.veces}`}
            </button>
            <button className="btn-no" onClick={() => setEscribiendo(false)} disabled={pending}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {pending && !escribiendo && <p className="note" style={{ marginTop: 12 }}>Guardando…</p>}
      {err && <p className="error">{err}</p>}
    </div>
  )
}
