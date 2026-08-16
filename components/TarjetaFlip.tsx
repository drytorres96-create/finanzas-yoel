'use client'

import { useState } from 'react'
import { usd, fecha } from '@/lib/format'
import type { Cuenta } from '@/lib/data'

/** Días que faltan para el próximo corte, contando el salto de mes. */
function diasParaCorte(dia: number | null): number | null {
  if (!dia) return null
  const hoy = new Date().getDate()
  const finDeMes = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()
  const corte = Math.min(dia, finDeMes)
  return corte >= hoy ? corte - hoy : corte + finDeMes - hoy
}

export default function TarjetaFlip({ t }: { t: Cuenta & { bal: number; util: number } }) {
  const [girada, setGirada] = useState(false)
  const alta = t.util > 30
  const dias = diasParaCorte(t.statement_close_day)
  const limite = t.credit_limit ?? 0
  const disponible = limite - t.bal

  const emisor = t.institution.includes('Goldman') ? 'Apple Card' : t.institution.split(' / ')[0]
  const cuandoCorta = t.statement_close_day
    ? t.statement_close_day === 31
      ? 'fin de mes'
      : `día ${t.statement_close_day}`
    : null

  return (
    <button
      className="flip"
      aria-pressed={girada}
      aria-label={`${emisor} …${t.mask}, ${t.util.toFixed(0)}% de utilización. Pulsa para ver el detalle.`}
      onClick={() => setGirada((g) => !g)}
    >
      <div className="flip-inner">
        {/* ── Cara: lo que se lee de un vistazo ── */}
        <div className={`cara${alta ? ' alta' : ''}`}>
          <div className="cc-top">
            <div>
              <div className="cc-emisor">{emisor}</div>
              <div className="cc-mask">•••• {t.mask}</div>
            </div>
            <span className="chip" aria-hidden />
          </div>

          <div className="cc-hint">
            {dias !== null
              ? `Corta en ${dias} día${dias === 1 ? '' : 's'}`
              : 'Sin fecha de corte conocida'}
          </div>

          <div className="cc-util">{t.util.toFixed(0)}%</div>

          <div className="cc-bar">
            <div
              className={`cc-fill${alta ? ' alta' : ''}`}
              style={{ width: `${Math.min(100, t.util)}%` }}
            />
            <span className="cc-umbral" style={{ left: '30%' }} aria-hidden />
          </div>

          <div className="cc-foot">
            <span>
              {usd(t.bal)} / {usd(limite)}
            </span>
            <span className="cc-girar">ver más</span>
          </div>
        </div>

        {/* ── Reverso: lo que decide qué hacer con ella ── */}
        <div className="cara reverso">
          <div className="cc-top">
            <div className="cc-emisor">
              {emisor} <span className="cc-mask">•••• {t.mask}</span>
            </div>
            <span className="cc-girar">volver</span>
          </div>

          <dl className="cc-datos">
            <div className="cc-dato">
              <dt>Al corte</dt>
              <dd className="destaca">
                {t.statement_balance !== null ? usd(t.statement_balance) : '—'}
              </dd>
            </div>
            <div className="cc-dato">
              <dt>Hoy</dt>
              <dd>{usd(t.current_balance)}</dd>
            </div>
            <div className="cc-dato">
              <dt>Disponible</dt>
              <dd>{usd(disponible)}</dd>
            </div>
            <div className="cc-dato">
              <dt>{cuandoCorta ? 'Corta' : 'Vence'}</dt>
              <dd>
                {cuandoCorta
                  ? `${cuandoCorta}${dias !== null ? ` · ${dias}d` : ''}`
                  : t.payment_due_date
                    ? fecha(t.payment_due_date)
                    : '—'}
              </dd>
            </div>
          </dl>

          <p className="cc-nota">
            {t.statement_balance !== null && t.statement_balance !== t.current_balance
              ? 'El buró ve el saldo del corte, no el de hoy.'
              : cuandoCorta
                ? 'Paga antes del corte: ese saldo es el que se reporta.'
                : 'Sin fecha de corte: no se puede planear el pago.'}
            {cuandoCorta && t.payment_due_date && ` Vence ${fecha(t.payment_due_date)}.`}
          </p>
        </div>
      </div>
    </button>
  )
}
