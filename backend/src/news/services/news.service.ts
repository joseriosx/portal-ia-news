/**
 * NewsService — Portal de Notícias IA
 * Conforme Spec v5.0 §4.1–4.3
 *
 * Service principal do pipeline de notícias:
 *   1. coletarNoticias()  — descoberta via Python agents (subprocess) ou fallback RSS
 *   2. curadoria()        — classificação via NVIDIA NIM / Groq (subprocess ou direto)
 *   3. traduzirNoticia()  — DeepL Free com guardrails de cota, cache sha256
 *   4. limparBanco()      — DELETE notícias > RETENCAO_DIAS
 *   5. getConsumoCota()   — status DeepL (caracteres usados / limite)
 *
 * Integração SQLite via DatabaseService (sql.js).
 */

import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as crypto from 'crypto';
import * as path from 'path';
import { DatabaseService } from '../../database/database.service';
import { AppConfig } from '../../config/service';

const execFileAsync = promisify(execFile);

// ─── Interfaces ────────────────────────────────────────────────

export interface Noticia {
  id: number;
  guid: string;
  titulo_original: string;
  titulo_pt: string | null;
  resumo_original: string | null;
  resumo_pt: string | null;
  conteudo_original: string | null;
  conteudo_pt: string | null;
  url_original: string;
  fonte: string;
  imagem: string | null;
  autor: string | null;
  categoria: string | null;
  data_publicacao: string | null;
  data_coleta: string;
  relevancia: number;
  traduzido: number;
  parcial: number;
  qualidade_extracao: number;
}

export interface NoticiaResumo {
  id: number;
  titulo: string;
  resumo: string | null;
  url: string;
  fonte: string;
  imagem: string | null;
  categoria: string | null;
  data: string;
  relevancia: number;
  parcial: boolean;
}

export interface PaginacaoResponse {
  dados: NoticiaResumo[];
  paginacao: {
    pagina_atual: number;
    total_paginas: number;
    total_itens: number;
    itens_por_pagina: number;
  };
}

export interface ColetaResult {
  coletadas: number;
  novas: number;
  duplicadas: number;
  fontes: string[];
  timestamp: string;
}

export interface CuradoriaResult {
  processadas: number;
  aprovadas: number;
  rejeitadas: number;
  mediaRelevancia: number;
  timestamp: string;
}

export interface ConsumoCota {
  caracteres_usados: number;
  limite: number;
  percentual: number;
  status: 'ok' | 'critico' | 'esgotado';
  provedor: string;
  atualizado_em: string;
}

// ─── NoticiaInput (raw do Python agent) ────────────────────────

interface NoticiaRaw {
  title: string;
  link: string;
  guid: string;
  source: string;
  published: string;
  content: string | null;
  image: string | null;
  partial: number;
  title_pt?: string;
  summary_pt?: string;
}

// ─── Service ───────────────────────────────────────────────────

@Injectable()
export class NewsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NewsService.name);
  private limpezaInterval!: ReturnType<typeof setInterval>;

  // Rate limit por IP (in-memory)
  private ipLimits = new Map<string, { count: number; resetTime: number }>();
  private readonly LIMITE_DIARIO_IP = 50;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => AppConfig))
    private readonly appConfig: AppConfig,
  ) {}

  // ─── Lifecycle ─────────────────────────────────────────────

  onModuleInit(): void {
    // Limpeza automática a cada 6 horas
    this.limpezaInterval = setInterval(
      () => this.limparBanco(),
      6 * 60 * 60 * 1000,
    );
    // Rodar limpeza no boot
    this.limparBanco().catch((err) =>
      this.logger.error('Erro na limpeza inicial', err),
    );
  }

  onModuleDestroy(): void {
    if (this.limpezaInterval) {
      clearInterval(this.limpezaInterval);
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 1. COLETA — Descoberta de notícias
  // ═══════════════════════════════════════════════════════════

  /**
   * Rodar o agente de descoberta (Python) via subprocess.
   * Fallback: parse de RSS diretamente em Node.js.
   * Recebe lista de notícias com {guid, titulo_original, fonte, imagem, data_publicacao}.
   * Aplica dedup por GUID/URL no banco.
   */
  async coletarNoticias(): Promise<ColetaResult> {
    this.logger.log('Iniciando coleta de notícias...');
    let rawNoticias: NoticiaRaw[] = [];

    // --- Tentar subprocess Python ---
    try {
      rawNoticias = await this.executarColetaPython();
      this.logger.log(`Subprocess Python retornou ${rawNoticias.length} notícias`);
    } catch (err) {
      this.logger.warn(`Subprocess Python falhou: ${err}. Usando fallback RSS Node.js`);
      rawNoticias = await this.coletaRssFallback();
    }

    // --- Dedup por GUID/URL no banco ---
    let novas = 0;
    let duplicadas = 0;
    const fontes = new Set<string>();
    const agora = new Date().toISOString();

    for (const raw of rawNoticias) {
      const guid = raw.guid || raw.link || '';
      if (!guid) continue;

      fontes.add(raw.source || 'desconhecida');

      // Verificar duplicata
      const existente = this.databaseService.queryOne(
        'SELECT id FROM noticias WHERE guid = ? OR url_original = ?',
        [guid, raw.link || ''],
      );

      if (existente) {
        duplicadas++;
        continue;
      }

      // Inserir nova
      this.databaseService.run(
        `INSERT INTO noticias
          (guid, titulo_original, resumo_original, conteudo_original,
           url_original, fonte, imagem, data_publicacao, data_coleta,
           parcial, qualidade_extracao)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          guid,
          raw.title || '',
          raw.content ? raw.content.substring(0, 500) : null,
          raw.content || null,
          raw.link || '',
          raw.source || 'desconhecida',
          raw.image || null,
          raw.published || agora,
          agora,
          raw.partial || 0,
          raw.partial ? 0.5 : 1.0,
        ],
      );
      novas++;
    }

    const result: ColetaResult = {
      coletadas: rawNoticias.length,
      novas,
      duplicadas,
      fontes: Array.from(fontes),
      timestamp: agora,
    };

    this.logger.log(
      `Coleta concluída: ${novas} novas, ${duplicadas} duplicadas, ${rawNoticias.length} total`,
    );
    return result;
  }

  /**
   * Tenta executar o agente Python de descoberta via subprocess.
   * Retorna lista de notícias brutas.
   */
  private async executarColetaPython(): Promise<NoticiaRaw[]> {
    // Caminho para o módulo Python (dentro do container agents ou local)
    const pythonPath = process.env.PYTHON_PATH || 'python';
    const agentsDir = path.resolve(__dirname, '../../../../../agents');

    const { stdout } = await execFileAsync(
      pythonPath,
      ['-m', 'agents.discovery'],
      {
        cwd: agentsDir,
        timeout: 120_000, // 2 minutos
        env: { ...process.env, PYTHONPATH: path.resolve(agentsDir, '..') },
        encoding: 'utf-8',
      },
    );

    // O agent Python imprime JSON no stdout ou写em arquivo
    // Tenta parsear como JSON; se falhar, tenta extrair linhas JSON
    const lines = stdout.trim().split('\n');
    const jsonLine = lines.find((l) => l.trim().startsWith('['));
    if (jsonLine) {
      return JSON.parse(jsonLine) as NoticiaRaw[];
    }

    // Se stdout não é JSON, tentar arquivo temporário
    const fs = require('fs');
    const tmpFile = path.join(agentsDir, 'data', '_coleta_result.json');
    if (fs.existsSync(tmpFile)) {
      const data = JSON.parse(fs.readFileSync(tmpFile, 'utf-8'));
      fs.unlinkSync(tmpFile);
      return data as NoticiaRaw[];
    }

    throw new Error('Subprocess Python não retornou JSON válido');
  }

  /**
   * Fallback: coleta RSS diretamente em Node.js sem dependência Python.
   * Usa fetch nativo do Node.js 18+.
   */
  private async coletaRssFallback(): Promise<NoticiaRaw[]> {
    const FEEDS: Record<string, string> = {
      google_news_br:
        'https://news.google.com/rss/search?q=technology+pt+br&hl=pt-BR&gl=BR&ceid=BR:pt-pt',
      g1_tecnologia: 'https://g1.globo.com/tecnologia/rss.xml',
    };

    const todas: NoticiaRaw[] = [];

    for (const [fonte, url] of Object.entries(FEEDS)) {
      try {
        const noticias = await this.parseRssFeed(url, fonte);
        todas.push(...noticias);
        this.logger.log(`RSS fallback: ${fonte} → ${noticias.length} notícias`);
      } catch (err) {
        this.logger.error(`RSS fallback erro em ${fonte}: ${err}`);
      }
    }

    return this.dedupNoticias(todas);
  }

  /**
   * Parse simples de RSS/XML via regex (sem dependência externa).
   */
  private async parseRssFeed(
    url: string,
    fonte: string,
  ): Promise<NoticiaRaw[]> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; PortalIANewsBot/1.0; +https://github.com/portal-ia-news)',
        },
        signal: controller.signal,
      });

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const xml = await resp.text();
      return this.parseRssXml(xml, fonte);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Extrai itens de um XML RSS com regex simples.
   */
  private parseRssXml(xml: string, fonte: string): NoticiaRaw[] {
    const items: NoticiaRaw[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    const tagRegex = (tag: string) =>
      new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>|<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');

    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null) {
      const itemXml = match[1];

      const getTag = (tag: string): string => {
        const m = tagRegex(tag).exec(itemXml);
        if (!m) return '';
        return (m[1] || m[2] || '').trim();
      };

      // Extrair imagem (pode vir em <media:content> ou <enclosure>)
      let imagem: string | null = null;
      const mediaMatch = /url="([^"]+)"/i.exec(itemXml);
      if (mediaMatch) {
        imagem = mediaMatch[1];
      }

      const titulo = getTag('title');
      const link = getTag('link');
      const guid = getTag('guid') || link;
      const pubDate = getTag('pubDate');
      const description = getTag('description');

      if (titulo && link) {
        items.push({
          title: titulo,
          link,
          guid,
          source: fonte,
          published: pubDate,
          content: description || null,
          image: imagem,
          partial: 1, // RSS sem conteúdo integral
        });
      }
    }

    return items;
  }

  /**
   * Remove duplicatas por GUID/URL mantendo primeira ocorrência.
   */
  private dedupNoticias(noticias: NoticiaRaw[]): NoticiaRaw[] {
    const seen = new Set<string>();
    const unicas: NoticiaRaw[] = [];

    for (const n of noticias) {
      const key = n.guid || n.link || '';
      if (!key) continue;
      if (!seen.has(key)) {
        seen.add(key);
        unicas.push(n);
      }
    }
    return unicas;
  }

  // ═══════════════════════════════════════════════════════════
  // 2. CURADORIA — Classificação via LLM
  // ═══════════════════════════════════════════════════════════

  /**
   * Rodar agente de curadoria (Python) via subprocess.
   * Recebe {relevancia, categoria, razao} para cada notícia.
   * Salva no banco com esses campos.
   * Filtra por limiar_relevancia.
   */
  async curadoria(noticias?: Noticia[]): Promise<CuradoriaResult> {
    this.logger.log('Iniciando curadoria...');

    // Se não recebeu lista, buscar notícias sem curadoria do banco
    let paraCuradoria: Noticia[];
    if (noticias && noticias.length > 0) {
      paraCuradoria = noticias;
    } else {
      const rows = this.databaseService.queryAll(
        `SELECT * FROM noticias
         WHERE relevancia IS NULL OR relevancia = 0
         ORDER BY data_coleta DESC
         LIMIT ?`,
        [this.appConfig.mvpLimiteNoticias],
      );
      paraCuradoria = rows as unknown as Noticia[];
    }

    if (paraCuradoria.length === 0) {
      this.logger.log('Nenhuma notícia pendente de curadoria');
      return {
        processadas: 0,
        aprovadas: 0,
        rejeitadas: 0,
        mediaRelevancia: 0,
        timestamp: new Date().toISOString(),
      };
    }

    let curados: Array<{
      id: number;
      relevancia: number;
      categoria: string;
      razao: string;
    }> = [];

    // --- Tentar subprocess Python ---
    try {
      curados = await this.executarCuradoriaPython(paraCuradoria);
    } catch (err) {
      this.logger.warn(`Subprocess curadoria falhou: ${err}. Usando classificação direta`);
      curados = await this.curadoriaDireta(paraCuradoria);
    }

    // --- Salvar no banco e filtrar por limiar ---
    let aprovadas = 0;
    let rejeitadas = 0;
    const limiar = this.appConfig.limiarRelevancia;

    for (const c of curados) {
      this.databaseService.run(
        `UPDATE noticias
         SET relevancia = ?, categoria = ?
         WHERE id = ?`,
        [c.relevancia, c.categoria, c.id],
      );

      if (c.relevancia >= limiar) {
        aprovadas++;
      } else {
        rejeitadas++;
      }
    }

    const mediaRelevancia =
      curados.length > 0
        ? curados.reduce((sum, c) => sum + c.relevancia, 0) / curados.length
        : 0;

    const result: CuradoriaResult = {
      processadas: curados.length,
      aprovadas,
      rejeitadas,
      mediaRelevancia: Math.round(mediaRelevancia * 100) / 100,
      timestamp: new Date().toISOString(),
    };

    this.logger.log(
      `Curadoria concluída: ${aprovadas} aprovadas, ${rejeitadas} rejeitadas (média: ${result.mediaRelevancia})`,
    );
    return result;
  }

  /**
   * Executa o agente Python de curadoria via subprocess.
   */
  private async executarCuradoriaPython(
    noticias: Noticia[],
  ): Promise<Array<{ id: number; relevancia: number; categoria: string; razao: string }>> {
    const pythonPath = process.env.PYTHON_PATH || 'python';
    const agentsDir = path.resolve(__dirname, '../../../../../agents');

    // Serializar notícias para JSON
    const input = JSON.stringify(
      noticias.map((n) => ({
        id: n.id,
        title: n.titulo_original,
        link: n.url_original,
        source: n.fonte,
        content: (n.conteudo_original || n.resumo_original || '').substring(0, 500),
      })),
    );

    // Escrever input temporário
    const fs = require('fs');
    const tmpInput = path.join(agentsDir, 'data', '_curadoria_input.json');
    const tmpOutput = path.join(agentsDir, 'data', '_curadoria_output.json');

    fs.mkdirSync(path.dirname(tmpInput), { recursive: true });
    fs.writeFileSync(tmpInput, input, 'utf-8');

    await execFileAsync(
      pythonPath,
      ['-c', `
import json, sys
sys.path.insert(0, '.')
from agents.curadoria import atribuir_metricas

with open('${tmpInput.replace(/\\/g, '\\\\')}') as f:
    noticias = json.load(f)

resultados = []
for n in noticias:
    resultado = atribuir_metricas(n)
    resultados.append({
        "id": n["id"],
        "relevancia": resultado.get("relevancia", 0.3),
        "categoria": resultado.get("categoria", "tecnologia"),
        "razao": resultado.get("razao", "Classificação automática")
    })

with open('${tmpOutput.replace(/\\/g, '\\\\')}', 'w') as f:
    json.dump(resultados, f, ensure_ascii=False)
`],
      {
        cwd: agentsDir,
        timeout: 180_000, // 3 minutos
        env: {
          ...process.env,
          PYTHONPATH: path.resolve(agentsDir, '..'),
          NVIDIA_API_KEY: this.appConfig.nvidiaApiKey,
          GROQ_API_KEY: process.env.GROQ_API_KEY || '',
        },
        encoding: 'utf-8',
      },
    );

    const data = JSON.parse(fs.readFileSync(tmpOutput, 'utf-8'));

    // Limpar temporários
    try {
      fs.unlinkSync(tmpInput);
      fs.unlinkSync(tmpOutput);
    } catch {
      /* ignorar */
    }

    return data;
  }

  /**
   * Classificação direta em Node.js sem Python (fallback).
   * Chama NVIDIA NIM API diretamente via HTTP.
   */
  private async curadoriaDireta(
    noticias: Noticia[],
  ): Promise<Array<{ id: number; relevancia: number; categoria: string; razao: string }>> {
    const resultados: Array<{
      id: number;
      relevancia: number;
      categoria: string;
      razao: string;
    }> = [];

    const categorias = [
      'Modelos',
      'Produtos',
      'Negócios',
      'Pesquisa',
      'Regulamentação',
      'Hardware',
      'Open Source',
      'Startups',
    ];

    for (const noticia of noticias) {
      try {
        const resultado = await this.classificarNoticiaNvidia(
          noticia.titulo_original,
          (noticia.conteudo_original || noticia.resumo_original || '').substring(
            0,
            500,
          ),
        );

        resultados.push({
          id: noticia.id,
          relevancia: resultado.relevancia,
          categoria: categorias.includes(resultado.categoria)
            ? resultado.categoria
            : 'Modelos',
          razao: resultado.razao,
        });

        // Anti-429: sleep serializado
        await this.sleep(1500 + Math.random() * 1000);
      } catch (err) {
        this.logger.error(
          `Curadoria direta falhou para id=${noticia.id}: ${err}`,
        );
        resultados.push({
          id: noticia.id,
          relevancia: 0.3,
          categoria: 'Modelos',
          razao: 'Fallback por erro na classificação',
        });
      }
    }

    return resultados;
  }

  /**
   * Chama NVIDIA NIM para classificar uma notícia.
   */
  private async classificarNoticiaNvidia(
    titulo: string,
    conteudo: string,
  ): Promise<{ relevancia: number; categoria: string; razao: string }> {
    if (!this.appConfig.nvidiaApiKey) {
      return { relevancia: 0.5, categoria: 'Modelos', razao: 'NVIDIA key ausente' };
    }

    const prompt = `Analise esta notícia sobre IA e classifique:
Título: ${titulo}
Conteúdo: ${conteudo}

Retorne APENAS um JSON válido com:
- relevancia: float entre 0 e 1
- categoria: uma das 8: Modelos, Produtos, Negócios, Pesquisa, Regulamentação, Hardware, Open Source, Startups
- razao: frase curta explicando`;

    const response = await fetch(
      'https://integrate.api.nvidia.com/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.appConfig.nvidiaApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          top_p: 0.9,
          max_tokens: 256,
        }),
      },
    );

    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const wait = retryAfter ? parseInt(retryAfter, 10) * 1000 : 5000;
      this.logger.warn(`NVIDIA 429 — aguardando ${wait}ms`);
      await this.sleep(wait);
      throw new Error('NVIDIA rate limit');
    }

    if (!response.ok) {
      throw new Error(`NVIDIA API ${response.status}: ${await response.text()}`);
    }

    const data = (await response.json()) as any;
    const content = data.choices?.[0]?.message?.content || '';

    try {
      return JSON.parse(content);
    } catch {
      // Tentar extrair JSON de texto
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
      return { relevancia: 0.5, categoria: 'Modelos', razao: content.substring(0, 100) };
    }
  }

  // ═══════════════════════════════════════════════════════════
  // 3. TRADUÇÃO — DeepL Free com guardrails
  // ═══════════════════════════════════════════════════════════

  /**
   * Traduz um campo da notícia via DeepL Free.
   *
   * tipo === 'titulo'   → traduz apenas o título
   * tipo === 'resumo'   → traduz apenas o resumo
   * tipo === 'conteudo'  → traduz conteúdo integral (com guardrail de cota)
   *
   * - langdetect: pula se já for PT
   * - Cache sha256: evita retradução
   * - Guardrail: <15% cota → só P1+P2; <5% → só P1 título
   */
  async traduzirNoticia(
    id: number,
    tipo: 'titulo' | 'resumo' | 'conteudo',
  ): Promise<string | null> {
    const row = this.databaseService.queryOne(
      'SELECT * FROM noticias WHERE id = ?',
      [id],
    );
    if (!row) {
      this.logger.warn(`Notícia id=${id} não encontrada para tradução`);
      return null;
    }

    const noticia = row as unknown as Noticia;

    // Determinar qual campo traduzir
    let textoOriginal: string | null;
    let campoDb: string;

    switch (tipo) {
      case 'titulo':
        textoOriginal = noticia.titulo_original;
        campoDb = 'titulo_pt';
        break;
      case 'resumo':
        textoOriginal = noticia.resumo_original;
        campoDb = 'resumo_pt';
        break;
      case 'conteudo':
        textoOriginal = noticia.conteudo_original;
        campoDb = 'conteudo_pt';
        break;
    }

    if (!textoOriginal) {
      this.logger.warn(`Campo '${tipo}' vazio para notícia id=${id}`);
      return null;
    }

    // Verificar se já traduzido
    if (tipo === 'titulo' && noticia.titulo_pt) return noticia.titulo_pt;
    if (tipo === 'resumo' && noticia.resumo_pt) return noticia.resumo_pt;
    if (tipo === 'conteudo' && noticia.conteudo_pt) return noticia.conteudo_pt;

    // ─── Cache sha256 ─────────────────────────────────────
    const hash = crypto
      .createHash('sha256')
      .update(textoOriginal)
      .digest('hex');

    const cacheHit = this.databaseService.queryOne(
      'SELECT texto_pt FROM traducoes_cache WHERE hash_origem = ?',
      [hash],
    );
    if (cacheHit) {
      this.logger.log(`Cache hit para tradução (${tipo}, hash=${hash.substring(0, 8)})`);
      const textoTraduzido = cacheHit.texto_pt as string;
      this.databaseService.run(
        `UPDATE noticias SET ${campoDb} = ? WHERE id = ?`,
        [textoTraduzido, id],
      );
      return textoTraduzido;
    }

    // ─── Detecção de idioma ────────────────────────────────
    if (this.ehPortugues(textoOriginal)) {
      this.logger.log(`Texto já em PT — pulando tradução (${tipo})`);
      this.databaseService.run(
        `UPDATE noticias SET ${campoDb} = ? WHERE id = ?`,
        [textoOriginal, id],
      );
      // Salvar no cache para não traduzir novamente
      this.databaseService.run(
        'INSERT OR REPLACE INTO traducoes_cache (hash_origem, texto_original, texto_pt, provedor) VALUES (?, ?, ?, ?)',
        [hash, textoOriginal, textoOriginal, 'skip-pt'],
      );
      return textoOriginal;
    }

    // ─── Guardrails de cota ────────────────────────────────
    const cota = await this.getConsumoCota();
    const percentualRestante = 100 - cota.percentual;

    if (tipo === 'conteudo') {
      if (percentualRestante < 5) {
        this.logger.warn('Cota <5% — tradução de conteúdo bloqueada');
        return null;
      }
      if (percentualRestante < 15) {
        this.logger.warn('Cota <15% — tradução de conteúdo bloqueada (só P1+P2)');
        return null;
      }
    }

    // ─── Chamar DeepL ──────────────────────────────────────
    let textoTraduzido: string;
    try {
      textoTraduzido = await this.chamarDeepL(textoOriginal);
    } catch (err) {
      this.logger.error(`DeepL falhou para ${tipo}: ${err}`);
      // Fallback didático
      textoTraduzido = `[Tradução indisponível] ${textoOriginal.substring(0, 200)}`;
    }

    // ─── Salvar no banco ───────────────────────────────────
    this.databaseService.run(
      `UPDATE noticias SET ${campoDb} = ?, traduzido = 1 WHERE id = ?`,
      [textoTraduzido, id],
    );

    this.databaseService.run(
      'INSERT OR REPLACE INTO traducoes_cache (hash_origem, texto_original, texto_pt, provedor) VALUES (?, ?, ?, ?)',
      [hash, textoOriginal, textoTraduzido, 'deepl'],
    );

    // Atualizar consumo no banco
    await this.registrarConsumo(textoOriginal.length);

    this.logger.log(
      `Traduzido ${tipo} (${textoOriginal.length} → ${textoTraduzido.length} chars) para id=${id}`,
    );
    return textoTraduzido;
  }

  /**
   * Chama a API DeepL Free para traduzir texto.
   * Detecta Free/Pro pela chave (:fx = Free).
   */
  private async chamarDeepL(texto: string): Promise<string> {
    const apiKey = this.appConfig.deeplApiKey;
    if (!apiKey) {
      throw new Error('DEEPL_API_KEY não configurada');
    }

    // Detectar endpoint pela chave
    const isFreeKey = apiKey.endsWith(':fx');
    const baseUrl = isFreeKey
      ? 'https://api-free.deepl.com/v2'
      : 'https://api.deepl.com/v2';

    const response = await fetch(`${baseUrl}/translate`, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: [texto],
        source_lang: 'EN',
        target_lang: 'PT-BR',
      }),
    });

    if (response.status === 429) {
      throw new Error('DeepL rate limit (429)');
    }

    if (!response.status.toString().startsWith('2')) {
      const body = await response.text();
      throw new Error(`DeepL API ${response.status}: ${body}`);
    }

    const data = (await response.json()) as any;
    return data.translations?.[0]?.text || texto;
  }

  /**
   * Detecção de idioma simplificada (sem dependência langdetect).
   * Usa heurística: se >30% dos tokens são palavras comuns PT → PT.
   */
  private ehPortugues(texto: string): boolean {
    if (!texto || texto.length < 10) return false;

    const palavrasPt = new Set([
      'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
      'um', 'uma', 'uns', 'umas', 'o', 'a', 'os', 'as', 'que', 'para',
      'por', 'com', 'sem', 'sob', 'entre', 'até', 'desde', 'é', 'são',
      'está', 'estão', 'foi', 'ser', 'ter', 'como', 'mais', 'mas',
      'ou', 'já', 'se', 'não', 'muito', 'também', 'quando', 'sobre',
      'após', 'antes', 'ainda', 'onde', 'todo', 'esta', 'esse', 'essa',
      'isso', 'aqui', 'ali', 'então', 'agora', 'dia', 'anos', 'novo',
      'novo', 'empresa', 'tecnologia', 'inteligência', 'artificial',
    ]);

    const tokens = texto
      .toLowerCase()
      .replace(/[^a-záàâãéèêíïóôõúüç\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);

    if (tokens.length === 0) return false;

    let matches = 0;
    for (const token of tokens) {
      if (palavrasPt.has(token)) matches++;
    }

    return matches / tokens.length > 0.3;
  }

  /**
   * Registra consumo de caracteres no banco.
   */
  private async registrarConsumo(chars: number): Promise<void> {
    const mesAtual = new Date().toISOString().slice(0, 7); // YYYY-MM

    const existente = this.databaseService.queryOne(
      'SELECT caracteres FROM controle_consumo WHERE ano_mes = ? AND provedor = ?',
      [mesAtual, 'deepl'],
    );

    const atual = (existente?.caracteres as number) || 0;

    this.databaseService.run(
      `INSERT OR REPLACE INTO controle_consumo (ano_mes, provedor, caracteres, limite)
       VALUES (?, ?, ?, ?)`,
      [mesAtual, 'deepl', atual + chars, 500_000],
    );
  }

  // ═══════════════════════════════════════════════════════════
  // 4. LIMPEZA — Remover notícias antigas
  // ═══════════════════════════════════════════════════════════

  /**
   * Deleta notícias mais antigas que RETENCAO_DIAS (30).
   * Retorna número de registros removidos.
   */
  async limparBanco(): Promise<number> {
    const dias = this.appConfig.retencaoDias;

    // Contar antes
    const antes = this.databaseService.queryOne(
      'SELECT COUNT(*) as total FROM noticias',
    );
    const totalAntes = (antes?.total as number) || 0;

    // Deletar
    this.databaseService.run(
      `DELETE FROM noticias
       WHERE data_coleta < datetime('now', ? || ' days')`,
      [`-${dias}`],
    );

    // Contar depois
    const depois = this.databaseService.queryOne(
      'SELECT COUNT(*) as total FROM noticias',
    );
    const totalDepois = (depois?.total as number) || 0;
    const removidos = totalAntes - totalDepois;

    // Limpar cache órfão
    this.databaseService.run(
      `DELETE FROM traducoes_cache
       WHERE hash_origem NOT IN (
         SELECT hash_origem FROM traducoes_cache
         WHERE texto_original IN (
           SELECT titulo_original FROM noticias
         ) OR texto_original IN (
           SELECT resumo_original FROM noticias WHERE resumo_original IS NOT NULL
         )
       )`,
    );

    // Forçar save
    this.databaseService.salvarBanco();

    if (removidos > 0) {
      this.logger.log(
        `Limpeza: ${removidos} notícias removidas (> ${dias} dias)`,
      );
    }

    return removidos;
  }

  // ═══════════════════════════════════════════════════════════
  // 5. CONSUMO DE COTA — Status DeepL
  // ═══════════════════════════════════════════════════════════

  /**
   * Retorna chars usados / limite / percentual / status do DeepL.
   * Tenta API /usage; fallback: banco local.
   */
  async getConsumoCota(): Promise<ConsumoCota> {
    const mesAtual = new Date().toISOString().slice(0, 7);
    const limite = 500_000; // DeepL Free: 500K chars/mês

    // Tentar API DeepL /usage
    if (this.appConfig.deeplApiKey) {
      try {
        const isFree = this.appConfig.deeplApiKey.endsWith(':fx');
        const base = isFree
          ? 'https://api-free.deepl.com/v2'
          : 'https://api.deepl.com/v2';

        const resp = await fetch(`${base}/usage`, {
          headers: {
            Authorization: `DeepL-Auth-Key ${this.appConfig.deeplApiKey}`,
          },
        });

        if (resp.ok) {
          const data = (await resp.json()) as any;
          const usados = data.character_count || 0;
          const limiteApi = data.character_limit || limite;
          const percentual = Math.round((usados / limiteApi) * 10000) / 100;

          let status: 'ok' | 'critico' | 'esgotado' = 'ok';
          if (percentual >= 95) status = 'esgotado';
          else if (percentual >= 80) status = 'critico';

          // Salvar no banco
          this.databaseService.run(
            `INSERT OR REPLACE INTO controle_consumo (ano_mes, provedor, caracteres, limite)
             VALUES (?, ?, ?, ?)`,
            [mesAtual, 'deepl', usados, limiteApi],
          );

          return {
            caracteres_usados: usados,
            limite: limiteApi,
            percentual,
            status,
            provedor: isFree ? 'deepl-free' : 'deepl-pro',
            atualizado_em: new Date().toISOString(),
          };
        }
      } catch (err) {
        this.logger.warn(`DeepL /usage falhou: ${err}`);
      }
    }

    // Fallback: banco local
    const registro = this.databaseService.queryOne(
      'SELECT caracteres, limite FROM controle_consumo WHERE ano_mes = ? AND provedor = ?',
      [mesAtual, 'deepl'],
    );

    const usados = (registro?.caracteres as number) || 0;
    const limiteDb = (registro?.limite as number) || limite;
    const percentual = Math.round((usados / limiteDb) * 10000) / 100;

    let status: 'ok' | 'critico' | 'esgotado' = 'ok';
    if (percentual >= 95) status = 'esgotado';
    else if (percentual >= 80) status = 'critico';

    return {
      caracteres_usados: usados,
      limite: limiteDb,
      percentual,
      status,
      provedor: 'deepl',
      atualizado_em: new Date().toISOString(),
    };
  }

  // ═══════════════════════════════════════════════════════════
  // 6. QUERIES DE LEITURA (existentes, mantidas)
  // ═══════════════════════════════════════════════════════════

  getFeed(): NoticiaResumo[] {
    return this.buscarNoticias({ pagina: 1, limite: 15 }).dados;
  }

  getFeedPaginado(pagina: number = 1, limite: number = 15): PaginacaoResponse {
    return this.buscarNoticias({ pagina, limite });
  }

  getNoticiaCompleta(id: number, ip?: string): Noticia | null {
    const row = this.databaseService.queryOne(
      'SELECT * FROM noticias WHERE id = ?',
      [id],
    );
    console.log(`[DEBUG] getNoticiaCompleta(id=${id}) → row: ${row ? 'ENCONTRADO' : 'NULL'}`);
    if (!row) return null;

    const noticia = row as unknown as Noticia;

    if (ip && this.verificarRateLimit(ip)) {
      return {
        ...noticia,
        conteudo_pt:
          '[Limite diário atingido para tradução sob demanda. Tente novamente amanhã.]',
      };
    }

    return noticia;
  }

  getSecaoParciais(): NoticiaResumo[] {
    const rows = this.databaseService.queryAll(
      `SELECT * FROM noticias WHERE parcial = 1 ORDER BY data_coleta DESC LIMIT 20`,
    );
    return rows.map((n) => this.mapearParaResumo(n as unknown as Noticia));
  }

  getStats(): Record<string, unknown> {
    const totalResult = this.databaseService.queryOne(
      'SELECT COUNT(*) as total FROM noticias',
    );
    const totalItens = (totalResult?.total as number) || 0;

    const porCategoria = this.databaseService.queryAll(
      'SELECT categoria, COUNT(*) as total FROM noticias GROUP BY categoria ORDER BY total DESC',
    );

    const porFonte = this.databaseService.queryAll(
      'SELECT fonte, COUNT(*) as total FROM noticias GROUP BY fonte ORDER BY total DESC',
    );

    const ultimas24h = this.databaseService.queryOne(
      "SELECT COUNT(*) as total FROM noticias WHERE data_coleta > datetime('now', '-1 day')",
    );

    const mesAtual = new Date().toISOString().slice(0, 7);
    const consumoDeepL = this.databaseService.queryOne(
      'SELECT * FROM controle_consumo WHERE ano_mes = ?',
      [mesAtual],
    );

    return {
      total_noticias: totalItens,
      por_categoria: porCategoria,
      por_fonte: porFonte,
      ultimas_24h: (ultimas24h?.total as number) || 0,
      consumo_deepL: consumoDeepL || { caracteres: 0, limite: 500000 },
    };
  }

  verificarStatus(): {
    banco: string;
    ultima_coleta: string | null;
    total_noticias: number;
  } {
    try {
      this.databaseService.queryOne('SELECT 1 as test');

      const ultimaColeta = this.databaseService.queryOne(
        'SELECT MAX(data_coleta) as ultima FROM noticias',
      );

      const total = this.databaseService.queryOne(
        'SELECT COUNT(*) as total FROM noticias',
      );

      return {
        banco: 'conectado',
        ultima_coleta: (ultimaColeta?.ultima as string) || null,
        total_noticias: (total?.total as number) || 0,
      };
    } catch (error) {
      return { banco: 'erro', ultima_coleta: null, total_noticias: 0 };
    }
  }

  // ─── Helpers privados ───────────────────────────────────────

  private buscarNoticias(params: {
    pagina: number;
    limite: number;
    apenasParciais?: boolean;
  }): PaginacaoResponse {
    const { pagina, limite, apenasParciais } = params;
    const conditions: string[] = [];
    if (apenasParciais) conditions.push('parcial = 1');

    let whereClause = '';
    if (conditions.length > 0) {
      whereClause = ` WHERE ${conditions.join(' AND ')}`;
    }

    const countResult = this.databaseService.queryOne(
      `SELECT COUNT(*) as total FROM noticias${whereClause}`,
    );
    const totalItens = (countResult?.total as number) || 0;
    const totalPaginas = Math.ceil(totalItens / limite);

    const offset = (pagina - 1) * limite;
    const rows = this.databaseService.queryAll(
      `SELECT * FROM noticias${whereClause} ORDER BY data_coleta DESC LIMIT ? OFFSET ?`,
      [limite, offset],
    );

    return {
      dados: rows.map((n) => this.mapearParaResumo(n as unknown as Noticia)),
      paginacao: {
        pagina_atual: pagina,
        total_paginas: totalPaginas,
        total_itens: totalItens,
        itens_por_pagina: limite,
      },
    };
  }

  private mapearParaResumo(noticia: Noticia): NoticiaResumo {
    return {
      id: noticia.id,
      titulo: noticia.titulo_pt || noticia.titulo_original,
      resumo: noticia.resumo_pt || noticia.resumo_original,
      url: noticia.url_original,
      fonte: noticia.fonte,
      imagem: noticia.imagem,
      categoria: noticia.categoria,
      data: noticia.data_publicacao || noticia.data_coleta,
      relevancia: noticia.relevancia,
      parcial: noticia.parcial === 1,
    };
  }

  private verificarRateLimit(ip: string): boolean {
    const agora = Date.now();
    const resetDia = new Date();
    resetDia.setHours(24, 0, 0, 0);
    const resetTime = resetDia.getTime();

    const registro = this.ipLimits.get(ip);

    if (!registro || agora >= registro.resetTime) {
      this.ipLimits.set(ip, { count: 1, resetTime });
      return false;
    }

    registro.count++;

    if (registro.count > this.LIMITE_DIARIO_IP) {
      this.logger.warn(
        `Rate limit excedido para IP ${ip}: ${registro.count}/${this.LIMITE_DIARIO_IP}`,
      );
      return true;
    }

    return false;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
