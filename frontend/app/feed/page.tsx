"use client"

import { useState, useEffect, useRef, useCallback } from 'react'
import { fetchNoticias } from '@/services/api'
import type { Noticia } from '@/types/news'
import FeedCard from '@/components/FeedCard'
import type { FeedCardProps } from '@/components/FeedCard'

export default function FeedPage() {
  const [noticias, setNoticias] = useState<Noticia[]>([])
  const [page, setPage] = useState<number>(1)
  const [hasMore, setHasMore] = useState<boolean>(true)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const lastCardRef = useRef<HTMLDivElement>(null!)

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

  const loadMore = useCallback(() => {
    if (isLoading || !hasMore) return
    setIsLoading(true)
    const nextPage = page + 1
    fetchNoticias(nextPage, 15)
      .then((res) => {
        const novos = res.dados ?? []
        setNoticias((prev) => [...prev, ...novos])
        setPage(nextPage)
        setHasMore((res.paginacao?.total_itens ?? 0) > (noticias.length + novos.length))
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Erro ao carregar mais')
      })
      .finally(() => setIsLoading(false))
  }, [page, hasMore, isLoading, noticias.length])

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !isLoading) {
          loadMore()
        }
      },
      { threshold: 1.0 }
    )
    if (lastCardRef.current) {
      observer.observe(lastCardRef.current)
    }
    return () => observer.disconnect()
  }, [loadMore, hasMore, isLoading])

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

  if (noticias.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <p className="text-slate-500">Nenhuma notícia encontrada.</p>
      </div>
    )
  }

  const [destaque, ...resto] = noticias

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="max-w-screen-xl mx-auto p-5 sm:p-10 md:p-16">
        {destaque && (
          <article className="mb-8 rounded-lg overflow-hidden shadow-lg relative group cursor-pointer">
            <div className="relative min-h-[300px] md:min-h-[400px]">
              <img
                src={destaque.imagem || '/placeholder-news.jpg'}
                alt={destaque.titulo_pt}
                className="absolute inset-0 w-full h-full object-cover"
                loading="eager"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/50 to-black/70" />
              <div className="relative p-6 md:p-10 flex flex-col justify-end min-h-[300px] md:min-h-[400px]">
                <span className="inline-block rounded-full bg-violet-600 text-white text-xs font-medium px-2.5 py-0.5 mb-3 w-fit">
                  {destaque.categoria}
                </span>
                <h1 className="text-white font-bold text-2xl md:text-3xl mb-2 line-clamp-2">
                  {destaque.titulo_pt}
                </h1>
                <p className="text-white/80 text-sm md:text-base line-clamp-2 mb-3">
                  {destaque.resumo_pt || ''}
                </p>
                <div className="flex items-center gap-2 text-white/60 text-xs">
                  <span>{destaque.fonte}</span>
                </div>
              </div>
            </div>
          </article>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {resto.map((noticia) => (
            <FeedCard key={noticia.id} noticia={mapearParaCard(noticia)} />
          ))}
        </section>

        {hasMore && (
          <div ref={lastCardRef} className="py-8 text-center">
            {isLoading ? (
              <div className="inline-block animate-spin rounded-full h-6 w-6 border-4 border-violet-600 border-t-transparent"></div>
            ) : (
              <p className="text-slate-400 text-sm">Rolar para carregar mais...</p>
            )}
          </div>
        )}

        {error && noticias.length > 0 && (
          <div className="py-4 text-center">
            <p className="text-red-600 text-sm mb-2">Erro ao carregar mais: {error}</p>
            <button
              onClick={() => {
                setError(null)
                loadMore()
              }}
              className="px-4 py-2 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition text-sm"
            >
              Tentar novamente
            </button>
          </div>
        )}
      </div>
    </main>
  )
}