/**
 * Página que lista notícias onde qualidade_extracao = 'parcial'.
 * Sempre mostra url_original como link destacado.
 * Título traduzido (se houver) ou título original.
 * Fonte e data.
 * Mensagem: "Esta notícia teve falha na extração completa. Clique abaixo para acessar a fonte."
 */
"use client"
import { useState, useEffect } from 'react';
import { fetchParciais } from '@/services/api';
import { Noticia } from '@/types/news';

export default function ParciaisPage() {
  const [noticias, setNoticias] = useState<Noticia[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setIsLoading(true);
    fetchParciais()
      .then((res) => {
        // Filtrar apenas as de qualidade 'parcial' caso a API retorne todas
        const parciais = (res.dados ?? []).filter(
          (n) => n.qualidade_extracao === 'parcial'
        );
        setNoticias(parciais);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Erro ao carregar notícias parciais');
      })
      .finally(() => setIsLoading(false));
  }, []);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Carregando notícias parciais...</div>;
  }

  if (error) {
    return (
      <div className="p-6 text-center">
        <p className="text-red-600">Erro: {error}</p>
        <button
          onClick={() => {
            setError(null);
            setIsLoading(true);
            fetchParciais().then(
              (res) => {
const parciais = (res.dados ?? []).filter(
                  (n) => n.qualidade_extracao === 'parcial'
                );
                setNoticias(parciais);
                setIsLoading(false);
              },
              (e) => setError(e instanceof Error ? e.message : 'Erro')
            );
          }}
          className="mt-2 px-4 py-1 bg-blue-600 text-white rounded"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <main className="p-4 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Notícias Parciais</h1>
      {noticias.length === 0 ? (
        <p className="text-gray-500">Nenhuma notícia parcial encontrada.</p>
      ) : (
        <div className="space-y-4">
          {noticias.map((noticia) => (
            <div
              key={noticia.id}
              className="p-4 border rounded-lg border-gray-200 background-gray-50"
            >
              {/* Título */}
              <h2 className="font-medium text-lg">
                {noticia.titulo_pt || noticia.titulo_original}
              </h2>

              {/* Resumo (caso tenha) */}
              {noticia.resumo_pt && (
                <p className="text-gray-600 mb-3 line-clamp-2">
                  {noticia.resumo_pt}
                </p>
              )}

              <p className="text-sm text-gray-500">
                Fonte: {noticia.fonte}
              </p>
              <p className="text-xs text-gray-400">
                Data: {typeof noticia.data_publicacao === 'object'
                  ? new Date(noticia.data_publicacao).toLocaleDateString('pt-BR')
                  : noticia.data_publicacao}
              </p>

              {/* Link destacado para url_original */}
              <a
                href={noticia.url_original}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 block text-blue-600 font-medium underline"
              >
                Acessar fonte original
              </a>

              {/* Mensagem fixa */}
              <p className="mt-2 text-sm text-gray-400">
                Esta notícia teve falha na extração completa. Clique abaixo para acessar a fonte.
              </p>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}