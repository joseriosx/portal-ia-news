/**
 * HealthModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * GET /api/health — Status do banco + última coleta
 */

import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { NoticiasModule } from '../noticias/noticias.module';
import { NewsModule } from '../news/news.module';

@Module({
  imports: [NoticiasModule, NewsModule],
  controllers: [HealthController],
})
export class HealthModule {}
