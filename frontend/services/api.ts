import type { Noticia } from '@/types/news';

/**
 * Serviço de API para consumir o backend NestJS.
 * Utiliza o NEXT_PUBLIC_API_URL definido no .env ou fallback local.
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export interface ApiResponse<T> {
  dados: T;
  paginacao?: {
    pagina_atual: number;
    total_paginas: number;
    total_itens: number;
    itens_por_pagina: number;
  };
  error?: string;
}

/**
 * Realiza uma fetch com retry (2x) e timeout de 10s.
 * Lança erro com mensagem amigável em caso de falha.
 */
async function fetchWithRetry(
  input: RequestInfo,
  init: RequestInit = {}
): Promise<Response> {
  let attempts = 0;
  const maxAttempts = 2;

  while (attempts < maxAttempts) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout
      const response = await fetch(input, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      return response;
    } catch (err) {
      attempts++;
      if (attempts >= maxAttempts) {
        throw new Error(
          `Erro ao buscar ${input}: ${
            err instanceof Error ? err.message : 'Erro desconhecido'
          }`
        );
      }
      // pequena pausa antes do retry
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  // unreachable
  throw new Error('Número máximo de tentativas atingido');
}

/**
 * Lista de notícias com paginação e filtros opcionais.
 * @param page número da página (1-indexed)
 * @param limite itens por página
 * @param categoria filtro opcional de categoria
 * @param busca filtro opcional de texto (busca)
 */
export async function fetchNoticias(
  page: number = 1,
  limite: number = 15,
  categoria?: string,
  busca?: string
): Promise<ApiResponse<Noticia[]>> {
  const url = new URL(`${API_BASE_URL}/api/noticias`);
  
  url.searchParams.set('page', String(page));
  url.searchParams.set('limite', String(limite));
  
  // Se existir uma categoria, adiciona na URL
  if (categoria) {
    url.searchParams.set('categoria', categoria);
  }
  
  // Se existir uma busca, adiciona na URL
  if (busca) {
    url.searchParams.set('busca', busca);
  }

  const response = await fetchWithRetry(url.toString());
  
  if (!response.ok) {
    throw new Error('Erro ao carregar notícias');
  }
  
  return response.json();
}

/**
 * Busca uma única notícia pelo ID.
 * @param id guid ou id da notícia
 */
export async function fetchNoticia(
  id: string
): Promise<ApiResponse<Noticia>> {
  const url = new URL(`${API_BASE_URL}/api/noticia/${id}`);
  const response = await fetchWithRetry(url.toString());
  if (!response.ok) {
    throw new Error('Notícia não encontrada');
  }
  return response.json();
}

/**
 * Lista notícias com qualidade de extração 'parcial'.
 */
export async function fetchParciais(): Promise<ApiResponse<Noticia[]>> {
  const url = new URL(`${API_BASE_URL}/secao/parciais`);
  const response = await fetchWithRetry(url.toString());
  if (!response.ok) {
    throw new Error('Erro ao carregar notícias parciais');
  }
  return response.json();
}

/**
 * Health check do backend.
 */
export async function checkHealth(): Promise<{ status: string }> {
  const url = new URL(`${API_BASE_URL}/api/health`);
  const response = await fetchWithRetry(url.toString());
  if (!response.ok) {
    throw new Error('Backend não disponível');
  }
  return response.json();
}