/**
 * O formulário "Dados da loja" (grava em `site_settings.brand`): o que a tela mostra, o que avisa, o que vai para o
 * banco e o que dá para sugerir a partir do link da bio. Puro: roda no navegador; nada de React, fetch ou Supabase.
 */
import { cnpjValido, type DocumentoBio } from "@/lib/bio/documento";
import { cnpjDoCampo, instagramDoCampo, mascaraDoCnpj } from "@/lib/bio/editor-perfil";

import { caminhoValido } from "./caminho";
import { ID_DE_MIDIA_RE, urlHttps } from "./campos";
import { doOriginal, variaveisDaMarca } from "./marca";
import type { Marca, NomeDaCor } from "./tipos";

export type Rastreio = { pixel: string | null; ga4: string | null };
export type FormDaLoja = {
  nome: string;
  logo: string | null;
  /** Ausente = tela aberta antes de o campo existir: fica o gravado. O mesmo vale para `icone`. */
  logoClaro?: string | null;
  icone?: string | null;
  /** "" = vale a cor do modelo. */
  cores: Record<NomeDaCor, string>;
  cnpj: string;
  endereco: string;
  whatsapp: string;
  instagram: string;
  politicas: { nome: string; url: string }[];
  pixel: string;
  ga4: string;
  /** Ausente = tela aberta antes de o campo existir: fica o gravado. */
  retirada?: { nome: string; prazo: string };
};
export type CampoDaLoja =
  | "nome" | "logo" | "logoClaro" | "icone" | `cores.${NomeDaCor}` | "cnpj" | "endereco" | "whatsapp" | "instagram"
  | `politicas.${number}.nome` | `politicas.${number}.url` | "pixel" | "ga4" | "retirada.nome" | "retirada.prazo";
export type Sugestoes = Partial<
  Record<"nome" | "logo" | "cnpj" | "endereco" | "whatsapp" | "instagram" | "pixel" | "ga4", string>
>;

const CORES: readonly NomeDaCor[] = ["principal", "destaque", "fundo", "texto"];
const COR_RE = /^#[0-9A-Fa-f]{6}$/;
const MAX_POLITICAS = 8;
const WHATSAPP_INVALIDO = "Confira o número. Ex.: 11 90000-0000.";

/** Número com o 55 vira DDD + número; o de outro país aparece com "+". */
function whatsappNaTela(digitos: string | null): string {
  if (!digitos) return "";
  return /^55\d{10,11}$/.test(digitos) ? digitos.slice(2) : `+${digitos}`;
}

export function formDaLoja(marca: Marca, rastreio: Rastreio): FormDaLoja {
  return {
    nome: marca.nome,
    logo: marca.logo,
    logoClaro: marca.logoClaro ?? null,
    icone: marca.icone ?? null,
    cores: { ...marca.cores },
    cnpj: mascaraDoCnpj(marca.cnpj ?? ""),
    endereco: marca.endereco ?? "",
    whatsapp: whatsappNaTela(marca.whatsapp),
    instagram: marca.instagram ?? "",
    politicas: marca.politicas.map((p) => ({ ...p })),
    pixel: rastreio.pixel ?? "",
    ga4: rastreio.ga4 ?? "",
    retirada: { nome: marca.retirada?.nome ?? "", prazo: marca.retirada?.prazo ?? "" },
  };
}

/** O número como vai para o banco (com o 55), ou a mensagem do que está errado. Vazio é `null`. */
function lerNumero(valor: string): { numero: string | null } | { erro: string } {
  const v = valor.trim();
  if (!v) return { numero: null };
  if (/[^\d\s()+.-]/.test(v)) return { erro: "Use só números." };
  const d = v.replace(/\D/g, "");
  const nacional = (n: string) => /^[1-9]{2}(\d{8}|9\d{8})$/.test(n);
  if (v.startsWith("+") && !d.startsWith("55")) {
    // O banco guarda só dígitos: com menos de 12, `lerMarca` leria como número do Brasil e poria o 55.
    return /^\d{12,15}$/.test(d) ? { numero: d } : { erro: "Não dá para salvar esse número de fora do Brasil. Confira o código do país." };
  }
  if (d.length === 8 || d.length === 9) return { erro: "Informe o DDD junto com o número." };
  if (!v.startsWith("+") && nacional(d)) return { numero: `55${d}` };
  return d.startsWith("55") && nacional(d.slice(2)) ? { numero: d } : { erro: WHATSAPP_INVALIDO };
}

/** Caminho da própria loja ou endereço https. */
function lerUrl(valor: string): string | null {
  const v = valor.trim();
  return caminhoValido(v) ? v : urlHttps(v);
}

export function errosDaLoja(form: FormDaLoja): Map<string, string> {
  const erros = new Map<string, string>();
  const avisa = (campo: CampoDaLoja, errado: boolean, mensagem: string) => {
    if (errado) erros.set(campo, mensagem);
  };

  avisa("nome", form.nome.trim().length > 80, "Use no máximo 80 caracteres.");
  for (const c of ["logo", "logoClaro", "icone"] as const) {
    const id = form[c];
    avisa(c, !!id && !ID_DE_MIDIA_RE.test(id), "Imagem inválida. Envie de novo.");
  }
  for (const c of CORES) avisa(`cores.${c}`, !!form.cores[c] && !COR_RE.test(form.cores[c]), "Escolha uma cor.");
  const cnpj = form.cnpj.replace(/[\s./-]/g, "").toUpperCase();
  avisa("cnpj", !!cnpj && !cnpjValido(cnpj), "CNPJ inválido. Confira os números.");
  avisa("endereco", form.endereco.trim().length > 200, "Use no máximo 200 caracteres.");
  const numero = lerNumero(form.whatsapp);
  if ("erro" in numero) erros.set("whatsapp", numero.erro);

  // `instagramDoCampo` corta em 30; aqui o tamanho é conferido antes do corte.
  const perfil = form.instagram
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@+/, "");
  avisa("instagram", perfil.length > 30, "Use no máximo 30 caracteres.");
  avisa("instagram", !/^[A-Za-z0-9._]*$/.test(perfil), "Só letras, números, ponto e _ (sem espaço).");

  let preenchidas = 0;
  form.politicas.forEach((p, i) => {
    const nome = p.nome.trim();
    if (!nome && !p.url.trim()) return;
    if (++preenchidas > MAX_POLITICAS) return void avisa(`politicas.${i}.nome`, true, "Até 8 políticas.");
    avisa(`politicas.${i}.nome`, !nome, "Escreva o nome.");
    avisa(`politicas.${i}.nome`, nome.length > 60, "Use no máximo 60 caracteres.");
    avisa(`politicas.${i}.url`, !lerUrl(p.url), "Use um endereço que comece com https:// ou uma página da loja, como /trocas.");
  });

  if (form.retirada) {
    const nome = form.retirada.nome.trim();
    const prazo = form.retirada.prazo.trim();
    avisa("retirada.nome", !nome && !!prazo, "Escreva como a opção aparece.");
    avisa("retirada.nome", nome.length > 60, "Use no máximo 60 caracteres.");
    avisa("retirada.prazo", prazo.length > 60, "Use no máximo 60 caracteres.");
  }

  avisa("pixel", !/^(\d{5,20})?$/.test(form.pixel.trim()), "O ID do Pixel tem só números (5 a 20).");
  const ga4 = form.ga4.trim().toUpperCase();
  avisa("ga4", ga4.length > 30 || !/^(G-[A-Z0-9]{4,})?$/.test(ga4), "O ID do GA4 começa com G-.");
  return erros;
}

/** O que vai para o banco. Campo com erro fica como está gravado (e sai em `naoSalvos`): o resto salva. */
export function paraGravar(
  form: FormDaLoja,
  atual: { marca: Marca; rastreio: Rastreio },
): { marca: Marca; rastreio: Rastreio; naoSalvos: string[] } {
  const erros = errosDaLoja(form);
  const ou = <T>(campo: CampoDaLoja, novo: () => T, gravado: T): T => (erros.has(campo) ? gravado : novo());
  const { marca, rastreio } = atual;
  const numero = lerNumero(form.whatsapp);
  const politicasComErro = [...erros.keys()].some((campo) => campo.startsWith("politicas."));

  const imagemOpcional = (campo: "logoClaro" | "icone") =>
    form[campo] === undefined ? marca[campo] : ou(campo, () => form[campo] || null, marca[campo]);
  const retiradaComErro = erros.has("retirada.nome") || erros.has("retirada.prazo");
  const nomeDaRetirada = form.retirada?.nome.trim() ?? "";

  return {
    marca: {
      nome: ou("nome", () => form.nome.trim(), marca.nome),
      logo: ou("logo", () => form.logo || null, marca.logo),
      logoClaro: imagemOpcional("logoClaro"),
      icone: imagemOpcional("icone"),
      cores: Object.fromEntries(
        CORES.map((c) => [c, ou(`cores.${c}`, () => form.cores[c].toUpperCase(), marca.cores[c])]),
      ) as Marca["cores"],
      cnpj: ou("cnpj", () => cnpjDoCampo(form.cnpj) || null, marca.cnpj),
      endereco: ou("endereco", () => form.endereco.trim() || null, marca.endereco),
      whatsapp: "numero" in numero ? numero.numero : marca.whatsapp,
      instagram: ou("instagram", () => instagramDoCampo(form.instagram) || null, marca.instagram),
      politicas: politicasComErro
        ? marca.politicas
        : form.politicas.flatMap((p) => {
            const nome = p.nome.trim();
            const url = lerUrl(p.url);
            return nome && url ? [{ nome, url }] : [];
          }),
      retirada: !form.retirada || retiradaComErro
        ? marca.retirada
        : nomeDaRetirada ? { nome: nomeDaRetirada, prazo: form.retirada.prazo.trim() } : null,
    },
    rastreio: {
      pixel: ou("pixel", () => form.pixel.trim() || null, rastreio.pixel),
      ga4: ou("ga4", () => form.ga4.trim().toUpperCase() || null, rastreio.ga4),
    },
    naoSalvos: [...erros.keys()],
  };
}

export type AvisoDeCor = { campo: "principal" | "texto"; cor: string; motivo: string };

/** `variavel`: a do CSS em que a cor aparece escrita sobre o fundo. */
const AVISOS_DE_COR = [
  { campo: "texto", variavel: "texto", frase: "o texto aparece nesta cor, para dar para ler sobre o fundo." },
  {
    campo: "principal",
    variavel: "principal-no-fundo",
    frase: "onde há texto na cor principal sobre o fundo, ele aparece nesta cor. Botões e faixas continuam na cor principal.",
  },
] as const;

/**
 * As cores de texto que vão aparecer diferentes, pela mesma conta da página (`variaveisDaMarca`), modelo a modelo.
 * Cor que a loja não escolheu é a do CSS do modelo; par em que ela não mexeu não avisa.
 */
export function coresQueVaoAparecer(
  cores: Record<NomeDaCor, string>,
  modelos: readonly { nome: string; css: string }[],
): AvisoDeCor[] {
  const escolhida = (c: NomeDaCor) => (COR_RE.test(cores[c]) ? cores[c].toUpperCase() : null);
  return AVISOS_DE_COR.flatMap(({ campo, variavel, frase }) => {
    if (!escolhida(campo) && !escolhida("fundo")) return [];
    const nomesPorCor = new Map<string, string[]>();
    for (const { nome, css } of modelos) {
      const original = doOriginal(css, variavel);
      if (!original) continue;
      const cor = doOriginal(variaveisDaMarca({ cores }, css), variavel) ?? original;
      if (cor !== (escolhida(campo) ?? doOriginal(css, campo))) nomesPorCor.set(cor, [...(nomesPorCor.get(cor) ?? []), nome]);
    }
    return [...nomesPorCor].map(([cor, nomes]) => {
      const onde = nomes.length > 1 ? `Nos modelos ${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : `No modelo ${nomes[0]}`;
      return { campo, cor, motivo: `${onde}, ${frase}` };
    });
  });
}

/** Sugestões tiradas do link da bio, só para o que está vazio no formulário e só o que passa na conferência. */
export function sugestoesDaLoja(
  form: FormDaLoja,
  fontes: { nomeDaOrganizacao: string; bio: DocumentoBio | null },
): Sugestoes {
  const { bio } = fontes;
  let whatsapp = "";
  let endereco = "";
  for (const l of bio?.links ?? []) {
    if (!l.ativo) continue;
    if (l.tipo === "whatsapp") whatsapp ||= whatsappNaTela(l.numero);
    if (l.tipo === "endereco") endereco ||= l.endereco;
  }
  const candidatas: Required<Sugestoes> = {
    nome: (bio?.perfil.nome || fontes.nomeDaOrganizacao).trim(),
    logo: bio?.perfil.logoEscura?.id ?? bio?.perfil.logoClara?.id ?? "",
    cnpj: mascaraDoCnpj(bio?.confere.cnpj ?? ""),
    endereco: endereco.trim(),
    whatsapp,
    instagram: bio?.perfil.instagram ?? "",
    pixel: bio?.rastreio.metaPixelId ?? "",
    ga4: bio?.rastreio.ga4Id ?? "",
  };
  const erros = errosDaLoja({ ...form, ...candidatas, politicas: [] });
  return Object.fromEntries(
    Object.entries(candidatas).filter(([campo, valor]) => valor && !erros.has(campo) && !form[campo as keyof Sugestoes]?.trim()),
  );
}
