/**
 * NoticiasModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Módulo de queries de leitura: feed, paginação, notícia completa.
 * Usa NewsService (de NewsModule) para operações de pipeline.
 */

import { Module } from '@nestjs/common';
import { NoticiasController } from './noticias.controller';
import { NoticiasService } from './noticias.service';
import { NewsModule } from '../news/news.module';

@Module({
  imports: [NewsModule],
  controllers: [NoticiasController],
  providers: [NoticiasService],
  exports: [NoticiasService],
})
export class NoticiasModule {}
