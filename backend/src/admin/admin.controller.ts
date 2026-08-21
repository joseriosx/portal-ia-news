/**
 * AdminController — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * GET /api/admin/stats — Estatísticas do sistema (Basic Auth)
 * GET /api/admin/cota — Consumo DeepL detalhado (Basic Auth)
 * POST /api/admin/limpar — Limpeza manual de notícias antigas (Basic Auth)
 */

import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { BasicAuthGuard } from '../auth/service';
import { NoticiasService } from '../noticias/noticias.service';
import { NewsService } from '../news/services/news.service';

@Controller('api/admin')
@UseGuards(BasicAuthGuard)
export class AdminController {
  constructor(
    private readonly noticiasService: NoticiasService,
    private readonly newsService: NewsService,
  ) {}

  /**
   * GET /api/admin/stats — Estatísticas do sistema
   */
  @Get('stats')
  getStats() {
    return this.noticiasService.getStats();
  }

  /**
   * GET /api/admin/cota — Consumo DeepL detalhado
   */
  @Get('cota')
  async getConsumoCota() {
    return this.newsService.getConsumoCota();
  }

  /**
   * POST /api/admin/limpar — Limpeza manual
   */
  @Post('limpar')
  async limparBanco() {
    const removidos = await this.newsService.limparBanco();
    return {
      removidos,
      mensagem: `${removidos} notícias antigas removidas`,
    };
  }
}
