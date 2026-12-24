/** Ref do projeto Supabase de DEV (CLAUDE.md). */
const HOST_DE_DEV = "wfjuwogxaupyadwhvoxy.supabase.co";

/**
 * Allowlist, não denylist, para os specs que escrevem direto com a service role: só o
 * Supabase de dev ou o local, que o job `e2e` sobe dentro do runner. Qualquer outro host,
 * produção inclusive, é recusado.
 */
export function ehBancoDeTeste(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { hostname } = new URL(url);
  return hostname === HOST_DE_DEV || hostname === "127.0.0.1";
}
