'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, Check, Database, Loader2, AlertTriangle } from 'lucide-react'
import { CHAVES_DO_APP, lerCopiaLocal, salvarPreferenciasEmLote } from '@/lib/preferencias'

// Página de mão única: lê o que ficou guardado neste navegador e manda para
// o Supabase. Serve para você rodar uma vez no localhost, onde os dados
// antigos estão, antes de passar a usar o site publicado.

const CHAVE_BIBLIOTECA = 'biblioteca-referencias-marketing'
const CHAVE_CANDIDATURAS_PENDENTES = 'candidaturas:pendentes'

type Achado = {
  rotulo: string
  chave: string
  quantidade: number
  descricao: string
}

type Resultado = {
  rotulo: string
  enviados: number
  falhas: number
  observacao?: string
}

type ReferenciaLocal = {
  id?: string
  nome?: string
  imagens?: string[]
  tags?: unknown[]
  objetivo?: string
  resumo?: string
  excluidaEm?: string
}

type CandidaturaLocal = Record<string, unknown>

const contarPreferencias = (): Achado[] => {
  const rotulos: Record<string, string> = {
    'feed:profile': 'Perfil do feed (nome, bio e foto)',
    'feed:empresa': 'Empresa selecionada no feed',
    'feed:categorias': 'Categorias escolhidas pelo agente'
  }
  return CHAVES_DO_APP.flatMap(chave => {
    const valor = lerCopiaLocal<unknown>(chave)
    if (valor === null || valor === undefined || valor === '') return []
    return [{
      rotulo: rotulos[chave] ?? chave,
      chave,
      quantidade: 1,
      descricao: 'vai para a tabela preferencias'
    }]
  })
}

export default function Migrar() {
  const [achados, setAchados] = useState<Achado[]>([])
  const [referencias, setReferencias] = useState<ReferenciaLocal[]>([])
  const [candidaturas, setCandidaturas] = useState<CandidaturaLocal[]>([])
  const [lendo, setLendo] = useState(true)
  const [rodando, setRodando] = useState(false)
  const [resultados, setResultados] = useState<Resultado[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    setAchados(contarPreferencias())
    setReferencias(lerCopiaLocal<ReferenciaLocal[]>(CHAVE_BIBLIOTECA) ?? [])
    setCandidaturas(lerCopiaLocal<CandidaturaLocal[]>(CHAVE_CANDIDATURAS_PENDENTES) ?? [])
    setLendo(false)
  }, [])

  const totalDeItens =
    achados.length + referencias.length + candidaturas.length

  const migrar = async () => {
    setRodando(true)
    setErro(null)
    const saida: Resultado[] = []

    try {
      // 1. preferências, em um lote só
      if (achados.length > 0) {
        const itens = achados.map(a => ({ chave: a.chave, valor: lerCopiaLocal(a.chave) }))
        const ok = await salvarPreferenciasEmLote(itens)
        saida.push({
          rotulo: 'Preferências do feed',
          enviados: ok ? itens.length : 0,
          falhas: ok ? 0 : itens.length,
          observacao: ok ? undefined : 'a tabela preferencias ainda não existe no Supabase'
        })
      }

      // 2. referências que existem só aqui: o app já manda para a nuvem ao
      //    salvar, então aqui só entram as que ficaram para trás
      if (referencias.length > 0) {
        const naNuvem = new Set<string>()
        try {
          const r = await fetch('/api/referencias')
          const dados = await r.json()
          for (const item of dados?.itens ?? []) {
            naNuvem.add(String(item.nome ?? '').trim().toLowerCase())
          }
        } catch {
          /* sem lista: manda tudo e o banco resolve */
        }

        const faltando = referencias.filter(ref => {
          const nome = String(ref.nome ?? '').trim()
          if (!nome || !(ref.imagens ?? []).length) return false
          return !naNuvem.has(nome.toLowerCase())
        })

        let enviados = 0
        let falhas = 0
        for (const ref of faltando) {
          try {
            const r = await fetch('/api/referencias', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                nome: ref.nome,
                imagens: ref.imagens,
                tags: ref.tags ?? [],
                objetivo: ref.objetivo ?? null,
                resumo: ref.resumo ?? null
              })
            })
            if (r.ok) enviados++
            else falhas++
          } catch {
            falhas++
          }
        }
        saida.push({
          rotulo: 'Referências da biblioteca',
          enviados,
          falhas,
          observacao: faltando.length === 0
            ? 'todas já estavam no Supabase'
            : undefined
        })
      }

      // 3. candidaturas que não conseguiram sair na hora
      if (candidaturas.length > 0) {
        let enviados = 0
        let falhas = 0
        for (const candidatura of candidaturas) {
          try {
            const r = await fetch('/api/candidaturas', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(candidatura)
            })
            const dados = await r.json().catch(() => null)
            if (r.ok && !dados?.indisponivel) enviados++
            else falhas++
          } catch {
            falhas++
          }
        }
        if (falhas === 0) {
          try { window.localStorage.removeItem(CHAVE_CANDIDATURAS_PENDENTES) } catch { /* segue */ }
        }
        saida.push({ rotulo: 'Candidaturas pendentes', enviados, falhas })
      }

      setResultados(saida)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha inesperada na migração.')
    } finally {
      setRodando(false)
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-3 mb-2">
        <Database size={20} className="text-gray-900 dark:text-gray-100" />
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">
          Levar os dados para o Supabase
        </h1>
      </div>
      <p className="text-sm text-gray-500 dark:text-zinc-400 mb-8 leading-relaxed">
        Abra esta página no computador onde você vinha usando o app, clique no botão
        e o que estiver guardado neste navegador sobe para o banco. Nada é apagado
        daqui, então pode rodar mais de uma vez sem medo.
      </p>

      {lendo ? (
        <p className="text-sm text-gray-400">Lendo o navegador...</p>
      ) : totalDeItens === 0 ? (
        <div className="rounded-xl border border-gray-200 dark:border-zinc-800 p-6">
          <p className="text-sm text-gray-600 dark:text-zinc-300">
            Não há nada guardado só neste navegador. Seus dados já estão todos no Supabase.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 divide-y divide-gray-100 dark:divide-zinc-800 mb-6">
            {achados.map(a => (
              <div key={a.chave} className="flex items-center justify-between p-4">
                <span className="text-sm text-gray-900 dark:text-gray-100">{a.rotulo}</span>
                <span className="text-xs text-gray-400">{a.descricao}</span>
              </div>
            ))}
            {referencias.length > 0 && (
              <div className="flex items-center justify-between p-4">
                <span className="text-sm text-gray-900 dark:text-gray-100">
                  Biblioteca de referências
                </span>
                <span className="text-xs text-gray-400">
                  {referencias.length} {referencias.length === 1 ? 'item' : 'itens'} neste navegador
                </span>
              </div>
            )}
            {candidaturas.length > 0 && (
              <div className="flex items-center justify-between p-4">
                <span className="text-sm text-gray-900 dark:text-gray-100">
                  Candidaturas pendentes
                </span>
                <span className="text-xs text-gray-400">
                  {candidaturas.length} {candidaturas.length === 1 ? 'envio' : 'envios'}
                </span>
              </div>
            )}
          </div>

          <button
            onClick={migrar}
            disabled={rodando}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-black hover:bg-gray-800 disabled:opacity-60 text-white rounded-lg transition-colors"
          >
            {rodando ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
            {rodando ? 'Enviando...' : 'Enviar para o Supabase'}
          </button>
        </>
      )}

      {erro && (
        <div className="mt-6 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {resultados && (
        <div className="mt-8">
          <h2 className="text-sm font-medium text-gray-900 dark:text-gray-100 mb-3">Resultado</h2>
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 divide-y divide-gray-100 dark:divide-zinc-800">
            {resultados.map(r => (
              <div key={r.rotulo} className="flex items-start justify-between gap-4 p-4">
                <span className="text-sm text-gray-900 dark:text-gray-100">{r.rotulo}</span>
                <span className="text-right text-xs">
                  <span className={r.falhas > 0 ? 'text-amber-600' : 'text-green-600'}>
                    {r.falhas > 0 ? (
                      <>{r.enviados} enviados, {r.falhas} com falha</>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Check size={12} />
                        {r.enviados > 0 ? `${r.enviados} no Supabase` : 'nada a enviar'}
                      </span>
                    )}
                  </span>
                  {r.observacao && (
                    <span className="block text-gray-400 mt-1">{r.observacao}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
