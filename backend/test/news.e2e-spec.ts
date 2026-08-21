import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';

describe('Noticias API (e2e)', () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    await app.init();

    db = app.get(DatabaseService);

    // Seed test data using the service's run() method
    const SQL = 'INSERT OR IGNORE INTO noticias (guid, titulo_original, titulo_pt, resumo_original, resumo_pt, conteudo_original, conteudo_pt, url_original, fonte, imagem, autor, categoria, data_publicacao, relevancia, traduzido, parcial, qualidade_extracao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
    db.run(SQL, ['test-guid-001','OpenAI Releases GPT-5','OpenAI Lanca GPT-5','Major AI model update','Grande atualizacao de modelo de IA','Full article content here...','Conteudo completo do artigo aqui...','https://example.com/gpt5','G1 Tecnologia','https://example.com/gpt5.jpg','Redacao','Modelos','2026-08-15T10:00:00Z',0.95,1,0,'completa']);
    db.run(SQL, ['test-guid-002','New Robot Walks Like Human','Novo Robo Anda Como Humano','Boston Dynamics demo','Demo da Boston Dynamics','Robot article...','Artigo sobre robos...','https://example.com/robot','Google News','https://example.com/robot.jpg','Tech Reporter','Hardware','2026-08-14T08:00:00Z',0.8,1,0,'completa']);
    db.run(SQL, ['test-guid-003-partial','AI Regulation in EU','Regulamentacao de IA na UE','EU passes new AI act','UE aprova nova lei de IA','','','https://example.com/eu-ai','G1 Tecnologia','','EU Correspondent','Regulamentacao','2026-08-13T12:00:00Z',0.7,0,1,'parcial']);
  });

  afterAll(async () => { await app.close(); });

  describe('GET /api/noticias', () => {
    it('should return paginated news with default page=1 and limite=15', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('dados');
          expect(res.body).toHaveProperty('paginacao');
          expect(Array.isArray(res.body.dados)).toBe(true);
          expect(res.body.paginacao.pagina_atual).toBe(1);
          expect(res.body.paginacao.itens_por_pagina).toBe(15);
          expect(res.body.paginacao.total_itens).toBeGreaterThanOrEqual(3);
        });
    });

    it('should respect custom page and limite params', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias?page=1&limite=2')
        .expect(200)
        .expect((res) => {
          expect(res.body.dados.length).toBeLessThanOrEqual(2);
          expect(res.body.paginacao.itens_por_pagina).toBe(2);
          expect(res.body.paginacao.pagina_atual).toBe(1);
        });
    });

    it('should return second page correctly', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias?page=2&limite=2')
        .expect(200)
        .expect((res) => {
          expect(res.body.paginacao.pagina_atual).toBe(2);
          expect(Array.isArray(res.body.dados)).toBe(true);
        });
    });

    it('should return empty array for out-of-range page', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias?page=100&limite=15')
        .expect(200)
        .expect((res) => {
          expect(res.body.dados).toEqual([]);
        });
    });

    it('should include required fields in each news item', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias?limite=1')
        .expect(200)
        .expect((res) => {
          const noticia = res.body.dados[0];
          expect(noticia).toHaveProperty('id');
          expect(noticia).toHaveProperty('titulo');
          expect(noticia).toHaveProperty('resumo');
          expect(noticia).toHaveProperty('fonte');
          expect(noticia).toHaveProperty('categoria');
          expect(noticia).toHaveProperty('relevancia');
        });
    });

    it('should NOT expose conteudo in list endpoint', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias?limite=1')
        .expect(200)
        .expect((res) => {
          const noticia = res.body.dados[0];
          expect(noticia).not.toHaveProperty('conteudo_original');
          expect(noticia).not.toHaveProperty('conteudo_pt');
        });
    });
  });

  describe('GET /api/noticia/:id', () => {
    it('should return full news article with conteudo_pt', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticia/1')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('id', 1);
          expect(res.body).toHaveProperty('titulo_original');
          expect(res.body).toHaveProperty('titulo_pt');
          expect(res.body).toHaveProperty('conteudo_pt');
          expect(res.body).toHaveProperty('url_original');
          expect(res.body).toHaveProperty('fonte');
          expect(res.body).toHaveProperty('imagem');
        });
    });

    it('should return 404 for non-existent id', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticia/99999')
        .expect(404);
    });

    it('should return 400 for invalid id', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticia/abc')
        .expect(400);
    });
  });

  describe('GET /secao/parciais', () => {
    it('should return parciais section news', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/secao/parciais')
        .expect(200)
        .expect((res) => {
          expect(Array.isArray(res.body)).toBe(true);
          expect(res.body.length).toBeGreaterThanOrEqual(1);
          const partial = res.body.find((n) => n.titulo && n.titulo.includes('Regulamentacao'));
          expect(partial).toBeDefined();
        });
    });

    it('should not return full articles in parciais', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/secao/parciais')
        .expect(200)
        .expect((res) => {
          if (res.body.length > 0) {
            const item = res.body[0];
            expect(item).toHaveProperty('titulo');
            expect(item).toHaveProperty('resumo');
            expect(item).not.toHaveProperty('conteudo_original');
          }
        });
    });
  });

  describe('GET /api/health', () => {
    it('should return health status ok', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/health')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('status', 'ok');
          expect(res.body).toHaveProperty('banco', 'conectado');
          expect(res.body).toHaveProperty('timestamp');
        });
    });
  });

  describe('GET /api/admin/stats', () => {
    it('should return 401 without auth header', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .expect(401);
    });

    it('should return 401 with wrong credentials', () => {
      const request = require('supertest');
      const auth = Buffer.from('admin:wrongpassword').toString('base64');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .set('Authorization', 'Basic ' + auth)
        .expect(401);
    });

    it('should return stats with valid Basic Auth', () => {
      const request = require('supertest');
      const auth = Buffer.from('admin:admin123').toString('base64');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .set('Authorization', 'Basic ' + auth)
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('total_noticias');
          expect(res.body).toHaveProperty('por_categoria');
          expect(res.body).toHaveProperty('por_fonte');
          expect(typeof res.body.total_noticias).toBe('number');
          expect(Array.isArray(res.body.por_categoria)).toBe(true);
          expect(Array.isArray(res.body.por_fonte)).toBe(true);
        });
    });

    it('should return correct total count', () => {
      const request = require('supertest');
      const auth = Buffer.from('admin:admin123').toString('base64');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .set('Authorization', 'Basic ' + auth)
        .expect(200)
        .expect((res) => {
          expect(res.body.total_noticias).toBeGreaterThanOrEqual(3);
        });
    });

    it('should group by categoria', () => {
      const request = require('supertest');
      const auth = Buffer.from('admin:admin123').toString('base64');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .set('Authorization', 'Basic ' + auth)
        .expect(200)
        .expect((res) => {
          const cats = res.body.por_categoria.map((c) => c.categoria);
          expect(cats).toContain('Modelos');
          expect(cats).toContain('Hardware');
          expect(cats).toContain('Regulamentacao');
        });
    });
  });
});
