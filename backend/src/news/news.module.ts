/**
 * NewsModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Módulo que encapsula o NewsService (pipeline completo).
 * Exportado para uso por NoticiasModule, AdminModule e HealthModule.
 */

import { Module } from '@nestjs/common';
import { NewsService } from './services/news.service';

// Importando o AppConfig do caminho correto
import { AppConfig } from '../config/service'; 

@Module({
  // Como Database e Config já são globais, não precisamos colocá-los no imports!
  providers: [
    NewsService, 
    AppConfig // <-- AppConfig injetado aqui para o NewsService poder usar!
  ],
  exports: [NewsService],
})
export class NewsModule {}