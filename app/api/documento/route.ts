import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { MODELO_AGENTE, SISTEMA_DOCUMENTO } from '@/lib/agente/sistema'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_BYTES = 4 * 1024 * 1024 // el cuerpo de una función de Vercel no da para más
const IMAGENES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/**
 * Lee un documento y devuelve un BORRADOR. No escribe nada en la base:
 * eso solo pasa cuando Yoel confirma, en /api/documento/confirmar.
 * El archivo se procesa en memoria y se descarta al terminar.
 */
export async function POST(req: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'no autenticado' }, { status: 401 })

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: 'Falta la clave de Anthropic: sin ella no se pueden leer documentos.' },
      { status: 503 }
    )
  }

  const form = await req.formData()
  const archivo = form.get('archivo')
  if (!(archivo instanceof File)) {
    return NextResponse.json({ error: 'no llegó ningún archivo' }, { status: 400 })
  }
  if (archivo.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `El archivo pesa ${(archivo.size / 1e6).toFixed(1)} MB y el límite es 4 MB. Recorta el PDF o sube una captura.` },
      { status: 413 }
    )
  }

  const bytes = Buffer.from(await archivo.arrayBuffer())
  const doc_ref = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const b64 = bytes.toString('base64')
  const tipo = archivo.type || 'application/octet-stream'

  let bloque: Anthropic.ContentBlockParam
  if (IMAGENES.includes(tipo)) {
    bloque = {
      type: 'image',
      source: { type: 'base64', media_type: tipo as 'image/png', data: b64 },
    }
  } else if (tipo === 'application/pdf') {
    bloque = {
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: b64 },
    }
  } else {
    return NextResponse.json(
      { error: `Formato no soportado (${tipo}). Sube PNG, JPG, WEBP o PDF.` },
      { status: 415 }
    )
  }

  // Contexto mínimo: las masks que existen, para que no invente cuentas.
  const { data: ctas } = await supabase
    .from('accounts')
    .select('institution, mask, kind')
    .eq('is_active', true)

  const masks = (ctas ?? [])
    .filter((c) => c.mask)
    .map((c) => `${c.institution} …${c.mask} (${c.kind})`)
    .join('; ')

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
    const msg = await anthropic.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? MODELO_AGENTE,
      max_tokens: 4000,
      system: SISTEMA_DOCUMENTO,
      messages: [
        {
          role: 'user',
          content: [
            bloque,
            {
              type: 'text',
              text: `Extrae los datos de este documento.\n\nCuentas que ya existen en el sistema (usa estas masks cuando reconozcas la cuenta, y null si no estás seguro): ${masks || 'ninguna registrada'}.\n\nHoy es ${new Date().toISOString().slice(0, 10)}. Devuelve solo el JSON.`,
            },
          ],
        },
      ],
    })

    const texto = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()

    const limpio = texto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    let borrador: Record<string, unknown>
    try {
      borrador = JSON.parse(limpio)
    } catch {
      return NextResponse.json(
        { error: 'El documento se leyó pero la respuesta no vino en el formato esperado. Prueba con una captura más nítida.' },
        { status: 422 }
      )
    }

    return NextResponse.json({ doc_ref, borrador })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'fallo al leer el documento' },
      { status: 502 }
    )
  }
}
