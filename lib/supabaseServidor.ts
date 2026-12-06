import { createClient, SupabaseClient } from '@supabase/supabase-js'

// Cliente do Supabase usado pelas rotas de API, com a chave de serviço.
//
// Ele é criado só na primeira vez que alguém o usa. Criar no topo do módulo
// quebrava o build de produção: ao coletar os dados das páginas, a Vercel
// avalia cada rota sem as variáveis de ambiente e o createClient derrubava
// o build com "supabaseKey is required".

let cliente: SupabaseClient | null = null

const criarCliente = (): SupabaseClient => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !chave) {
    throw new Error(
      'Supabase sem configuração: defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY'
    )
  }
  return createClient(url, chave)
}

export const obterSupabase = (): SupabaseClient => {
  if (!cliente) cliente = criarCliente()
  return cliente
}

// o proxy deixa as rotas continuarem escrevendo supabase.from(...) como antes
export const supabaseServidor = new Proxy({} as SupabaseClient, {
  get(_alvo, propriedade) {
    const real = obterSupabase() as unknown as Record<string | symbol, unknown>
    const valor = real[propriedade]
    return typeof valor === 'function' ? valor.bind(real) : valor
  }
})
