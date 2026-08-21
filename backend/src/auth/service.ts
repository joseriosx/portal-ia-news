/**
 * AuthModule — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1
 *
 * Basic Auth para proteger rotas admin (/api/admin/stats).
 * Valida Authorization: Basic <base64(username:password)>
 * onde password deve ser ADMIN_SENHA do .env.
 */

import {
  Module,
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

// ─── Guard ─────────────────────────────────────────────────────

@Injectable()
export class BasicAuthGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Basic ')) {
      throw new UnauthorizedException(
        'Credenciais não fornecidas. Envie Authorization: Basic <base64(user:senha)>',
      );
    }

    const base64Credentials = authHeader.split(' ')[1];
    if (!base64Credentials) {
      throw new UnauthorizedException('Formato de Authorization inválido');
    }

    let decoded: string;
    try {
      decoded = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    } catch {
      throw new UnauthorizedException('Base64 inválido');
    }

    const colonIndex = decoded.indexOf(':');
    if (colonIndex === -1) {
      throw new UnauthorizedException(
        'Formato inválido. Esperado: username:password',
      );
    }

    const password = decoded.substring(colonIndex + 1);

    const adminSenha = this.configService.get<string>(
      'ADMIN_SENHA',
      'admin123',
    );

    // Username é ignorado — apenas a senha importa (conforme Spec)
    if (password !== adminSenha) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    return true;
  }
}

// ─── Module ────────────────────────────────────────────────────

@Module({
  providers: [BasicAuthGuard],
  exports: [BasicAuthGuard],
})
export class AuthModule {}
