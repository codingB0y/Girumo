/**
 * Objetos que estao em dev por causa da migracao de OUTRO PR: ainda aberto, ou que
 * entrou na `main` depois deste checkout.
 *
 * Dev e um banco so: o `migrate-dev` aplica a migracao de um PR assim que ele sobe, e
 * ate o merge dele o `drift` reprovava todos os outros PRs e a propria `main` (#673 e
 * #676, dez/2026). Aqui o gate descobre quais tabelas e funcoes essas migracoes criam,
 * alteram ou apagam. So elas sao toleradas, e so enquanto o PR estiver aberto ou o
 * checkout for mais velho que o merge (#721: a tolerancia sumia no instante do merge, e
 * quem estava no meio do CI reprovava por tabela dos outros).
 *
 * O repo e publico: PR de fork nao conta, senao qualquer pessoa afrouxaria o gate.
 */

const PASTA = "apps/web/supabase/migrations/";

type Pull = {
  number: number;
  head: { repo: { full_name: string } | null };
};
type Arquivo = { filename: string; status: string; contents_url: string };

/** "t|plans" e "f|move_card" que o SQL cria, altera ou apaga. */
export function objetosDoSql(sql: string): Set<string> {
  const semComentario = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const ddl =
    /\b(?:create(?:\s+or\s+replace)?|alter|drop)\s+(table|function)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?(?:"?public"?\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?/gi;
  const objetos = new Set<string>();
  for (const [, tipo, nome] of semComentario.matchAll(ddl)) {
    objetos.add(`${tipo.toLowerCase() === "table" ? "t" : "f"}|${nome.toLowerCase()}`);
  }
  return objetos;
}

/** "f|move_card(text, text)" vira "f|move_card", a chave que o SQL permite montar. */
export function semArgumentos(objeto: string): string {
  return objeto.replace(/\(.*$/s, "");
}

/** PRs que contam: da propria base (nao fork) e diferentes do PR em teste. */
export function prsAlheios(pulls: Pull[], repo: string, prAtual: number | null): number[] {
  return pulls
    .filter((p) => p.head.repo?.full_name === repo && p.number !== prAtual)
    .map((p) => p.number);
}

/** Chave sem argumentos -> de onde vem a migracao que mexe no objeto. */
export async function buscarObjetosDeOutrosPrs(env: NodeJS.ProcessEnv): Promise<Map<string, string>> {
  const repo = env.GITHUB_REPOSITORY;
  const token = env.GITHUB_TOKEN;
  const objetos = new Map<string, string>();
  if (!repo || !token) return objetos;

  const pedir = async (url: string, accept = "application/vnd.github+json") => {
    const resposta = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: accept } });
    if (!resposta.ok) throw new Error(`GitHub respondeu ${resposta.status} em ${new URL(url).pathname}`);
    return resposta;
  };
  const somar = async (arquivos: Arquivo[], origem: string) => {
    for (const a of arquivos) {
      if (a.status !== "added" || !a.filename.startsWith(PASTA) || !a.filename.endsWith(".sql")) continue;
      const sql = await (await pedir(a.contents_url, "application/vnd.github.raw+json")).text();
      for (const objeto of objetosDoSql(sql)) objetos.set(objeto, origem);
    }
  };
  const api = `https://api.github.com/repos/${repo}`;

  // ponytail: le ate 100 PRs abertos e 100 arquivos de cada; paginar se algum dia passar disso.
  const pulls = (await (await pedir(`${api}/pulls?state=open&per_page=100`)).json()) as Pull[];
  for (const numero of prsAlheios(pulls, repo, Number(env.PR_NUMBER) || null)) {
    const arquivos = (await (await pedir(`${api}/pulls/${numero}/files?per_page=100`)).json()) as Arquivo[];
    await somar(arquivos, `migracao do PR aberto #${numero}`);
  }

  // Nesta ordem: o PR que mergeia entre as duas consultas ainda apareceu aberto na primeira.
  if (env.GITHUB_SHA) {
    const desde = `${api}/compare/${env.GITHUB_SHA}...main`;
    const { files = [] } = (await (await pedir(desde)).json()) as { files?: Arquivo[] };
    await somar(files, "migracao que entrou na main depois deste checkout");
  }
  return objetos;
}
