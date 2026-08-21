import { Controller, Get } from '@nestjs/common';
import { NoticiasService } from '../noticias/noticias.service';

/**
 * Controller de health check
 * Conforme Spec v5.0 S4.1: GET /api/health
 */
@Controller()
export class HealthController {
  constructor(private readonly noticiasService: NoticiasService) {}

  /**
   * GET /api/health - Status do banco e ultima coleta
   */
  @Get('api/health')
  getHealth() {
    const status = this.noticiasService.verificarStatus();

    return {
      status: status.banco === 'conectado' ? 'ok' : 'error',
      banco: status.banco,
      ultima_coleta: status.ultima_coleta,
      total_noticias: status.total_noticias,
      timestamp: new Date().toISOString(),
    };
  }
}
