'use client'

import { useState } from 'react'
import { actualizarMeta } from '@/app/actions/ajustes'

/** "de $3,000" con un lápiz al lado. Un toque, un número, guardar. */
export default function MetaEditable({ meta, etiqueta }: { meta: number; etiqueta: string }) {
  const [editando, setEditando] = useState(false)

  if (!editando) {
    return (
      <span className="goal-target">
        {etiqueta}
        <button
          className="lapiz"
          onClick={() => setEditando(true)}
          aria-label="Editar la meta de ahorro"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 3a2.8 2.8 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
          </svg>
        </button>
      </span>
    )
  }

  return (
    <form
      className="meta-form"
      action={async (fd) => {
        await actualizarMeta(fd)
        setEditando(false)
      }}
    >
      <span className="meta-prefijo">de $</span>
      <input
        className="meta-input"
        name="objetivo"
        type="number"
        min="0"
        max="1000000"
        step="50"
        defaultValue={meta}
        autoFocus
      />
      <button className="btn-solido meta-ok" type="submit">
        Guardar
      </button>
      <button className="btn-fantasma meta-ok" type="button" onClick={() => setEditando(false)}>
        ×
      </button>
    </form>
  )
}
