/**
 * As travas de dependências do site (`apps/web/package-lock.json`) e do worker (`apps/worker/package-lock.json`), tiradas
 * da trava da raiz.
 *
 *   npm run deploy:lock         # gera as duas
 *   npm run check:deploy-lock   # confere (job `verify`)
 *
 * Por que existe: a Vercel só enxerga `apps/web`, e o Docker do worker só `apps/worker`. Cada um instala pela trava da
 * própria pasta, e os testes instalam pela da raiz. Em 29/12/2026 o site estava no ar com 122 pacotes em versão diferente
 * da testada, e o worker, sem trava nenhuma, com uma biblioteca do Supabase que nenhum teste tinha rodado.
 *
 * O gerador não consulta o registro do npm: as mesmas duas entradas dão sempre a mesma trava, em qualquer sistema.
 * A conferência não refaz a trava, ela segue as dependências nas duas árvores, como o Node faz para achar um pacote.
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

type Faixas = Record<string, string>;

export type Manifesto = {
  name?: string;
  version?: string;
  dependencies?: Faixas;
  devDependencies?: Faixas;
  optionalDependencies?: Faixas;
  peerDependencies?: Faixas;
  engines?: Faixas;
};

export type Pacote = Manifesto & {
  resolved?: string;
  integrity?: string;
  link?: boolean;
  workspaces?: string[];
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  os?: string[];
  cpu?: string[];
  libc?: string[];
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
  peer?: boolean;
};

export type Trava = { name?: string; version?: string; lockfileVersion: number; requires?: boolean; packages: Record<string, Pacote> };

/** Quem instala pela trava da própria pasta: o site, na Vercel, e o worker, no Docker. */
const PASTAS = ["apps/web", "apps/worker"];
const NM = "node_modules/";
export const CONSERTO = "npm run deploy:lock";

/** A pasta que contém o `node_modules` onde este pacote está. `null` acima da raiz do repositório. */
function pastaAcima(local: string): string | null {
  const i = local.lastIndexOf(`/${NM}`);
  if (i >= 0) return local.slice(0, i);
  return local === "" ? null : "";
}

/** Onde o Node acharia `nome` partindo de `de`: o `node_modules` mais perto, subindo. */
export function resolver(trava: Trava, de: string, nome: string): string | null {
  for (let pasta: string | null = de; pasta !== null; pasta = pastaAcima(pasta)) {
    const local = `${pasta ? `${pasta}/` : ""}${NM}${nome}`;
    if (trava.packages[local]) return local;
  }
  return null;
}

type Aresta = { nome: string; dev: boolean; opcional: boolean; par: boolean };

function arestas(pacote: Pacote, ehRaiz: boolean): Aresta[] {
  const lista = new Map<string, Aresta>();
  const por = (faixas: Faixas | undefined, marca: (nome: string) => Partial<Aresta>) => {
    for (const nome of Object.keys(faixas ?? {})) lista.set(nome, { nome, dev: false, opcional: false, par: false, ...marca(nome) });
  };
  // A ordem é a do npm: o mesmo nome em dois lugares fica com o último.
  por(pacote.peerDependencies, (n) => ({ par: true, opcional: Boolean(pacote.peerDependenciesMeta?.[n]?.optional) }));
  por(pacote.dependencies, () => ({}));
  por(pacote.optionalDependencies, () => ({ opcional: true }));
  if (ehRaiz) {
    for (const nome of Object.keys(pacote.devDependencies ?? {})) {
      if (!lista.has(nome) || lista.get(nome)?.par) lista.set(nome, { nome, dev: true, opcional: false, par: false });
    }
  }
  return [...lista.values()];
}

const CAMPOS = ["name", "version", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "engines"] as const;

function diferencasDoManifesto(pasta: string, manifesto: Manifesto, naTrava: Manifesto | undefined, onde: string): string[] {
  if (!naTrava) return [`${onde}: não tem a entrada de ${pasta}`];
  const erros: string[] = [];
  for (const campo of CAMPOS) {
    const [quer, tem] = [manifesto[campo] ?? {}, naTrava[campo] ?? {}];
    if (typeof quer === "string" || typeof tem === "string") {
      if (quer !== tem) erros.push(`${onde}: "${campo}" não é o do ${pasta}/package.json`);
      continue;
    }
    for (const nome of new Set([...Object.keys(quer), ...Object.keys(tem)])) {
      if (quer[nome] !== tem[nome]) {
        erros.push(`${onde}: ${campo}.${nome} é ${tem[nome] ?? "ausente"}, e no ${pasta}/package.json é ${quer[nome] ?? "ausente"}`);
      }
    }
  }
  return erros;
}

/** Tudo o que o pacote em `inicio` alcança. Dependência que não está na trava vira erro, menos o par opcional. */
function alcancados(trava: Trava, inicio: string): { locais: Set<string>; faltam: string[] } {
  const locais = new Set<string>([inicio]);
  const faltam: string[] = [];
  for (const local of locais) {
    for (const { nome, opcional, par } of arestas(trava.packages[local], local === inicio)) {
      const alvo = resolver(trava, local, nome);
      if (alvo) locais.add(alvo);
      // O opcional que não é par conta: a trava lista a peça nativa de todos os sistemas. Se a do Linux
      // sumiu, a trava foi refeita sem ela e a produção instalaria um pacote que não abre.
      else if (!(par && opcional)) faltam.push(`${local || "o package.json"} precisa de ${nome}`);
    }
  }
  return { locais, faltam };
}

/** As marcas `dev`, `optional`, `devOptional` e `peer`, contadas a partir de quem instala (na raiz, contam os outros programas também). */
function marcar(trava: Trava): void {
  const DEV = 1;
  const OPCIONAL = 2;
  const PAR = 4;
  const caminhos = new Map<string, Set<number>>([["", new Set([0])]]);
  const fila: Array<[string, number]> = [["", 0]];
  for (let item = fila.pop(); item; item = fila.pop()) {
    const [local, ate] = item;
    for (const a of arestas(trava.packages[local], local === "")) {
      const alvo = resolver(trava, local, a.nome);
      if (!alvo) continue;
      const estado = ate | (a.dev ? DEV : 0) | (a.opcional ? OPCIONAL : 0) | (a.par ? PAR : 0);
      const vistos = caminhos.get(alvo) ?? new Set<number>();
      if (vistos.has(estado)) continue;
      caminhos.set(alvo, vistos.add(estado));
      fila.push([alvo, estado]);
    }
  }
  for (const [local, pacote] of Object.entries(trava.packages)) {
    if (local === "") continue;
    const estados = [...(caminhos.get(local) ?? [])];
    const todos = (marca: number) => estados.every((e) => e & marca);
    const { version, resolved, integrity, dev: _d, optional: _o, devOptional: _do, peer: _p, ...resto } = pacote;
    const [dev, optional] = [todos(DEV), todos(OPCIONAL)];
    trava.packages[local] = {
      version,
      ...(resolved && { resolved }),
      ...(integrity && { integrity }),
      ...(dev && { dev }),
      ...(optional && { optional }),
      ...(!dev && !optional && todos(DEV | OPCIONAL) && { devOptional: true }),
      ...(todos(PAR) && { peer: true }),
      ...resto,
    };
  }
}

export function gerarTrava(pasta: string, manifesto: Manifesto, raiz: Trava): Trava {
  const erros = diferencasDoManifesto(pasta, manifesto, raiz.packages[pasta], "trava da raiz");
  if (erros.length) throw new Error(`A trava da raiz não acompanha o ${pasta}/package.json:\n${erros.join("\n")}`);
  const { locais: usados, faltam } = alcancados(raiz, pasta);
  if (faltam.length) throw new Error(`Falta pacote na trava da raiz:\n${faltam.join("\n")}`);

  // Na trava nova -> na raiz. O mapa é a árvore nova; as versões são sempre as da raiz.
  const origem = new Map<string, string>([["", pasta]]);
  const nova: Trava = { name: manifesto.name, version: manifesto.version, lockfileVersion: raiz.lockfileVersion, requires: true, packages: { "": raiz.packages[pasta] } };
  const por = (local: string, daRaiz: string) => {
    origem.set(local, daRaiz);
    nova.packages[local] = { ...raiz.packages[daRaiz] };
  };

  // 1. Cada um no lugar que já tem; no topo disputado, vence o do `node_modules` da própria pasta.
  const daPasta = (local: string) => local.startsWith(`${pasta}/`);
  const ordem = [...usados].filter((l) => l !== pasta).sort((a, b) => Number(daPasta(b)) - Number(daPasta(a)) || a.length - b.length || (a < b ? -1 : 1));
  for (const daRaiz of ordem) {
    const local = daPasta(daRaiz) ? daRaiz.slice(pasta.length + 1) : daRaiz;
    const acima = pastaAcima(local) ?? "";
    const acimaNaRaiz = pastaAcima(daRaiz) ?? "";
    // Dentro de um pacote que perdeu o topo não há lugar: ele vai junto com a cópia, no passo 2.
    if (!origem.has(local) && (acima === "" || origem.get(acima) === acimaNaRaiz)) por(local, daRaiz);
  }

  // 2. Quem ficou enxergando outra cópia ganha a sua, dentro dele. Repete porque a cópia também tem dependências.
  for (let mudou = true, voltas = 0; mudou; voltas++) {
    if (voltas > 100) throw new Error(`A árvore de ${pasta} não fecha: há um pacote que depende dele mesmo em outra versão`);
    mudou = false;
    for (const local of alcancados(nova, "").locais) {
      const daRaiz = origem.get(local) as string;
      for (const { nome } of arestas(nova.packages[local], local === "")) {
        const quer = resolver(raiz, daRaiz, nome);
        const tem = resolver(nova, local, nome);
        if (!quer || (tem && origem.get(tem) === quer)) continue;
        const novo = `${local ? `${local}/` : ""}${NM}${nome}`;
        if (origem.has(novo)) throw new Error(`Dois pacotes querem o mesmo lugar: ${novo}`);
        por(novo, quer);
        for (const dentro of usados) if (dentro.startsWith(`${quer}/${NM}`)) por(novo + dentro.slice(quer.length), dentro);
        mudou = true;
      }
    }
  }

  const { locais } = alcancados(nova, "");
  nova.packages = Object.fromEntries(
    Object.entries(nova.packages)
      .filter(([local]) => locais.has(local))
      .sort(([a], [b]) => a.localeCompare(b, "en")),
  );
  marcar(nova);
  return nova;
}

const descrever = (p: Pacote | undefined) => p?.version ?? "ausente";

/** O que impede a produção de instalar o que os testes instalaram. Lista vazia = pode publicar. */
export function conferirTravas(pasta: string, manifesto: Manifesto, raiz: Trava, trava: Trava): string[] {
  const erros = [
    ...diferencasDoManifesto(pasta, manifesto, raiz.packages[pasta], "trava da raiz"),
    ...diferencasDoManifesto(pasta, manifesto, trava.packages[""], `${pasta}/package-lock.json`),
  ];
  if (!raiz.packages[pasta] || !trava.packages[""]) return erros;

  // Os dois lados andam juntos: o mesmo pedido, do mesmo pacote, tem de chegar ao mesmo pacote.
  const vistos = new Set<string>();
  const fila: Array<[string, string]> = [[pasta, ""]];
  for (let par = fila.pop(); par; par = fila.pop()) {
    const [naRaiz, naTrava] = par;
    const chave = `${naRaiz}\n${naTrava}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const nomes = new Set([...arestas(raiz.packages[naRaiz], naTrava === ""), ...arestas(trava.packages[naTrava], naTrava === "")].map((a) => a.nome));
    for (const nome of nomes) {
      const [a, b] = [resolver(raiz, naRaiz, nome), resolver(trava, naTrava, nome)];
      if (!a && !b) continue;
      const [pa, pb] = [raiz.packages[a ?? "-"], trava.packages[b ?? "-"]];
      const de = naTrava || pasta;
      if (!a || !b || pa.version !== pb.version) {
        erros.push(`${de} -> ${nome}: os testes usam ${descrever(pa)}, a produção instalaria ${descrever(pb)}`);
      } else if (pa.integrity !== pb.integrity || pa.resolved !== pb.resolved) {
        erros.push(`${de} -> ${nome}: ${pa.version} nas duas, mas com origem ou conteúdo diferente`);
      } else {
        fila.push([a, b]);
      }
    }
  }

  erros.push(...alcancados(raiz, pasta).faltam.map((f) => `trava da raiz: falta pacote. ${f}`));
  const { locais, faltam } = alcancados(trava, "");
  erros.push(...faltam.map((f) => `${pasta}/package-lock.json: falta pacote. ${f}`));
  for (const local of Object.keys(trava.packages)) {
    if (!locais.has(local)) erros.push(`${pasta}/package-lock.json: ${local} sobra, nada em ${pasta} o usa`);
  }
  return [...new Set(erros)];
}

/**
 * O `npm ci` da produção aceitaria a trava? Ensaio (`--dry-run`) numa pasta fora do repositório: dentro dele o npm acha a raiz.
 * Pega o que a comparação de versões não vê, porque é regra do npm: par que não cabe, `overrides` que só existe na raiz.
 * Trava boa não pede nada à rede.
 */
export function ensaiarInstalacao(manifesto: string, trava: string): string | null {
  const pasta = mkdtempSync(path.join(tmpdir(), "trava-do-deploy-"));
  try {
    copyFileSync(manifesto, path.join(pasta, "package.json"));
    copyFileSync(trava, path.join(pasta, "package-lock.json"));
    // Rodando por `npm run`, as variáveis npm_* apontariam para o repositório.
    const env = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !/^npm_/i.test(nome)));
    // Texto fixo com `shell`: no Windows o npm é um .cmd, que o Node só abre assim.
    const r = spawnSync("npm ci --dry-run --ignore-scripts --no-audit --no-fund", { cwd: pasta, env: env as NodeJS.ProcessEnv, shell: true, encoding: "utf8" });
    return r.status === 0 ? null : (r.stderr || r.stdout || String(r.error ?? "sem saída")).trim();
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

function principal(): void {
  const repo = path.resolve(__dirname, "..", "..");
  const ler = <T>(arquivo: string): T => JSON.parse(readFileSync(path.join(repo, arquivo), "utf8")) as T;
  const raiz = ler<Trava>("package-lock.json");
  const conferir = process.argv.includes("--conferir");
  let reprovou = false;

  for (const pasta of PASTAS) {
    const manifesto = ler<Manifesto>(`${pasta}/package.json`);
    const destino = `${pasta}/package-lock.json`;
    if (!conferir) {
      const nova = gerarTrava(pasta, manifesto, raiz);
      writeFileSync(path.join(repo, destino), `${JSON.stringify(nova, null, 2)}\n`);
      console.log(`${destino}: ${Object.keys(nova.packages).length - 1} pacotes, nas versões da raiz.`);
    }

    const erros = conferirTravas(pasta, manifesto, raiz, ler<Trava>(destino));
    const recusa = erros.length ? null : ensaiarInstalacao(path.join(repo, pasta, "package.json"), path.join(repo, destino));
    if (erros.length) {
      console.error(`${pasta} não instalaria o que os testes usam (${erros.length}):`);
      for (const erro of erros.slice(0, 30)) console.error(`  - ${erro}`);
      if (erros.length > 30) console.error(`  ... e mais ${erros.length - 30}`);
    } else if (recusa) {
      console.error(`As versões de ${pasta} batem, mas o npm ci recusaria a trava:\n\n${recusa}`);
    } else {
      console.log(`${pasta} instala as mesmas versões dos testes.`);
      continue;
    }
    reprovou = true;
  }

  if (!reprovou) return;
  console.error(`\nConserte com:\n\n    ${CONSERTO}\n\ne envie as travas que mudarem. Como funciona: deploy/vercel/README.md`);
  process.exitCode = 1;
}

if (require.main === module) principal();
