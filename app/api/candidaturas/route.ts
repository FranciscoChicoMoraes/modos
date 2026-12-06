import { NextRequest, NextResponse } from 'next/server'
import { supabaseServidor as supabase } from '@/lib/supabaseServidor'

// Antes a candidatura era gravada no navegador do próprio candidato, então
// nunca chegava até a agência. Agora vai para o Supabase.

const semTabela = (mensagem?: string) =>
  Boolean(mensagem && /could not find the table|does not exist/i.test(mensagem))

const texto = (valor: unknown) => {
  const limpo = String(valor ?? '').trim()
  return limpo ? limpo : null
}

export async function GET() {
  try {
    const { data, error } = await supabase
      .from('candidaturas')
      .select('*')
      .order('criado_em', { ascending: false })

    if (error) {
      if (semTabela(error.message)) return NextResponse.json({ indisponivel: true, itens: [] })
      return NextResponse.json({ itens: [], error: error.message }, { status: 500 })
    }
    return NextResponse.json({ itens: data ?? [] })
  } catch (erro: unknown) {
    const mensagem = erro instanceof Error ? erro.message : 'Erro ao listar candidaturas.'
    return NextResponse.json({ itens: [], error: mensagem }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const corpo = await request.json()
    const nome = texto(corpo?.nome ?? corpo?.name)
    const email = texto(corpo?.email)

    if (!nome || !email) {
      return NextResponse.json({ error: 'Informe nome e email.' }, { status: 400 })
    }

    const item = {
      id: crypto.randomUUID(),
      vaga_id: texto(corpo?.vagaId ?? corpo?.jobId),
      nome,
      email,
      telefone: texto(corpo?.telefone ?? corpo?.phone),
      whatsapp: texto(corpo?.whatsapp),
      empresa: texto(corpo?.empresa ?? corpo?.company_name),
      respostas: corpo?.respostas ?? corpo?.answers ?? {},
      criado_em: texto(corpo?.criadoEm ?? corpo?.submittedAt) ?? new Date().toISOString()
    }

    const { error } = await supabase.from('candidaturas').insert([item])

    if (error) {
      if (semTabela(error.message)) {
        return NextResponse.json({ indisponivel: true }, { status: 200 })
      }
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, id: item.id })
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 })
  }
}
