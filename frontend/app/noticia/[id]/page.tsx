"use client"

import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { fetchNoticia } from '@/services/api'
import { Noticia } from '@/types/news'

export default function NoticiaPage() {
  const { id } = useParams<{ id: string }>()
  const [noticia, setNoticia] = useState<Noticia | null>(null)
  const [carregando, setCarregando] = useState<boolean>(true)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!id) {
      setErro('ID não fornecido')
      setCarregando(false)
      return
    }
    setCarregando(true)
    fetchNoticia(id)
      .then((res) => {
        const noticia = (res as any).dados || res
        if (!noticia || !noticia.id) {
          setErro('Notícia não encontrada')
          setCarregando(false)
          return
        }
        setNoticia(noticia)
      })
      .catch((err) => {
        setErro('Erro ao carregar notícia')
        console.error(err)
      })
      .finally(() => setCarregando(false))
  }, [id])

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-violet-600 border-t-transparent mb-4"></div>
          <p className="text-slate-600">Carregando notícia...</p>
        </div>
      </div>
    )
  }

  if (erro) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center p-6 bg-white rounded-lg shadow-sm border border-slate-200 max-w-md">
          <p className="text-red-600 font-semibold mb-2">{erro}</p>
          <Link href="/" className="mt-2 inline-block px-4 py-2 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition">
            Voltar ao feed
          </Link>
        </div>
      </div>
    )
  }

  if (!noticia) return null

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-4">
          <Link href="/" className="text-violet-600 hover:underline text-sm font-medium">
            ← Voltar ao feed
          </Link>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-4 py-8">
        {noticia.imagem && (
          <div className="w-full h-64 md:h-96 overflow-hidden rounded-xl mb-6 bg-slate-100">
            <img
              src={noticia.imagem}
              alt={noticia.titulo_pt || noticia.titulo_original}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="flex items-center gap-3 mb-4">
          <span className="rounded-full text-xs font-medium px-3 py-1 bg-violet-100 text-violet-800">
            {noticia.categoria}
          </span>
          <span className="text-xs text-slate-500">{noticia.fonte}</span>
          {noticia.data_publicacao && (
            <span className="text-xs text-slate-400">
              {typeof noticia.data_publicacao === 'object'
                ? new Date(noticia.data_publicacao).toLocaleDateString('pt-BR')
                : noticia.data_publicacao}
            </span>
          )}
        </div>

        <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-4 leading-tight">
          {noticia.titulo_pt || noticia.titulo_original || (noticia as any).titulo || ''}
        </h1>

        {(noticia.resumo_pt || (noticia as any).resumo) && (
          <p className="text-xl text-slate-600 leading-relaxed mb-6">
            {noticia.resumo_pt || (noticia as any).resumo}
          </p>
        )}

        {(noticia.conteudo_pt || (noticia as any).conteudo) && (
          <div className="prose prose-slate max-w-none mb-6">
            <p className="text-slate-700 leading-relaxed whitespace-pre-wrap text-lg">
              {noticia.conteudo_pt || (noticia as any).conteudo}
            </p>
          </div>
        )}

        {noticia.parcial && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6">
            <p className="text-amber-800 text-sm">
              ⚠️ Conteúdo parcial — a tradução completa pode não estar disponível.
            </p>
          </div>
        )}

        <div className="flex items-center gap-4 pt-6 border-t border-slate-200">
          <a
            href={noticia.url_original}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition text-sm font-medium"
          >
            Ver original ↗
          </a>
          <span className="text-sm text-slate-500">
            Relevância: {Math.round(noticia.relevancia * 100)}%
          </span>
        </div>
      </article>
    </main>
  )
}
