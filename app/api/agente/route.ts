import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { ESQUEMAS, ejecutarHerramienta } from '@/lib/agente/herramientas'
import { MODELO_AGENTE, MAX_VUELTAS, sistemaAgente } from '@/lib/agente/sistema'
import type { Propuesta } from '@/lib/agente/acciones'

/** Análisis guardados: alimentan los atajos del panel. */
export async function GET() {
  if (process.env.NEXT_PUBLIC_FIXTURE === '1' && !process.env.VERCEL) {
    return NextResponse.json({ analisis: [] })
  }
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'no autenticado' }, { status: 401 })

  const { data } = await supabase
    .from('ajustes')
    .select('valor')
    .eq('clave', 'analisis_guardados')
    .maybeSingle()

  return NextResponse.json({ analisis: data?.valor ?? [] })
}

export const runtime = 'nodejs'
export const maxDuration = 60

type Turno = { rol: 'usuario' | 'agente'; texto: string }

// Mismo candado que en lib/data.ts: solo local, nunca en Vercel.
const fixtureActivo = process.env.NEXT_PUBLIC_FIXTURE === '1' && !process.env.VERCEL

export async function POST(req: Request) {
  if (fixtureActivo) {
    const { pregunta } = (await req.json()) as { pregunta?: string }
    const p = String(pregunta ?? '')
    // Para poder ver el flujo de confirmación sin red: una meta en la
    // pregunta genera la misma propuesta que generaría el modelo.
    const meta = p.match(/\$?([\d,]+)/)
    const esCambioMeta = /meta|ahorro|objetivo/i.test(p) && meta
    return NextResponse.json({
      respuesta: esCambioMeta
        ? 'Te propongo el cambio — confírmalo en la tarjeta de abajo.'
        : `Modo local sin red: no consulto Supabase desde aquí. En producción esta pregunta ("${p.slice(0, 60)}") se resuelve consultando tus transacciones reales.`,
      herramientas: esCambioMeta ? ['proponer_cambio_meta'] : ['buscar_transacciones'],
      propuestas: esCambioMeta
        ? [{
            accion: 'cambiar_meta_ahorro',
            params: { objetivo: Number(meta[1].replace(/,/g, '')) },
            resumen: `Cambiar la meta de colchón a $${meta[1]}`,
          }]
        : [],
    })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'no autenticado' }, { status: 401 })

  const cuerpo = (await req.json()) as { pregunta?: unknown; historial?: unknown }
  const pregunta = typeof cuerpo.pregunta === 'string' ? cuerpo.pregunta.trim().slice(0, 2000) : ''
  if (!pregunta) return NextResponse.json({ error: 'pregunta vacía' }, { status: 400 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({
      respuesta:
        'Falta la clave de Anthropic en el proyecto, así que no puedo razonar sobre tus datos todavía. El resto del dashboard funciona igual.',
      herramientas: [],
    })
  }

  // El historial que manda el cliente es solo para dar contexto conversacional.
  // Ningún dato numérico se toma de ahí: todo se vuelve a consultar.
  const historial: Turno[] = Array.isArray(cuerpo.historial)
    ? (cuerpo.historial as Turno[]).slice(-8).filter((t) => t && typeof t.texto === 'string')
    : []

  const mensajes: Anthropic.MessageParam[] = [
    ...historial.map((t) => ({
      role: (t.rol === 'usuario' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: t.texto.slice(0, 4000),
    })),
    { role: 'user', content: pregunta },
  ]

  const hoy = new Date().toISOString().slice(0, 10)
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const modelo = process.env.ANTHROPIC_MODEL ?? MODELO_AGENTE
  const usadas: { herramienta: string; args: unknown }[] = []
  const propuestas: Propuesta[] = []

  try {
    let vueltas = 0
    let respuesta = ''

    while (vueltas < MAX_VUELTAS) {
      vueltas += 1

      const msg = await anthropic.messages.create({
        model: modelo,
        max_tokens: 1400,
        system: sistemaAgente(hoy),
        tools: ESQUEMAS,
        messages: mensajes,
      })

      const llamadas = msg.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
      )

      if (llamadas.length === 0 || msg.stop_reason !== 'tool_use') {
        respuesta = msg.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('')
          .trim()
        break
      }

      mensajes.push({ role: 'assistant', content: msg.content })

      const resultados: Anthropic.ToolResultBlockParam[] = []
      for (const c of llamadas) {
        usadas.push({ herramienta: c.name, args: c.input })
        const salida = await ejecutarHerramienta(
          c.name,
          (c.input ?? {}) as Record<string, unknown>,
          supabase
        )
        const conPropuesta = salida as { propuesta?: Propuesta }
        if (conPropuesta?.propuesta) propuestas.push(conPropuesta.propuesta)
        resultados.push({
          type: 'tool_result',
          tool_use_id: c.id,
          content: JSON.stringify(salida).slice(0, 60000),
        })
      }

      mensajes.push({ role: 'user', content: resultados })
    }

    if (!respuesta) {
      respuesta =
        'Me quedé dando vueltas consultando datos y no llegué a una respuesta limpia. Pregúntamelo más concreto — por ejemplo con un comercio y un rango de fechas.'
    }

    // Rastro: qué se preguntó y con qué consulta se respondió.
    await supabase.from('agent_log').insert([
      { owner_id: user.id, rol: 'usuario', contenido: pregunta },
      { owner_id: user.id, rol: 'agente', contenido: respuesta, herramientas: usadas },
    ])

    return NextResponse.json({
      respuesta,
      herramientas: usadas.map((u) => u.herramienta),
      propuestas,
    })
  } catch (e) {
    return NextResponse.json({
      respuesta:
        'No pude completar la consulta: ' +
        (e instanceof Error ? e.message : 'fallo al hablar con el modelo') +
        '. Los datos del dashboard siguen intactos.',
      herramientas: usadas.map((u) => u.herramienta),
    })
  }
}
