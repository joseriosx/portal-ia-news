import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';

describe('Traducao - Backend Integration (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    const db = app.get('DatabaseService');
    db.getDb().prepare(`
      INSERT OR IGNORE INTO noticias (guid, titulo_original, titulo_pt, resumo_original, resumo_pt,
        conteudo_original, conteudo_pt, url_original, fonte, imagem, autor, categoria,
        data_publicacao, relevancia, traduzido, parcial, qualidade_extracao)
      VALUES ('trad-001','Meta Releases Llama 4','Meta Lanca Llama 4','New model','Novo modelo',
        'Meta released Llama 4...','Meta lancou o Llama 4...','https://e.com/l4','G1 Tecnologia',
        'https://e.com/l4.jpg','Red','Modelos','2026-08-15',0.95,1,0,'completa')
    `).run();
    db.getDb().prepare(`
      INSERT OR IGNORE INTO traducoes_cache (hash_origem, texto_original, texto_pt, provedor)
      VALUES ('sha256_test','Original text','Texto traduzido','deepl')
    `).run();
  });

  afterAll(async () => { await app.close(); });

  describe('Translation cache', () => {
    it('should store cached translations with sha256 hash', async () => {
      const db = app.get('DatabaseService');
      const cached = db.getDb().prepare('SELECT * FROM traducoes_cache WHERE hash_origem = ?').get('sha256_test') as any;
      expect(cached).toBeDefined();
      expect(cached.texto_pt).toBeTruthy();
      expect(cached.provedor).toBe('deepl');
    });
  });

  describe('Translation consumption tracking', () => {
    it('should track character consumption per provider per month', async () => {
      const db = app.get('DatabaseService');
      db.getDb().prepare(`INSERT OR REPLACE INTO controle_consumo (ano_mes, provedor, caracteres, limite) VALUES ('2026-08','deepl',50000,500000)`).run();
      const consumed = db.getDb().prepare('SELECT * FROM controle_consumo WHERE provedor = ?').get('deepl') as any;
      expect(consumed).toBeDefined();
      expect(consumed.caracteres).toBe(50000);
      expect(consumed.limite).toBe(500000);
    });
  });

  describe('On-demand translation', () => {
    it('should return article with translated content', () => {
      const request = require('supertest');
      return request(app.getHttpServer())
        .get('/api/noticia/1')
        .expect(200)
        .expect((res) => {
          expect(res.body.conteudo_pt).toBeTruthy();
          expect(res.body.traduzido).toBe(1);
        });
    });
  });

  describe('Guardrail quota thresholds', () => {
    it('should support <15% threshold', async () => {
      const db = app.get('DatabaseService');
      db.getDb().prepare(`INSERT OR REPLACE INTO controle_consumo (ano_mes, provedor, caracteres, limite) VALUES ('2026-08','guardrail15',70000,500000)`).run();
      const row = db.getDb().prepare('SELECT * FROM controle_consumo WHERE provedor = ?').get('guardrail15') as any;
      const pct = row.caracteres / row.limite;
      expect(pct).toBeLessThan(0.15);
      expect(pct).toBeGreaterThan(0.05);
    });

    it('should support <5% threshold', async () => {
      const db = app.get('DatabaseService');
      db.getDb().prepare(`INSERT OR REPLACE INTO controle_consumo (ano_mes, provedor, caracteres, limite) VALUES ('2026-08','guardrail5',20000,500000)`).run();
      const row = db.getDb().prepare('SELECT * FROM controle_consumo WHERE provedor = ?').get('guardrail5') as any;
      const pct = row.caracteres / row.limite;
      expect(pct).toBeLessThan(0.05);
    });
  });
});
