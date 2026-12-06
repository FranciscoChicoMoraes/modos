// Leitura e gravação das preferências do app.
//
// A fonte da verdade é o Supabase. O navegador continua guardando uma cópia,
// que serve para a tela abrir na hora, sem esperar a rede, e para o app não
// ficar sem nada se a tabela ainda não existir ou a internet cair.

export const CHAVE_PERFIL_FEED = 'feed:profile'
export const CHAVE_EMPRESA_FEED = 'feed:empresa'
export const CHAVE_CATEGORIAS_FEED = 'feed:categorias'

export const CHAVES_DO_APP = [
  CHAVE_PERFIL_FEED,
  CHAVE_EMPRESA_FEED,
  CHAVE_CATEGORIAS_FEED
]

export const lerCopiaLocal = <T>(chave: string): T | null => {
  if (typeof window === 'undefined') return null
  try {
    const bruto = window.localStorage.getItem(chave)
    return bruto ? (JSON.parse(bruto) as T) : null
  } catch {
    return null
  }
}

export const gravarCopiaLocal = (chave: string, valor: unknown) => {
  if (typeof window === 'undefined') return
  try {
    if (valor === null || valor === undefined) window.localStorage.removeItem(chave)
    else window.localStorage.setItem(chave, JSON.stringify(valor))
  } catch {
    /* cota do navegador estourada: segue só com o Supabase */
  }
}

// devolve todas as preferências guardadas na nuvem, ou null se ela não respondeu
export const lerPreferenciasRemotas = async (): Promise<Record<string, unknown> | null> => {
  try {
    const resposta = await fetch('/api/preferencias')
    if (!resposta.ok) return null
    const dados = await resposta.json()
    if (dados?.indisponivel) return null
    return (dados?.itens ?? {}) as Record<string, unknown>
  } catch {
    return null
  }
}

// grava na nuvem e na cópia local; devolve se a nuvem aceitou
export const salvarPreferencia = async (chave: string, valor: unknown): Promise<boolean> => {
  gravarCopiaLocal(chave, valor)
  try {
    const resposta = await fetch('/api/preferencias', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chave, valor })
    })
    if (!resposta.ok) return false
    const dados = await resposta.json()
    return Boolean(dados?.ok)
  } catch {
    return false
  }
}

export const salvarPreferenciasEmLote = async (
  itens: Array<{ chave: string; valor: unknown }>
): Promise<boolean> => {
  if (itens.length === 0) return true
  try {
    const resposta = await fetch('/api/preferencias', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itens })
    })
    if (!resposta.ok) return false
    const dados = await resposta.json()
    return Boolean(dados?.ok)
  } catch {
    return false
  }
}

export const apagarPreferencia = async (chave: string): Promise<void> => {
  gravarCopiaLocal(chave, null)
  try {
    await fetch(`/api/preferencias?chave=${encodeURIComponent(chave)}`, { method: 'DELETE' })
  } catch {
    /* sem rede: a cópia local já saiu */
  }
}
