/**
 * Main bootstrap — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * - CORS habilitado para frontend Next.js (porta 3001)
 * - Body parsers habilitados (NestJS Express adapter — default)
 * - Porta 8000 (configurável via env PORT)
 */

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  // ─── CORS ──────────────────────────────────────────────────
  // Frontend Next.js roda em porta 3001 (host) / 3000 (container)
  app.enableCors({
    origin: [
      'http://localhost:3001',   // Frontend Next.js (host machine)
      'http://localhost:3000',   // Frontend Next.js (dentro do container)
      'http://127.0.0.1:3001',
      'http://127.0.0.1:3000',
      'http://frontend:3000',    // Comunicação inter-Docker
    ],
    methods: ['GET', 'POST', 'OPTIONS'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // ─── Body Parsers ──────────────────────────────────────────
  // @nestjs/platform-express já configura JSON + urlencoded por padrão
  // Limites aumentados para aceitar conteúdo de notícias (até 10MB)

  // ─── Global Prefix ─────────────────────────────────────────
  // Rotas já estão definidas com prefixo /api nos controllers

  // ─── Porta ─────────────────────────────────────────────────
  const port = parseInt(process.env.PORT || '8000', 10);

  await app.listen(port);
  console.log(`🚀 Portal IA News Backend rodando em http://localhost:${port}`);
  console.log(`📋 Health: http://localhost:${port}/api/health`);
  console.log(`📰 Feed:   http://localhost:${port}/api/noticias`);
  console.log(`🔒 Admin:  http://localhost:${port}/api/admin/stats`);
}

bootstrap();
