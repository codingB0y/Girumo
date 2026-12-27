/**
 * Os campos de um modelo viram esquema, leitura e lista do que falta para publicar. Tudo sai de `partes`, então o
 * formulário e a validação nunca divergem. Puro: roda no servidor e no editor.
 *
 * O esquema confere FORMA e teto, e deixa salvar rascunho incompleto. O que trava publicar é `pendencias`.
 */
import { z } from "zod";

import { lerVideo } from "@/lib/bio/video";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";

import { caminhoValido, PEDACO_RE } from "./caminho";
import { ALT_MAX, BLOCO, blocoVazio, EXEMPLO_RE, ID_DE_MIDIA_RE, LINK_RECUSADO, linksAceitos, SKU_RE } from "./rico/blocos";
import { PARTE_RE } from "./secoes";
import type { BlocoRico, Campo, Conteudo, ItemDeLista, Modelo, Parte, Pendencia, ValorDeCampo } from "./tipos";

export { EXEMPLO_RE, ID_DE_MIDIA_RE };
export const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MENSAGEM_MAX = 300;
const URL_MAX = 500;

/** `https:` inteiro, sem usuário e senha; o `href` normalizado, ou null. */
export function urlHttps(bruto: unknown): string | null {
  if (typeof bruto !== "string") return null;
  let u: URL;
  try {
    u = new URL(bruto.trim());
  } catch {
    return null;
  }
  return u.protocol === "https:" && !u.username && !u.password && u.href.length <= URL_MAX ? u.href : null;
}

function normalizado(ler: (v: string) => string | null, mensagem: string) {
  return z.string().transform((v, ctx) => {
    const lido = ler(v);
    if (lido === null) ctx.addIssue({ code: "custom", message: mensagem });
    return lido ?? "";
  });
}

/** O link do vídeo como fica guardado: normalizado, "" para vazio, null para o que o campo não aceita. */
export function linkDoVideo(texto: string, so?: "arquivo"): string | null {
  if (!texto.trim()) return "";
  const lido = lerVideo(texto);
  return lido && (!so || lido.video.tipo === so) ? lido.href : null;
}

const FOCO = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable().optional();
const FOTO = z.union([
  z.object({ midia: z.string().regex(ID_DE_MIDIA_RE), foco: FOCO, alt: z.string().max(ALT_MAX) }),
  z.object({ exemplo: z.string().regex(EXEMPLO_RE), foco: FOCO, alt: z.string().max(ALT_MAX).optional() }),
]);
const LINK = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("pagina"), caminho: z.string().refine(caminhoValido, "Escolha uma página da loja."), parte: z.string().regex(PARTE_RE, "Escolha uma parte da página.").optional() }),
  z.object({ tipo: z.literal("grupo"), campanha: z.string().regex(UUID_RE) }),
  z.object({ tipo: z.literal("whatsapp"), mensagem: z.string().max(MENSAGEM_MAX).optional() }),
  z.object({ tipo: z.literal("produto"), slug: z.string().max(120).regex(PEDACO_RE) }),
  z.object({ tipo: z.literal("url"), url: normalizado(urlHttps, "Use um endereço que comece com https://.") }),
]);
/** Texto de uma linha: quebra colada vira espaço. O de várias guarda `\n`. */
function semQuebra(v: string, linhas: number | undefined): string {
  // Dois passos, e não `\s*[\r\n]+\s*`: aquele é quadrático em texto cheio de espaço.
  return linhas ? v.replace(/\r\n?/g, "\n") : v.replace(/\s+/g, (m) => (/[\r\n]/.test(m) ? " " : m));
}

function esquemaDoCampo(c: Campo): z.ZodType {
  switch (c.tipo) {
    case "texto":
      return z.string().transform((v) => semQuebra(v, c.linhas)).pipe(z.string().max(c.max, `Até ${c.max} caracteres.`));
    case "foto":
      return FOTO;
    case "video":
      return normalizado((v) => linkDoVideo(v, c.so), c.so ? "Use o link de um arquivo .mp4 ou .webm." : "Use um link do YouTube, do Vimeo ou de um arquivo .mp4 ou .webm.");
    case "link":
      return LINK;
    case "liga":
      return z.boolean();
    case "escolha":
      return z.string().refine((v) => c.opcoes.some((o) => o.valor === v), "Escolha uma das opções.");
    case "produtos":
      return z.array(z.string().regex(SKU_RE)).max(c.max);
    case "chat":
      return z.string().regex(ID_PUBLICO_RE);
    case "campanha":
      return z.string().regex(UUID_RE);
    case "rico":
      return z.array(c.blocos ? BLOCO.refine((b) => c.blocos!.includes(b.tipo), "Este tipo de bloco não entra neste texto.") : BLOCO).max(c.max);
    case "lista":
      return z.array(objetoDosCampos(c.item)).max(c.max);
  }
}

/** O esquema de quem salva. A recusa de link fica só aqui: na leitura, o campo gravado sumiria da página. */
function esquemaDeSalvar(c: Campo): z.ZodType {
  const esquema = esquemaDoCampo(c);
  return c.tipo === "texto" && c.marcas ? esquema.refine((v) => linksAceitos(v as string), LINK_RECUSADO) : esquema;
}

function objetoDosCampos(campos: readonly Campo[]) {
  return z.object(Object.fromEntries(campos.map((c) => [c.id, esquemaDeSalvar(c).nullable().optional()])));
}

export function camposDoModelo(m: Pick<Modelo, "partes">): Campo[] {
  return m.partes.flatMap((p) => p.campos);
}

export function esquemaDoModelo(m: Modelo): z.ZodType<Conteudo> {
  return objetoDosCampos(camposDoModelo(m)) as unknown as z.ZodType<Conteudo>;
}

function objeto(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function lerCampos(campos: readonly Campo[], bruto: Record<string, unknown>): ItemDeLista {
  const lido: ItemDeLista = {};
  for (const c of campos) {
    if (!Object.hasOwn(bruto, c.id)) continue;
    const v = bruto[c.id];
    if (c.tipo === "lista") {
      if (!Array.isArray(v)) continue;
      lido[c.id] = v.map(objeto).filter((i) => i !== null).slice(0, c.max).map((i) => lerCampos(c.item, i));
      continue;
    }
    // Bloco por bloco: um estragado não leva o texto inteiro.
    if (c.tipo === "rico") {
      const aceito = (b: BlocoRico) => !c.blocos || c.blocos.includes(b.tipo);
      if (Array.isArray(v)) lido[c.id] = v.flatMap((b) => BLOCO.safeParse(b).data ?? []).filter(aceito).slice(0, c.max);
      continue;
    }
    const r = esquemaDoCampo(c).safeParse(v);
    if (r.success) lido[c.id] = r.data as ValorDeCampo;
  }
  return lido;
}

/**
 * O que está no banco, pronto para desenhar. Um campo estragado some sozinho: a página que já está no ar não cai por
 * causa dele. Quem salva usa `esquemaDoModelo`, que recusa.
 */
export function conteudoSeguro(m: Pick<Modelo, "partes">, bruto: unknown): Conteudo {
  return lerCampos(camposDoModelo(m), objeto(bruto) ?? {});
}

/** Página deste modelo mostra produto: tem campo `produtos` (também em lista) ou uma página por produto ou categoria. */
export function modeloVende(m: Modelo): boolean {
  const tem = (campos: readonly Campo[]): boolean => campos.some((c) => c.tipo === "produtos" || (c.tipo === "lista" && tem(c.item)));
  return !m.semSacola && (Boolean(m.filhos) || tem(camposDoModelo(m)));
}

export function valorDe(c: Conteudo | ItemDeLista, campo: string): ValorDeCampo {
  return Object.hasOwn(c, campo) ? c[campo] : null;
}

function vazio(v: ValorDeCampo): boolean {
  return v === null || v === undefined || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
}

/** Os blocos de um campo `rico` já gravado. */
function blocosDe(v: ValorDeCampo | undefined): BlocoRico[] {
  return Array.isArray(v) ? (v as BlocoRico[]).filter((b) => objeto(b) !== null) : [];
}

/** O que um bloco ainda não tem para ir ao ar. */
function faltaNoBloco(b: BlocoRico): Pendencia["motivo"] | null {
  if (b.tipo === "produto") return !b.sku ? "falta" : b.foto && "exemplo" in b.foto ? "exemplo" : null;
  if (b.tipo !== "foto" && b.tipo !== "video") return null;
  if (b.tipo === "video" && !b.video) return "falta";
  const foto = b.tipo === "video" ? b.capa : b.foto;
  if (!foto) return "falta";
  if ("exemplo" in foto) return "exemplo";
  return foto.alt?.trim() ? null : "sem_descricao";
}

type Vistoria = { parte: string; confirmadas: readonly string[]; vistas: Set<string>; achadas: Pendencia[] };

/** `onde` = prefixo com a posição (`fotos.0.`); `chave` = sem ela (`fotos.`), que é o que a promessa usa. */
function vistoriar(campos: readonly Campo[], c: Conteudo | ItemDeLista, onde: string, chave: string, v: Vistoria): void {
  for (const campo of campos) {
    if (campo.tipo === "liga") continue;
    const valor = valorDe(c, campo.id);
    const aponta = (motivo: Pendencia["motivo"], confirmar?: string, confirmacao?: string) =>
      v.achadas.push({
        parte: v.parte, campo: onde + campo.id, nome: campo.nome, motivo,
        ...(confirmar ? { confirmar } : {}), ...(confirmacao ? { confirmacao } : {}),
      });

    if (campo.tipo === "lista" || campo.tipo === "produtos") {
      const quantos = Array.isArray(valor) ? valor.length : 0;
      if (quantos < campo.min && !(campo.opcional && quantos === 0)) {
        aponta("poucos");
        continue;
      }
    } else if (vazio(valor)) {
      if (!campo.opcional) aponta("falta");
      continue;
    }
    if (vazio(valor)) continue;
    // Da lista, só a forma e o teto: o que está errado dentro de um item aponta o campo do item.
    const forma = campo.tipo === "lista" ? z.array(z.record(z.string(), z.unknown())).max(campo.max) : esquemaDoCampo(campo);
    if (!forma.safeParse(valor).success) {
      aponta("invalido");
      continue;
    }
    if (campo.tipo === "rico") {
      const blocos = blocosDe(valor);
      if (blocos.every(blocoVazio)) {
        if (!campo.opcional) aponta("falta");
        continue;
      }
      blocos.forEach((b, i) => {
        const motivo = faltaNoBloco(b);
        const aviso = b.tipo === "video" && motivo === "falta" ? { aviso: "Coloque o vídeo e a capa deste bloco, ou tire o bloco." } : {};
        if (motivo) v.achadas.push({ parte: v.parte, campo: `${onde}${campo.id}.${i}`, nome: campo.nome, motivo, ...aviso });
      });
    }
    if (campo.tipo === "lista") {
      (valor as ItemDeLista[]).forEach((item, i) =>
        vistoriar(campo.item, item, `${onde}${campo.id}.${i}.`, `${chave}${campo.id}.`, v));
    }
    if (campo.tipo === "foto") {
      const foto = valor as { exemplo?: string; alt?: string };
      if (foto.exemplo !== undefined) aponta("exemplo");
      else if (!foto.alt?.trim()) aponta("sem_descricao");
    }
    const promessa = chave + campo.id;
    if ((campo.tipo === "texto" || campo.tipo === "rico") && campo.promessa && !v.confirmadas.includes(promessa) && !v.vistas.has(promessa)) {
      v.vistas.add(promessa);
      aponta("promessa", promessa, campo.tipo === "rico" ? campo.promessa : undefined);
    }
  }
}

/** As fotos da biblioteca no conteúdo, com o caminho do campo (`galeria.0.foto`), dentro das listas também. */
export function fotosDoConteudo(campos: readonly Campo[], c: Conteudo | ItemDeLista, onde = ""): { campo: string; midia: string }[] {
  return campos.flatMap((campo) => {
    const valor = valorDe(c, campo.id);
    if (campo.tipo === "lista") {
      return Array.isArray(valor)
        ? (valor as ItemDeLista[]).flatMap((item, i) => fotosDoConteudo(campo.item, item, `${onde}${campo.id}.${i}.`))
        : [];
    }
    // A foto de um bloco é foto como as outras: é por aqui que a mídia de outra loja é recusada.
    if (campo.tipo === "rico") {
      return (Array.isArray(valor) ? (valor as unknown[]) : []).flatMap((b, i) => {
        const bloco = objeto(b);
        // No bloco de vídeo, a foto é a capa.
        const chave = bloco?.tipo === "video" ? "capa" : bloco?.tipo === "foto" || bloco?.tipo === "produto" ? "foto" : null;
        const midia = chave ? objeto(bloco![chave])?.midia : undefined;
        return typeof midia === "string" ? [{ campo: `${onde}${campo.id}.${i}.${chave}`, midia }] : [];
      });
    }
    const midia = campo.tipo === "foto" ? objeto(valor)?.midia : undefined;
    return typeof midia === "string" ? [{ campo: onde + campo.id, midia }] : [];
  });
}

/** Todo `midia` que já está num rascunho gravado, sem depender dos campos do modelo de hoje. */
export function midiasGravadas(bruto: unknown, achadas = new Set<string>()): Set<string> {
  if (typeof bruto !== "object" || bruto === null) return achadas;
  for (const [chave, v] of Object.entries(bruto)) {
    if (chave === "midia" && typeof v === "string") achadas.add(v);
    else midiasGravadas(v, achadas);
  }
  return achadas;
}

/**
 * Os SKUs de todo campo `produtos` e bloco de produto, também os de dentro de lista: sem repetir, na ordem da tela.
 * `semDados` pula os de `papel: "dados"`, que só dizem algo sobre um produto e não põem nenhum na página.
 */
export function skusDoModelo(m: Modelo, c: Conteudo, o: { semDados?: boolean } = {}): string[] {
  const achados = new Set<string>();
  const andar = (campos: readonly Campo[], dono: Conteudo | ItemDeLista): void => {
    for (const campo of campos) {
      const v = valorDe(dono, campo.id);
      if (!Array.isArray(v)) continue;
      if (campo.tipo === "produtos" && !(o.semDados && campo.papel === "dados")) (v as string[]).forEach((sku) => achados.add(sku));
      if (campo.tipo === "rico") {
        blocosDe(v).forEach((b) => {
          if (b.tipo === "produto" && b.sku) achados.add(b.sku);
        });
      }
      if (campo.tipo === "lista") (v as ItemDeLista[]).forEach((item) => andar(campo.item, item));
    }
  };
  andar(camposDoModelo(m), c);
  return [...achados];
}

/** Os chats escolhidos nas partes que aparecem: é o que liga a página ao chat que pode abrir nela. */
export function chatsDoModelo(m: Modelo, c: Conteudo, escondidas: readonly string[] = []): string[] {
  const fora = escondidasDoModelo(m, escondidas);
  return m.partes
    .filter((p) => !fora.includes(p.id))
    .flatMap((p) => p.campos)
    .flatMap((campo) => {
      const v = campo.tipo === "chat" ? valorDe(c, campo.id) : null;
      return typeof v === "string" && ID_PUBLICO_RE.test(v) ? [v] : [];
    });
}

/** As partes que valem com este conteúdo: as da página de um produto só entram com a opção delas ligada. */
export function partesEmUso(m: Pick<Modelo, "partes">, c: Conteudo): readonly Parte[] {
  return m.partes.filter((p) => !p.doProduto || valorDe(c, p.doProduto.campo) === p.doProduto.valor);
}

/** Só as partes que o modelo deixa esconder. */
export function escondidasDoModelo(m: Modelo, pedidas: readonly string[]): string[] {
  return m.partes.filter((p) => p.podeEsconder && pedidas.includes(p.id)).map((p) => p.id);
}

/**
 * O que trava publicar, na ordem da tela. Parte escondida não conta. `confirmadas` é `site_pages.confirmed`: a
 * promessa dentro de lista é uma só para a lista toda (`beneficios.texto`), porque a posição muda ao reordenar.
 */
export function pendencias(
  m: Modelo,
  c: Conteudo,
  confirmadas: readonly string[],
  escondidas: readonly string[] = [],
): Pendencia[] {
  const fora = escondidasDoModelo(m, escondidas);
  const achadas: Pendencia[] = [];
  const vistas = new Set<string>();
  for (const p of partesEmUso(m, c)) {
    if (!fora.includes(p.id)) vistoriar(p.campos, c, "", "", { parte: p.id, confirmadas, vistas, achadas });
  }
  return achadas;
}
