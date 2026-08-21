/**
 * NoticiasController — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * Rotas públicas de leitura + pipeline sob demanda (autenticado).
 */

import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Req,
  Body,
  ParseIntPipe,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { NoticiasService } from './noticias.service';
import { BasicAuthGuard } from '../auth/service';
import { NoticiaResumo } from '../news/services/news.service';

@Controller()
export class NoticiasController {
  constructor(private readonly noticiasService: NoticiasService) {}

  // ─── Rotas públicas (leitura) ──────────────────────────────

  /**
   * GET / — Feed gaveta página 1
   */
  @Get()
  getFeed(): NoticiaResumo[] {
    return this.noticiasService.getFeed();
  }

  /**
   * GET /api/noticias?page=1&limite=15 — Feed paginado
   */
  @Get('api/noticias')
  getFeedPaginado(
    @Query('page') page?: string,
    @Query('limite') limite?: string,
  ) {
    const pagina = parseInt(page || '1', 10);
    const itensPorPagina = parseInt(limite || '15', 10);
    return this.noticiasService.getFeedPaginado(pagina, itensPorPagina);
  }

  /**
   * GET /api/noticia/:id — Notícia completa
   */
  @Get('api/noticia/:id')
  getNoticiaCompleta(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const noticia = this.noticiasService.getNoticiaCompleta(id, ip);
    if (!noticia) {
      throw new NotFoundException(`Notícia com id ${id} não encontrada`);
    }
    return noticia;
  }

  /**
   * GET /secao/parciais — Seção de notícias parciais
   */
  @Get('secao/parciais')
  getSecaoParciais(): NoticiaResumo[] {
    return this.noticiasService.getSecaoParciais();
  }

  /**
   * GET /noticia/:id — Fallback para SSR (frontend Next.js cuida do rendering)
   */
  @Get('noticia/:id')
  getNoticiaRenderizada(@Param('id', ParseIntPipe) id: number) {
    return {
      mensagem: 'Use o frontend Next.js para renderização SSR',
      url_frontend: `/noticia/${id}`,
    };
  }

  // ─── Rotas autenticadas (pipeline sob demanda) ──────────────

  /**
   * POST /api/pipeline/coleta — Executa coleta de notícias
   */
  @Post('api/pipeline/coleta')
  @UseGuards(BasicAuthGuard)
  async executarColeta() {
    return this.noticiasService.coletarNoticias();
  }

  /**
   * POST /api/pipeline/curadoria — Executa curadoria das notícias coletadas
   */
  @Post('api/pipeline/curadoria')
  @UseGuards(BasicAuthGuard)
  async executarCuradoria() {
    return this.noticiasService.curadoria();
  }

  /**
   * POST /api/pipeline/traduzir/:id — Traduz um campo específico da notícia
   * Body: { tipo: 'titulo' | 'resumo' | 'conteudo' }
   */
  @Post('api/pipeline/traduzir/:id')
  @UseGuards(BasicAuthGuard)
  async traduzirNoticia(
    @Param('id', ParseIntPipe) id: number,
    @Body('tipo') tipo: 'titulo' | 'resumo' | 'conteudo',
  ) {
    if (!tipo || !['titulo', 'resumo', 'conteudo'].includes(tipo)) {
      return { erro: 'tipo inválido. Use: titulo, resumo ou conteudo' };
    }
    const resultado = await this.noticiasService.traduzirNoticia(id, tipo);
    if (!resultado) {
      return { mensagem: 'Tradução não realizada (campo vazio, cota exaurida ou texto em PT)' };
    }
    return { id, tipo, traduzido: true, preview: resultado.substring(0, 200) };
  }

  /**
   * POST /api/pipeline/limpar — Limpa notícias antigas
   */
  @Post('api/pipeline/limpar')
  @UseGuards(BasicAuthGuard)
  async limparBanco() {
    const removidos = await this.noticiasService.limparBanco();
    return { removidos, mensagem: `${removidos} notícias removidas` };
  }

  /**
   * GET /api/pipeline/cota — Status da cota DeepL
   */
  @Get('api/pipeline/cota')
  @UseGuards(BasicAuthGuard)
  async getCota() {
    return this.noticiasService.getConsumoCota();
  }

  /**
   * POST /api/pipeline/full — Executa pipeline completo (coleta → curadoria → tradução P1+P2)
   */
  @Post('api/pipeline/full')
  @UseGuards(BasicAuthGuard)
  async executarPipelineCompleto() {
    const etapas: Record<string, unknown> = {};

    // 1. Coleta
    etapas.coleta = await this.noticiasService.coletarNoticias();

    // 2. Curadoria
    etapas.curadoria = await this.noticiasService.curadoria();

    // 3. Traduzir P1 (títulos) das notícias aprovadas
    const noticias = await this.noticiasService.getFeedPaginado(1, 100);
    let traduzidos = 0;
    for (const n of noticias.dados) {
      if (n.relevancia >= 0.5) {
        try {
          await this.noticiasService.traduzirNoticia(n.id, 'titulo');
          await this.noticiasService.traduzirNoticia(n.id, 'resumo');
          traduzidos++;
        } catch {
          // Continuar mesmo se uma falhar
        }
      }
    }
    etapas.traducao = { traduzidos };

    // 4. Limpeza
    etapas.limpeza = { removidos: await this.noticiasService.limparBanco() };

    return { pipeline: 'completo', etapas };
  }
}
