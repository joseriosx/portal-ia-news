/**
 * DEPRECATED — Guard movido para src/auth/service.ts (AuthModule)
 * Mantido apenas para referência histórica.
 *
 * O BasicAuthGuard canônico agora está em:
 *   import { BasicAuthGuard } from '../auth/service';
 *
 * Conforme Spec v5.0 §4.1
 */

// Re-export para compatibilidade (imports legados)
export { BasicAuthGuard } from '../auth/service';
