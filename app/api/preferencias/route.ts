import { NextRequest, NextResponse } from 'next/server'
import { supabaseServidor as supabase } from '@/lib/supabaseServidor'

// Guarda-tudo de chave e valor: o perfil do feed, a empresa escolhida e as
// categorias moravam no navegador, então só existiam na máquina de quem
// abriu o app. Agora moram no Supabase e seguem a pessoa em qualquer lugar.

const semTabela = (mensagem?: string) =>
  Boolean(mensagem && /could not find the table|does not exist/i.test(mensagem))

// enquanto a migração não roda, a tela segue com a cópia do navegador
const avisoDeTabela = () =>
  NextResponse.json({ indisponivel: true, itens: {} })

export async function GET(request: NextRequest) {
  try {
    const chave = request.nextUrl.searchParams.get('chave')
    const consulta = supabase.from('preferencias').select('chave, valor')
    const { data, error } = chave ? await consulta.eq('chave', chave) : await consulta

    if (error) {
      if (semTabela(error.message)) return avisoDeTabela()
      return NextResponse.json({ itens: {}, error: error.message }, { status: 500 })
    }

    const itens: Record<string, unknown> = {}
    for (const linha of data ?? []) itens[String(linha.chave)] = linha.valor
    return NextResponse.json({ itens })
  } catch (erro: unknown) {
    const mensagem = erro instanceof Error ? erro.message : 'Erro ao ler as preferências.'
    return NextResponse.json({ itens: {}, error: mensagem }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const corpo = await request.json()

    // aceita uma chave só, ou um lote inteiro de uma vez
    const lote: Array<{ chave: string; valor: unknown }> = Array.isArray(corpo?.itens)
      ? corpo.itens
      : [{ chave: corpo?.chave, valor: corpo?.valor }]

    const linhas = lote
      .filter(item => typeof item?.chave === 'string' && item.chave.trim() && item.valor !== undefined)
      .map(item => ({
        chave: item.chave.trim(),
        valor: item.valor,
        atualizado_em: new Date().toISOString()
      }))

    if (linhas.length === 0) {
      return NextResponse.json({ error: 'Informe chave e valor.' }, { status: 400 })
    }

    const { error } = await supabase
      .from('preferencias')
      .upsert(linhas, { onConflict: 'chave' })

    if (error) {
      if (semTabela(error.message)) return avisoDeTabela()
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, gravadas: linhas.length })
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  const chave = request.nextUrl.searchParams.get('chave')
  if (!chave) return NextResponse.json({ error: 'Informe a chave.' }, { status: 400 })

  const { error } = await supabase.from('preferencias').delete().eq('chave', chave)
  if (error) {
    if (semTabela(error.message)) return avisoDeTabela()
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
