/**
 * NoticiasService — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * Service de queries de leitura: feed, paginação, notícia completa.
 * Operações de pipeline (coleta, curadoria, tradução) são delegadas ao NewsService.
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service';
import { NewsService, Noticia, NoticiaResumo, PaginacaoResponse } from '../news/services/news.service';

@Injectable()
export class NoticiasService {
  private readonly logger = new Logger(NoticiasService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    private readonly newsService: NewsService,
  ) {}

  // ─── Leitura (queries) ─────────────────────────────────────

  getFeed(): NoticiaResumo[] {
    return this.newsService.getFeed();
  }

  getFeedPaginado(pagina: number = 1, limite: number = 15): PaginacaoResponse {
    return this.newsService.getFeedPaginado(pagina, limite);
  }

  getNoticiaCompleta(id: number, ip?: string): Noticia | null {
    return this.newsService.getNoticiaCompleta(id, ip);
  }

  getSecaoParciais(): NoticiaResumo[] {
    return this.newsService.getSecaoParciais();
  }

  getStats(): Record<string, unknown> {
    return this.newsService.getStats();
  }

  verificarStatus(): {
    banco: string;
    ultima_coleta: string | null;
    total_noticias: number;
  } {
    return this.newsService.verificarStatus();
  }

  // ─── Pipeline (delega ao NewsService) ─────────────────────

  async coletarNoticias() {
    return this.newsService.coletarNoticias();
  }

  async curadoria() {
    return this.newsService.curadoria();
  }

  async traduzirNoticia(id: number, tipo: 'titulo' | 'resumo' | 'conteudo') {
    return this.newsService.traduzirNoticia(id, tipo);
  }

  async limparBanco() {
    return this.newsService.limparBanco();
  }

  async getConsumoCota() {
    return this.newsService.getConsumoCota();
  }
}
