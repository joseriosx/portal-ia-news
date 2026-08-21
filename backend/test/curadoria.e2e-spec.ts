import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';

describe('Curadoria - Backend Integration (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    const db = app.get('DatabaseService');
    const noticias = [
      {
        guid: 'curadoria-001', titulo_original: 'Claude 5 Released', titulo_pt: 'Claude 5 Lancado',
        resumo_original: 'Next gen AI', resumo_pt: 'Proxima geracao de IA',
        conteudo_original: 'Content about Claude 5...', conteudo_pt: 'Conteudo sobre Claude 5...',
        url_original: 'https://example.com/claude5', fonte: 'G1 Tecnologia',
        imagem: 'https://example.com/claude5.jpg', autor: 'Redacao', categoria: 'Modelos',
        data_publicacao: '2026-08-15T10:00:00Z', relevancia: 0.98, traduzido: 1, parcial: 0,
        qualidade_extracao: 'completa',
      },
      {
        guid: 'curadoria-002', titulo_original: 'Open Source LLM Beats GPT-4', titulo_pt: 'LLM Open Source Supera GPT-4',
        resumo_original: 'Benchmark surprise', resumo_pt: 'Benchmark surpreendente',
        conteudo_original: 'Content about OSS LLM...', conteudo_pt: 'Conteudo sobre LLM OSS...',
        url_original: 'https://example.com/oss', fonte: 'Google News',
        imagem: 'https://example.com/oss.jpg', autor: 'Researcher', categoria: 'Open Source',
        data_publicacao: '2026-08-14T14:00:00Z', relevancia: 0.92, traduzido: 1, parcial: 0,
        qualidade_extracao: 'completa',
      },
    ];
    for (const n of noticias) {
      db.getDb().prepare(`
        INSERT OR IGNORE INTO noticias (guid, titulo_original, titulo_pt, resumo_original, resumo_pt,
          conteudo_original, conteudo_pt, url_original, fonte, imagem, autor, categoria,
          data_publicacao, relevancia, traduzido, parcial, qualidade_extracao)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(n.guid, n.titulo_original, n.titulo_pt, n.resumo_original, n.resumo_pt,
        n.conteudo_original, n.conteudo_pt, n.url_original, n.fonte, n.imagem,
        n.autor, n.categoria, n.data_publicacao, n.relevancia, n.traduzido, n.parcial, n.qualidade_extracao);
    }
  });

  afterAll(async () => { await app.close(); });

  describe('Curadoria data model', () => {
    it('should have relevancia field in 0-1 range per Spec 3.3', async () => {
      const db = app.get('DatabaseService');
      const res = db.getDb().prepare('SELECT relevancia FROM noticias WHERE guid = ?').get('curadoria-001') as any;
      expect(res).toBeDefined();
      expect(res.relevancia).toBeGreaterThanOrEqual(0);
      expect(res.relevancia).toBeLessThanOrEqual(1);
    });

    it('should have valid categoria from the 8 Spec categories', async () => {
      const validCats = ['Modelos','Produtos','Negocios','Pesquisa','Regulamentacao','Hardware','Open Source','Startups'];
      const db = app.get('DatabaseService');
      const res = db.getDb().prepare('SELECT DISTINCT categoria FROM noticias').all() as any[];
      for (const row of res) { expect(validCats).toContain(row.categoria); }
    });
  });

  describe('Curadoria in feed', () => {
    it('should list articles with curadoria data in feed', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticias')
        .expect(200)
        .expect((res) => {
          expect(res.body.noticias.length).toBeGreaterThanOrEqual(2);
          for (const n of res.body.noticias) { expect(typeof n.relevancia).toBe('number'); }
        });
    });
  });

  describe('Curadoria categories in admin stats', () => {
    it('should show category distribution from curadoria', async () => {
      const request = require('supertest');
      const auth = Buffer.from('admin:admin123').toString('base64');
      return request(app.getHttpServer())
        .get('/api/admin/stats')
        .set('Authorization', 'Basic ' + auth)
        .expect(200)
        .expect((res) => {
          const cats = res.body.byCategoria.map((c) => c.categoria);
          expect(cats).toContain('Modelos');
          expect(cats).toContain('Open Source');
        });
    });
  });
});
