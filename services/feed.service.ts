/**
 * Feed Service — Portal de Notícias IA
 * Serviço responsável por buscar e gerenciar o feed de notícias,
 * incluindo paginação, infinite scroll e estado local.
 */

import { fetchNoticias, fetchSecaParciais, fetchHealth } from './api'
import type { Noticia, FiltrosFeed, EstadoFeed, PaginatedResponse } from '../types/news'

const INITIAL_STATE: EstadoFeed = {
  dados: [],
  loading: false,
  error: null,
  hasMore: true,
  pagina: 1,
}

export class FeedService {
  private state: EstadoFeed = { ...INITIAL_STATE }
  private abortController: AbortController | null = null

  getState(): EstadoFeed {
    return { ...this.state }
  }

  async loadMore(
    categoria?: string,
    busca?: string
  ): Promise<EstadoFeed> {
    if (!this.state.hasMore) return this.state

    this.setLoading(true)

    try {
      const response = await fetchNoticias(
        this.state.pagina,
        15
      )

      const { data } = response
      if (!data || data.length === 0) {
        this.state.hasMore = false
        return this.state
      }

      // Mescla novos itens com os existentes (removendo duplicatas por id)
      const existentes = new Map(this.state.dados.map(n => [n.id, n]))
      const novos = data.map((n: Noticia) => existentes.has(n.id) ? existentes.get(n.id)! : { ...n, id: n.id })

      this.state.dados = [...existentes.values(), ...novos.filter(n => !existentes.has(n.id))]
      this.state.pagina += 1
      this.state.hasMore = data.length === 15 // assume limite=15, tem mais se retornou 15

      return this.state
    } catch (err) {
      console.error('Erro ao carregar feed:', err)
      this.state.error = err instanceof Error ? err.message : 'Erro desconhecido'
      this.state.hasMore = false
      return this.state
    } finally {
      this.setLoading(false)
    }
  }

  private setLoading(loading: boolean) {
    this.state.loading = loading
  }

  async refresh(
    categoria?: string,
    busca?: string
  ): Promise<EstadoFeed> {
    this.state = { ...INITIAL_STATE }
    return this.loadMore(categoria, busca)
  }

  async loadPartials(): Promise<Noticia[]> {
    try {
      const response = await fetchSecaParciais()
      return response.data || []
    } catch (err) {
      console.error('Erro ao carregar notícias parciais:', err)
      return []
    }
  }

  async checkHealth(): Promise<{ status: string; db: string; ultimaColeta?: string }> {
    return fetchHealth()
  }
}

export const feedService = new FeedService()
export default FeedService