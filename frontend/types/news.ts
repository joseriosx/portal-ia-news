/**
 * Types for the News Portal Frontend.
 * Fully typed for TypeScript strict mode.
 */

export interface Noticia {
  id: number;
  guid: string;
  titulo_original: string;
  titulo_pt: string;
  resumo_original: string;
  resumo_pt: string;
  url_original: string;
  fonte: string;
  imagem: string | null;
  autor: string | null;
  categoria: string;
  data_publicacao: string | Date;
  data_coleta: string | Date;
  relevancia: number;
  parcial: boolean;
  qualidade_extracao: 'completa' | 'parcial' | 'nenhum';
  conteudo_original: string | null;
  conteudo_pt: string | null;
}

export interface NoticiaCard {
  id: number;
  titulo_pt: string;
  resumo_pt: string | null;
  fonte: string;
  imagem: string | null;
  categoria: string;
  relevancia: number;
  parcial?: boolean;
}

export interface Paginacao {
  page: number;
  limite: number;
  total_paginas: number;
  total_registros: number;
  tem_proxima: boolean;
}

export interface ConsumoCota {
  caracteres_usados: number;
  limite: number;
  percentual: number;
  status: 'ok' | 'excedido' | 'erro';
  provedor: string;
}

export interface EstadoFeed {
  dados: Noticia[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  pagina: number;
}