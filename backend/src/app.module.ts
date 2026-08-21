/**
 * AppModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Módulo raiz que orquestra:
 * - ConfigModule (variáveis de ambiente + validação)
 * - DatabaseModule (SQLite via sql.js, global)
 * - AuthModule (Basic Auth guard)
 * - NewsModule (pipeline de coleta/curadoria/tradução)
 * - NoticiasModule (controller + service de queries)
 * - AdminModule (rotas admin protegidas)
 * - HealthModule (health check)
 */

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/service';
import { NewsModule } from './news/news.module';
import { NoticiasModule } from './noticias/noticias.module';
import { HealthModule } from './health/health.module';
import { AdminModule } from './admin/admin.module';
import { AppConfig } from './config/service';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    // ConfigModule — lê .env, valida, disponibiliza ConfigService global
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: ['.env', '../.env'],
    }),

    // SQLite — global via @Global() no DatabaseModule
    DatabaseModule,

    // Auth — BasicAuthGuard
    AuthModule,

    // News — pipeline principal (coleta, curadoria, tradução)
    NewsModule,

    // Noticias — controller de queries (feed, paginação, notícia completa)
    NoticiasModule,

    // Health — /api/health
    HealthModule,

    // Admin — /api/admin/stats (Basic Auth)
    AdminModule,
  ],
  providers: [AppConfig],
  exports: [AppConfig],
})
export class AppModule {}
