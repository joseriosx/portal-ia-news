/**
 * API Client — Portal de Notícias IA
 * Cliente fetch para consumir os endpoints do NestJS.
 * 
 * Base URL definida via variável de ambiente NEXT_PUBLIC_API_URL
 * (ex: http://localhost:8000 ou http://backend:8000 no Docker).
 */

const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

export interface ApiResponse<T> {
  data: T
  status: number
  statusText: string
}

export interface PaginatedResponse<T> {
  data: T[]
  page: number
  limit: number
  total: number
  hasNext: boolean
}

// Health check
export async function fetchHealth(): Promise<ApiResponse<{ status: string; db: string; ultimaColeta?: string }>> {
  const res = await fetch(`${baseUrl}/api/health`, { cache: 'no-store' })
  if (!res.ok) throw new Error('Health check failed')
  return res.json()
}

// Feed paginado
export async function fetchNoticias(
  page = 1,
  limit = 15,
  categoria?: string,
  busca?: string
): Promise<ApiResponse<PaginatedResponse<Noticia>>> {
  const params = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
  })
  if (categoria) params.append('categoria', categoria)
  if (busca) params.append('busca', busca)

  const res = await fetch(`${baseUrl}/api/noticias?${params}`, { cache: 'no-store' })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to fetch noticias: ${res.status} - ${err}`)
  }
  return res.json()
}

// Notícia por ID
export async function fetchNoticiaById(
  id: string
): Promise<ApiResponse<Noticia>> {
  const res = await fetch(`${baseUrl}/api/noticia/${id}`, { cache: 'no-store' })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to fetch noticia ${id}: ${res.status} - ${err}`)
  }
  return res.json()
}

// Seção de notícias parciais
export async function fetchSecaParciais(): Promise<ApiResponse<Noticia[]>> {
  const res = await fetch(`${baseUrl}/secao/parciais`, { cache: 'no-store' })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to fetch seção parciais: ${res.status} - ${err}`)
  }
  return res.json()
}

// Stats admin (requer auth básica)
export async function fetchAdminStats(
  authToken?: string
): Promise<ApiResponse<any>> {
  const res = await fetch(`${baseUrl}/api/admin/stats`, {
    headers: {
      'Authorization': authToken ? `Basic ${authToken}` : '',
    },
    cache: 'no-store',
  })
  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Failed to fetch admin stats: ${res.status} - ${err}`)
  }
  return res.json()
}

export default baseUrl