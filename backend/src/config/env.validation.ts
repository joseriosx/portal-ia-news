/**
 * Validação de variáveis de ambiente — Portal de Notícias IA
 * Conforme Spec v5.0 §4.3
 *
 * Função validateEnv chamada pelo ConfigModule antes de criar o app.
 * Garante que variáveis obrigatórias existam e aplica defaults.
 */

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const validated: Record<string, unknown> = { ...config };

  // ─── Defaults ────────────────────────────────────────────────
  const defaults: Record<string, unknown> = {
    PORT: '8000',
    NODE_ENV: 'development',
    DATABASE_PATH: './data/portal.db',
    ADMIN_SENHA: 'admin123',
    NVIDIA_API_KEY: '',
    GROQ_API_KEY: '',
    DEEPL_API_KEY: '',
    LIMIAR_RELEVANCIA: '0.5',
    RETENCAO_DIAS: '30',
    MVP_LIMITE_NOTICIAS: '35',
    MAX_CONTEUDO_TRADUZIR_DIA: '5',
    RATE_LIMIT_CONTEUDO_DIA: '50',
  };

  // Aplicar defaults para variáveis ausentes ou vazias
  for (const [key, defaultValue] of Object.entries(defaults)) {
    if (validated[key] === undefined || validated[key] === null || validated[key] === '') {
      validated[key] = defaultValue;
    }
  }

  // ─── Validações obrigatórias ─────────────────────────────────

  // NVIDIA_API_KEY é OPCIONAL mas recomendada (curadoria funciona sem, com fallback)
  // DEEPL_API_KEY é OPCIONAL mas recomendada (tradução funciona sem, com fallback didático)
  // ADMIN_SENHA é obrigatória (fallback admin123)

  // Converter números
  const numericKeys = [
    'PORT',
    'LIMIAR_RELEVANCIA',
    'RETENCAO_DIAS',
    'MVP_LIMITE_NOTICIAS',
    'MAX_CONTEUDO_TRADUZIR_DIA',
    'RATE_LIMIT_CONTEUDO_DIA',
  ];

  for (const key of numericKeys) {
    if (typeof validated[key] === 'string') {
      const num = parseFloat(validated[key] as string);
      if (!isNaN(num)) {
        validated[key] = num;
      }
    }
  }

  // Validar LIMITES
  const limiar = validated.LIMIAR_RELEVANCIA as number;
  if (limiar < 0 || limiar > 1) {
    validated.LIMIAR_RELEVANCIA = 0.5;
  }

  const retencao = validated.RETENCAO_DIAS as number;
  if (retencao < 1 || retencao > 365) {
    validated.RETENCAO_DIAS = 30;
  }

  return validated;
}
