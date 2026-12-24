import "server-only";

/**
 * O que o motor lê do banco, sempre com a loja explícita. Service-role passa por cima do RLS: o filtro `tenant_id` das
 * stores é a proteção real.
 */
export type AjustesDaLoja = {
  /** O `<loja>` de `/s/<loja>/…`. */
  endereco: string;
  /** Como está no banco: quem desenha passa por `lerMarca`. */
  marca: unknown;
  rastreio: { pixel: string | null; ga4: string | null };
};
export type PaginaLida = {
  id: string;
  modelo: string;
  publicada: { conteudo: Record<string, unknown>; escondidas: string[]; versaoDoModelo: number };
  busca: Record<string, unknown>;
  /** Campanha → slug do link dela agora. */
  grupos: Record<string, string>;
};

export type FonteDoSite = {
  /** Loja dona do endereço, ligada ou não. */
  lojaDoEndereco(endereco: string): Promise<string | null>;
  /** null = páginas prontas desligadas (`site_enabled`) ou loja sem os dados do site. */
  ajustes(tenantId: string): Promise<AjustesDaLoja | null>;
  /** Só página no ar. */
  pagina(tenantId: string, caminho: string): Promise<Omit<PaginaLida, "grupos"> | null>;
  pausada(tenantId: string, caminho: string): Promise<boolean>;
  redirecionamento(tenantId: string, caminho: string): Promise<string | null>;
  slugsDosGrupos(tenantId: string, campanhas: readonly string[]): Promise<Record<string, string>>;
  /** null = Jornada desligada. */
  medidor(tenantId: string): Promise<{ chave: string } | null>;
};

/** Fechada até as stores do M1 entrarem: nenhuma loja existe para a rota. */
export const fonteDoSite: FonteDoSite = {
  lojaDoEndereco: async () => null,
  ajustes: async () => null,
  pagina: async () => null,
  pausada: async () => false,
  redirecionamento: async () => null,
  slugsDosGrupos: async () => ({}),
  medidor: async () => null,
};
