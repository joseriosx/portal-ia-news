"use client"

import { useState, useEffect } from 'react'
import { fetchNoticias } from '@/services/api'
import type { Noticia } from '@/types/news'
import FeedCard from '@/components/FeedCard'
import type { FeedCardProps } from '@/components/FeedCard'

export default function HomePage() {
  const [noticias, setNoticias] = useState<Noticia[]>([])
  const [page, setPage] = useState<number>(1)
  const [hasMore, setHasMore] = useState<boolean>(true)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setError(null)
    setIsLoading(true)
    fetchNoticias(1, 15)
      .then((res) => {
        setNoticias(res.dados ?? [])
        setHasMore((res.paginacao?.total_itens ?? 0) > (res.dados ?? []).length)
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Erro desconhecido')
      })
      .finally(() => setIsLoading(false))
  }, [])

  const loadMore = () => {
    setIsLoading(true)
    setPage((prev) => prev + 1)
    fetchNoticias(page + 1, 15)
      .then((res) => {
        const novos = res.dados ?? []
        setNoticias((prev) => [...prev, ...novos])
        setHasMore((res.paginacao?.total_itens ?? 0) > (noticias.length + novos.length))
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Erro ao carregar mais')
      })
      .finally(() => setIsLoading(false))
  }

  function mapearParaCard(n: any): FeedCardProps['noticia'] {
    return {
      id: n.id,
      titulo_pt: n.titulo_pt || n.titulo || n.titulo_original || '',
      resumo_pt: n.resumo_pt || n.resumo || n.resumo_original || '',
      fonte: n.fonte || '',
      imagem: n.imagem,
      categoria: n.categoria || '',
      relevancia: n.relevancia || 0,
    }
  }

  if (isLoading && noticias.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-violet-600 border-t-transparent mb-4"></div>
          <p className="text-slate-600">Carregando notícias...</p>
        </div>
      </div>
    )
  }

  if (error && noticias.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center p-6 bg-white rounded-lg shadow-sm border border-slate-200 max-w-md">
          <p className="text-red-600 font-semibold mb-2">Erro: {error}</p>
          <button
            onClick={() => {
              setError(null)
              setIsLoading(true)
              fetchNoticias(1, 15)
                .then((res) => {
                  setNoticias(res.dados ?? [])
                  setHasMore((res.paginacao?.total_itens ?? 0) > (res.dados ?? []).length)
                })
                .catch((err) => setError(err instanceof Error ? err.message : 'Erro'))
                .finally(() => setIsLoading(false))
            }}
            className="mt-2 px-4 py-2 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    )
  }

  if (noticias.length === 0 && !isLoading && !error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center p-8">
          <h2 className="text-xl font-semibold text-slate-700 mb-2">Nenhuma notícia encontrada</h2>
          <p className="text-slate-500 mb-4">O pipeline de coleta ainda não processou notícias.</p>
          <p className="text-sm text-slate-400">Aguarde alguns minutos e recarregue a página.</p>
        </div>
      </div>
    )
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 py-6">
          <h1 className="text-3xl font-bold text-slate-900">Portal de Notícias IA</h1>
          <p className="text-sm text-slate-500 mt-1">Notícias curadas e traduzidas por inteligência artificial</p>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-8">
        {noticias.map((noticia) => (
          <FeedCard key={noticia.id} noticia={mapearParaCard(noticia)} />
        ))}

        {hasMore && !isLoading && (
          <button
            onClick={loadMore}
            className="w-full py-3 mt-4 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition font-medium"
          >
            Carregar mais notícias
          </button>
        )}

        {isLoading && noticias.length > 0 && (
          <div className="text-center py-4">
            <div className="inline-block animate-spin rounded-full h-6 w-6 border-4 border-violet-600 border-t-transparent"></div>
          </div>
        )}
      </div>
    </main>
  )
}
