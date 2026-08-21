/**
 * AdminModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Módulo admin com rotas protegidas por Basic Auth.
 * Stats por categoria/fonte/dia + consumo DeepL.
 */

import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AuthModule } from '../auth/service';
import { NoticiasModule } from '../noticias/noticias.module';
import { NewsModule } from '../news/news.module';

@Module({
  imports: [NoticiasModule, NewsModule, AuthModule],
  controllers: [AdminController],
})
export class AdminModule {}
