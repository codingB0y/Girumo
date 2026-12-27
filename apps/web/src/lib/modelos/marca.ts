/**
 * Os dados da loja (`site_settings.brand`), uma vez só para todas as páginas, e as cores dela no CSS do modelo. Puro.
 *
 * O CSS do modelo declara no topo as cores do original: `:root{--marca-principal:#…;…}` (`CORES_DO_CSS`). Aqui sai só o
 * que muda com a cor da loja; loja que não escolheu cor fica com a página igual à original.
 */
import { garante } from "@/lib/bio/cores";
import { parseHex, relativeLuminance } from "@/lib/pages/palette";

import { caminhoValido } from "./caminho";
import { ID_DE_MIDIA_RE, urlHttps } from "./campos";
import type { Marca, NomeDaCor } from "./tipos";

const CORES: readonly NomeDaCor[] = ["principal", "destaque", "fundo", "texto"];
const COR_RE = /^#[0-9A-Fa-f]{6}$/;
const MAX_POLITICAS = 8;

function objeto(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function linha(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function noFormato(v: string, re: RegExp): string | null {
  return re.test(v) ? v : null;
}

/** DDD e número, com ou sem o 55; número de outro país vem com o código dele. */
function lerWhatsapp(v: string): string | null {
  const digitos = v.replace(/\D/g, "");
  return noFormato(/^\d{10,11}$/.test(digitos) && !v.startsWith("+") ? `55${digitos}` : digitos, /^\d{10,15}$/);
}

/** O DDD do WhatsApp da loja, para o exemplo na mensagem de número errado. Sem número do Brasil, 11. */
export const dddDaLoja = (marca: Pick<Marca, "whatsapp">): string => /^55([1-9]{2})\d{8,9}$/.exec(marca.whatsapp ?? "")?.[1] ?? "11";

/** As linhas do endereço dos Dados da loja: a primeira é a rua; o resto, o bairro e a cidade. */
export function linhasDoEndereco(marca: Pick<Marca, "endereco">): string[] {
  return (marca.endereco ?? "").split(/\r?\n/).map((l) => l.trim().replace(/[,;]$/, "")).filter(Boolean);
}

/** O endereço como toda página o escreve. Sem escapar. */
export const enderecoEmUmaLinha = (marca: Pick<Marca, "endereco">): string => linhasDoEndereco(marca).join(", ");

/** Tolerante: o que não está no formato vira vazio, e a página abre igual. Quem salva (M5a) é que recusa. */
export function lerMarca(bruto: unknown): Marca {
  const b = objeto(bruto);
  const cores = objeto(b.cores);
  const politicas = Array.isArray(b.politicas) ? b.politicas : [];
  const retirada = objeto(b.retirada);
  const nomeDaRetirada = linha(retirada.nome, 60);
  return {
    nome: linha(b.nome, 80),
    logo: noFormato(linha(b.logo, 200), ID_DE_MIDIA_RE),
    logoClaro: noFormato(linha(b.logoClaro, 200), ID_DE_MIDIA_RE),
    icone: noFormato(linha(b.icone, 200), ID_DE_MIDIA_RE),
    cores: Object.fromEntries(
      CORES.map((c) => [c, noFormato(linha(cores[c], 7), COR_RE)?.toUpperCase() ?? ""]),
    ) as Marca["cores"],
    cnpj: noFormato(linha(b.cnpj, 20).toUpperCase().replace(/[^0-9A-Z]/g, ""), /^[0-9A-Z]{12}\d{2}$/),
    endereco: linha(b.endereco, 200) || null,
    whatsapp: lerWhatsapp(linha(b.whatsapp, 25)),
    instagram: noFormato(linha(b.instagram, 31).replace(/^@/, ""), /^[A-Za-z0-9._]{1,30}$/),
    politicas: politicas
      .map(objeto)
      .flatMap((p) => {
        const nome = linha(p.nome, 60);
        const url = caminhoValido(p.url) ? p.url : urlHttps(p.url);
        return nome && url ? [{ nome, url }] : [];
      })
      .slice(0, MAX_POLITICAS),
    retirada: nomeDaRetirada ? { nome: nomeDaRetirada, prazo: linha(retirada.prazo, 60) } : null,
  };
}

/** `[texto, fundo]`: todo par passa em 4,5:1. O último só existe em modelo que escreve com a cor principal no fundo. */
const PARES = [
  ["texto", "fundo"],
  ["sobre-principal", "principal"],
  ["sobre-destaque", "destaque"],
  ["principal-no-fundo", "fundo"],
] as const;
const MIN_TEXTO = 4.5;

export function doOriginal(css: string, nome: string): string | null {
  const cor = new RegExp(`--marca-${nome}:(#[0-9A-Fa-f]{6})\\b`).exec(css)?.[1];
  return cor && parseHex(cor) ? cor.toUpperCase() : null;
}

/** As variáveis que mudam, prontas para o `<style>`: só `--marca-*` do modelo com `#RRGGBB`. "" se a loja não escolheu cor. */
export function variaveisDaMarca(marca: Pick<Marca, "cores">, css: string): string {
  if (!CORES.some((c) => COR_RE.test(marca.cores[c]))) return "";
  const cor: Record<string, string> = {};
  for (const c of CORES) cor[c] = noFormato(marca.cores[c], COR_RE) ?? doOriginal(css, c) ?? (c === "texto" ? "#000000" : "#FFFFFF");
  for (const [texto, fundo] of PARES) {
    const original = texto === "principal-no-fundo" ? (doOriginal(css, texto) ? cor.principal : null) : (cor[texto] ?? doOriginal(css, texto));
    // Par que a loja não tocou fica como o original desenhou.
    const tocado = original !== doOriginal(css, texto) || cor[fundo] !== doOriginal(css, fundo);
    if (original && tocado) cor[texto] = garante(original, cor[fundo], MIN_TEXTO);
  }
  const mudou = Object.entries(cor).filter(([nome, valor]) => doOriginal(css, nome) !== valor.toUpperCase());
  return mudou.length ? `:root{${mudou.map(([nome, valor]) => `--marca-${nome}:${valor.toUpperCase()}`).join(";")}}` : "";
}

/** O valor de `var(--marca-<nome>)` na página: o da loja, já com o ajuste do contraste, ou o do original. */
export const corNaPagina = (marca: Pick<Marca, "cores">, css: string, nome: string): string | null =>
  doOriginal(variaveisDaMarca(marca, css), nome) ?? doOriginal(css, nome);

/**
 * O que está atrás do logo: fundo claro, fundo escuro com qualquer cor de marca, ou a cor principal. Neste último decide o
 * texto que o CSS do modelo (`principalDe`) escreve sobre ela.
 */
export type FundoDoLogo = "claro" | "escuro" | { principalDe: string };

/** O texto sobre a cor principal é claro, com as cores da loja aplicadas às do modelo. */
function textoClaroNaPrincipal(marca: Pick<Marca, "cores">, css: string): boolean {
  const luz = (nome: string) => {
    const cor = parseHex(corNaPagina(marca, css, nome) ?? "");
    return cor ? relativeLuminance(cor) : 0;
  };
  return luz("sobre-principal") > luz("principal");
}

/** O logo que aparece nesse fundo (id de mídia). Busca, compartilhar, 404 e o ícone de quem não enviou um usam `marca.logo`. */
export function logoSobre(marca: Pick<Marca, "logo" | "logoClaro" | "cores">, fundo: FundoDoLogo): string | null {
  const escuro = fundo === "escuro" || (typeof fundo === "object" && textoClaroNaPrincipal(marca, fundo.principalDe));
  return (escuro && marca.logoClaro) || marca.logo;
}
