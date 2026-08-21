/**
 * ConfigService centralizado — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Exporta constantes derivadas de .env com validação em startup.
 * Todas as dependências do pipeline (chaves, limites, guardrails)
 * ficam acessíveis via este módulo.
 */

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

@Injectable()
export class AppConfig implements OnModuleInit {
  private readonly logger = new Logger(AppConfig.name);

  // ─── API Keys ────────────────────────────────────────────────
  nvidiaApiKey = '';
  deeplApiKey = '';
  adminSenha = 'admin123';

  // ─── Pipeline de Coleta ──────────────────────────────────────
  limiarRelevancia = 0.5;
  retencaoDias = 30;
  mvpLimiteNoticias = 35;

  // ─── DeepL Guardrails ────────────────────────────────────────
  maxConteudoTraduzirDia = 5;
  rateLimitConteudoDia = 50;

  // ─── Banco ───────────────────────────────────────────────────
  databasePath = './data/portal.db';

  onModuleInit(): void {
    // --- Ler variáveis do process.env (carregadas pelo @nestjs/config) ---
    this.nvidiaApiKey = process.env.NVIDIA_API_KEY || '';
    this.deeplApiKey = process.env.DEEPL_API_KEY || '';
    this.adminSenha = process.env.ADMIN_SENHA || 'admin123';

    this.limiarRelevancia = parseFloat(
      process.env.LIMIAR_RELEVANCIA || '0.5',
    );
    this.retencaoDias = parseInt(process.env.RETENCAO_DIAS || '30', 10);
    this.mvpLimiteNoticias = parseInt(
      process.env.MVP_LIMITE_NOTICIAS || '35',
      10,
    );
    this.maxConteudoTraduzirDia = parseInt(
      process.env.MAX_CONTEUDO_TRADUZIR_DIA || '5',
      10,
    );
    this.rateLimitConteudoDia = parseInt(
      process.env.RATE_LIMIT_CONTEUDO_DIA || '50',
      10,
    );
    this.databasePath = process.env.DATABASE_PATH || './data/portal.db';

    // --- Validações ---
    if (!this.nvidiaApiKey) {
      this.logger.warn(
        'NVIDIA_API_KEY ausente — agente de curadoria via NVIDIA NIM indisponível',
      );
    }
    if (!this.deeplApiKey) {
      this.logger.warn(
        'DEEPL_API_KEY ausente — tradução via DeepL indisponível (fallback didático)',
      );
    }

    this.logger.log(
      `Config OK  limiar=${this.limiarRelevancia}  ` +
        `retenção=${this.retencaoDias}d  ` +
        `limite_noticias=${this.mvpLimiteNoticias}/dia  ` +
        `deepl=${this.deeplApiKey ? 'configurado' : 'AUSENTE'}  ` +
        `nvidia=${this.nvidiaApiKey ? 'configurado' : 'AUSENTE'}`,
    );
  }
}
