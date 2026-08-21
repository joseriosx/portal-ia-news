import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import * as path from 'path';
import * as fs from 'fs';

/**
 * DatabaseService — SQLite via sql.js (WASM puro, sem compilação nativa)
 * Conforme Spec v5.0 §4.2: SQLite (WAL) no MVP
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private db!: Database;
  private SQL!: SqlJsStatic;
  private dbPath!: string;
  private saveInterval!: ReturnType<typeof setInterval>;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    this.dbPath = this.configService.get<string>(
      'DATABASE_PATH',
      './data/portal.db',
    );

    // Criar diretório do banco se não existir
    const dbDir = path.dirname(this.dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    // Inicializar sql.js (WASM)
    this.SQL = await initSqlJs();

    // Carregar banco existente ou criar novo
    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new this.SQL.Database(fileBuffer);
      this.logger.log(`📦 Banco carregado: ${this.dbPath}`);
    } else {
      this.db = new this.SQL.Database();
      this.logger.log(`📦 Banco novo criado: ${this.dbPath}`);
    }

    // Habilitar WAL mode
    this.db.run('PRAGMA journal_mode = WAL');
    this.db.run('PRAGMA foreign_keys = ON');

    this.criarTabelas();
    this.criarIndices();

    // Auto-save a cada 5 segundos
    // AUTO-SAVE REMOVIDO: estava sobrescrevendo o banco a cada 5s,
    // apagando as noticias inseridas pelos agents Python.
    // Agora o banco so e salvo apos INSERT/UPDATE/DELETE do proprio backend.
    // this.saveInterval = setInterval(() => this.salvarBanco(), 5000);

    // Salvar no shutdown
    process.on('SIGTERM', () => this.salvarBanco());
    process.on('SIGINT', () => this.salvarBanco());

    this.logger.log('📋 Tabelas criadas/verificadas');
    this.logger.log('🔍 Índices criados/verificados');
  }

  onModuleDestroy() {
    if (this.saveInterval) {
      clearInterval(this.saveInterval);
    }
    this.salvarBanco();
    if (this.db) {
      this.db.close();
    }
    this.logger.log('📦 Banco desconectado');
  }

  getDatabase(): Database {
    // Recarregar antes de retornar para ver dados dos agents
    this.recarregarBanco();
    return this.db;
  }

  /**
   * Salvar banco em disco
   */
  salvarBanco() {
    if (!this.db) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(this.dbPath, buffer);
  }

  /**
   * Recarregar banco do disco (sincroniza com escritas externas, ex: agent Python)
   */
  private recarregarBanco() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const stats = fs.statSync(this.dbPath);
        const buffer = fs.readFileSync(this.dbPath);
        this.db = new this.SQL.Database(buffer);
        const count = this.db.exec('SELECT COUNT(*) as total FROM noticias');
        const total = count[0]?.values[0]?.[0] || 0;
        console.log(`[DEBUG] recarregarBanco: arquivo=${this.dbPath}, tamanho=${stats.size}bytes, noticias=${total}`);
      } else {
        console.log(`[DEBUG] recarregarBanco: arquivo NAO EXISTE em ${this.dbPath}`);
      }
    } catch (e) {
      this.logger.error('Erro ao recarregar banco: ' + e);
      console.log(`[DEBUG] recarregarBanco ERRO: ${e}`);
    }
  }

  private criarTabelas() {
    // Tabela de notícias - conforme Spec v5.0 §4.2
    this.db.run(`
      CREATE TABLE IF NOT EXISTS noticias (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guid TEXT UNIQUE NOT NULL,
        titulo_original TEXT NOT NULL,
        titulo_pt TEXT,
        resumo_original TEXT,
        resumo_pt TEXT,
        conteudo_original TEXT,
        conteudo_pt TEXT,
        url_original TEXT NOT NULL,
        fonte TEXT NOT NULL,
        imagem TEXT,
        autor TEXT,
        categoria TEXT,
        data_publicacao TEXT,
        data_coleta TEXT NOT NULL DEFAULT (datetime('now')),
        relevancia REAL DEFAULT 0,
        traduzido INTEGER DEFAULT 0,
        parcial INTEGER DEFAULT 0,
        qualidade_extracao REAL DEFAULT 0,
        razao TEXT,
        data_criacao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Tabela de cache de traduções - conforme Spec v5.0 §4.2
    this.db.run(`
      CREATE TABLE IF NOT EXISTS traducoes_cache (
        hash_origem TEXT PRIMARY KEY,
        texto_original TEXT NOT NULL,
        texto_pt TEXT NOT NULL,
        provedor TEXT NOT NULL,
        data TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    // Tabela de controle de consumo DeepL - conforme Spec v5.0 §4.2
    this.db.run(`
      CREATE TABLE IF NOT EXISTS controle_consumo (
        ano_mes TEXT NOT NULL,
        provedor TEXT NOT NULL,
        caracteres INTEGER DEFAULT 0,
        limite INTEGER DEFAULT 0,
        PRIMARY KEY (ano_mes, provedor)
      )
    `);
  }

  private criarIndices() {
    this.db.run(
      'CREATE INDEX IF NOT EXISTS idx_categoria ON noticias(categoria)',
    );
    this.db.run(
      'CREATE INDEX IF NOT EXISTS idx_data_coleta ON noticias(data_coleta)',
    );
    this.db.run('CREATE INDEX IF NOT EXISTS idx_guid ON noticias(guid)');
    this.db.run(
      'CREATE INDEX IF NOT EXISTS idx_url_original ON noticias(url_original)',
    );
  }

  /**
   * Executar query que retorna múltiplas linhas
   */
  queryAll(sql: string, params: unknown[] = []): Record<string, unknown>[] {
    this.recarregarBanco();
    const stmt = this.db.prepare(sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: Record<string, unknown>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  /**
   * Executar query que retorna uma linha
   */
  queryOne(
    sql: string,
    params: unknown[] = [],
  ): Record<string, unknown> | null {
    this.recarregarBanco();
    const stmt = this.db.prepare(sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    let result: Record<string, unknown> | null = null;
    if (stmt.step()) {
      result = stmt.getAsObject();
    }
    stmt.free();
    return result;
  }

  /**
   * Executar INSERT/UPDATE/DELETE
   */
  run(sql: string, params: unknown[] = []): void {
    this.db.run(sql, params);
    // Salvar apos escrita para persistir mudancas do backend
    this.salvarBanco();
  }
}
