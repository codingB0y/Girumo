import { z } from "zod";

import type { Ajustes, Aparencia, ChatFlow } from "./tipos";

/**
 * Forma do que o painel grava em `chat_flows` (roteiro, aparência e ajustes).
 *
 * Só no servidor e no painel: este arquivo importa zod e NÃO entra no pacote do navegador
 * (`/chat/c.js` e `/chat/w.js`). O que roda na página do cliente importa de `tipos.ts`,
 * `motor.ts`, `campos.ts`, `resumo.ts` e `dominios.ts`.
 *
 * O roteiro tem dois níveis de regra. Aqui fica a FORMA: chaves, tipos, formato dos ids e
 * um teto folgado (o dobro de `LIMITES`), porque o lojista precisa SALVAR um rascunho
 * incompleto ou acima do limite e ver o que falta. O que barra o "Publicar" é
 * `pendenciasDoRoteiro` (`validar.ts`), que confere o grafo e os `LIMITES`.
 */

/** Limites de publicação. Passou de um deles → pendência `limite` (erro). */
export const LIMITES = {
  nos: 60,
  opcoes: 8,
  fins: 10,
  textoDoNo: 600,
  textoDaOpcao: 80,
  label: 40,
  name: 60,
  tag: 24,
  code: 12,
  rotuloDaSaida: 40,
  url: 500,
  bytesDoRoteiro: 64 * 1024,
} as const;

/** Id público do chat, o que vai na linha de instalação (`data-girumo-chat`). */
export const ID_PUBLICO_RE = /^gw_[a-z0-9]{16}$/;

/** Id de nó e de opção. */
export const ID_DO_ROTEIRO_RE = /^[a-z0-9_]{1,24}$/;

/** Saídas que não são opção: uma opção com um destes ids se confundiria com elas. */
export const SAIDAS_RESERVADAS: readonly string[] = ["next", "sim", "nao"];

/** Letras do chat. `sistema` é a do aparelho; as outras o `c.css` carrega. */
export const LETRAS_DO_CHAT = ["sistema", "lexend", "manrope", "jost"] as const;

/** Tetos dos textos de aparência e ajustes (o painel usa nos campos). */
export const LIMITES_DA_APARENCIA = {
  nome: 60,
  linha: 60,
  textoDoBalao: 40,
  abrirSozinhoMin: 3,
  abrirSozinhoMax: 120,
  horario: 160,
  url: 500,
} as const;

/** O rascunho salva com até o dobro do limite; a pendência `limite` cobra o resto. */
const FOLGA = 2;

// Chaves que todo objeto já tem: `respostas.campos["constructor"]` devolveria uma função.
const IDS_PROIBIDOS = new Set(["__proto__", "constructor"]);

const id = z
  .string()
  .regex(ID_DO_ROTEIRO_RE)
  .refine((v) => !IDS_PROIBIDOS.has(v), "id reservado");

function ehHttps(texto: string): boolean {
  try {
    return new URL(texto).protocol === "https:";
  } catch {
    return false;
  }
}

/** Vazio (ainda não preenchido) ou https. Nunca `javascript:` nem `http:`: vira `href` na conversa. */
const urlHttpsOuVazia = z
  .string()
  .max(LIMITES.url * FOLGA)
  .refine((v) => v === "" || ehHttps(v), "só https");

const textoDoNo = z.string().max(LIMITES.textoDoNo * FOLGA);
const label = z.string().max(LIMITES.label * FOLGA);

const opcao = z.strictObject({ id, text: z.string().max(LIMITES.textoDaOpcao * FOLGA) });

const teste = z.strictObject({ node: id, in: z.array(id).min(1).max(LIMITES.opcoes * FOLGA) });
const condicao = z.strictObject({
  all: z.array(z.strictObject({ any: z.array(teste).min(1).max(8) })).min(1).max(8),
});

const noMensagem = z.strictObject({ id, type: z.literal("mensagem"), text: textoDoNo });
const noPergunta = z.strictObject({
  id,
  type: z.literal("pergunta"),
  text: textoDoNo,
  label,
  options: z.array(opcao).max(LIMITES.opcoes * FOLGA),
});
const noCampo = z.strictObject({
  id,
  type: z.literal("campo"),
  field: z.enum(["nome", "whatsapp", "email", "texto"]),
  text: textoDoNo,
  label,
  // A pessoa pode pular. Em `whatsapp` nunca: o `superRefine` do roteiro recusa.
  opcional: z.boolean().optional(),
});
const noSe = z.strictObject({ id, type: z.literal("se"), when: condicao });
const noFim = z.strictObject({
  id,
  type: z.literal("fim"),
  result: z.enum(["qualificado", "desqualificado"]),
  name: z.string().max(LIMITES.name * FOLGA),
  text: textoDoNo,
  tag: z.string().max(LIMITES.tag * FOLGA).optional(),
  code: z.string().max(LIMITES.code * FOLGA).optional(),
  exit: z
    .strictObject({ label: z.string().max(LIMITES.rotuloDaSaida * FOLGA), url: urlHttpsOuVazia })
    .optional(),
});

const no = z.discriminatedUnion("type", [noMensagem, noPergunta, noCampo, noSe, noFim]);
const aresta = z.strictObject({ from: id, out: id, to: id });

/** Bytes em UTF-8 do JSON do roteiro (o que vai para o banco e para o documento do chat). */
export function bytesDoRoteiro(flow: unknown): number {
  return new TextEncoder().encode(JSON.stringify(flow)).length;
}

/**
 * Forma do roteiro. Ids únicos (nó no roteiro, opção na pergunta) e opção fora das saídas
 * reservadas também são forma: o motor e a validação indexam por id. Campo `whatsapp` com
 * `opcional: true` também é recusado aqui, e por isso `sem-whatsapp` (`validar.ts`) não
 * precisa olhar `opcional`.
 */
export const roteiroSchema: z.ZodType<ChatFlow> = z
  .strictObject({
    v: z.literal(1),
    start: id,
    nodes: z.array(no).max(LIMITES.nos * FOLGA),
    edges: z.array(aresta).max(LIMITES.nos * LIMITES.opcoes * FOLGA),
  })
  .superRefine((flow, ctx) => {
    const vistos = new Set<string>();
    flow.nodes.forEach((n, i) => {
      if (vistos.has(n.id)) ctx.addIssue({ code: "custom", message: "id de nó repetido", path: ["nodes", i, "id"] });
      vistos.add(n.id);
      // Sem o WhatsApp não existe lead: o campo dele não pode ser pulado.
      if (n.type === "campo" && n.field === "whatsapp" && n.opcional === true) {
        ctx.addIssue({ code: "custom", message: "o campo do WhatsApp não pode ser pulado", path: ["nodes", i, "opcional"] });
      }
      if (n.type !== "pergunta") return;
      const opcoes = new Set<string>();
      n.options.forEach((o, j) => {
        if (opcoes.has(o.id) || SAIDAS_RESERVADAS.indexOf(o.id) >= 0) {
          ctx.addIssue({ code: "custom", message: "id de opção repetido ou reservado", path: ["nodes", i, "options", j, "id"] });
        }
        opcoes.add(o.id);
      });
    });
    if (bytesDoRoteiro(flow) > LIMITES.bytesDoRoteiro * FOLGA) {
      ctx.addIssue({ code: "custom", message: "roteiro grande demais", path: [] });
    }
  });

/** Chat novo: o banco guarda `'{}'` e a leitura devolve isto. Cores do mockup genérico. */
export const APARENCIA_PADRAO: Aparencia = {
  nome: "",
  linha: "Atendimento",
  foto: null,
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "sistema",
  balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};

export const AJUSTES_PADRAO: Ajustes = {
  destino: { tipo: "mensagem" },
  deepLink: true,
  abrirWhatsappSozinho: true,
  reconhecerRetorno: true,
  horario: "",
  pixel: { navegador: true, servidor: true },
  googleAds: { conta: null, conversao: null },
  privacidadeUrl: null,
};

// Só #RRGGBB: a cor entra por CSSOM na conversa e nunca como texto de estilo.
const cor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const urlHttps = z.string().max(LIMITES_DA_APARENCIA.url).refine(ehHttps, "só https");

/** Padrão em todo campo: `aparenciaSchema.parse({})` devolve `APARENCIA_PADRAO`. */
export const aparenciaSchema: z.ZodType<Aparencia> = z.strictObject({
  nome: z.string().max(LIMITES_DA_APARENCIA.nome).default(APARENCIA_PADRAO.nome),
  linha: z.string().max(LIMITES_DA_APARENCIA.linha).default(APARENCIA_PADRAO.linha),
  foto: urlHttps.nullable().default(APARENCIA_PADRAO.foto),
  cores: z
    .strictObject({
      topo: cor.default(APARENCIA_PADRAO.cores.topo),
      botoes: cor.default(APARENCIA_PADRAO.cores.botoes),
      respostas: cor.default(APARENCIA_PADRAO.cores.respostas),
    })
    .prefault({}),
  letra: z.enum(LETRAS_DO_CHAT).default(APARENCIA_PADRAO.letra),
  balao: z
    .strictObject({
      ligado: z.boolean().default(APARENCIA_PADRAO.balao.ligado),
      texto: z.string().max(LIMITES_DA_APARENCIA.textoDoBalao).default(APARENCIA_PADRAO.balao.texto),
      lado: z.enum(["direita", "esquerda"]).default(APARENCIA_PADRAO.balao.lado),
      abrirSozinhoSeg: z
        .number()
        .int()
        .min(LIMITES_DA_APARENCIA.abrirSozinhoMin)
        .max(LIMITES_DA_APARENCIA.abrirSozinhoMax)
        .nullable()
        .default(APARENCIA_PADRAO.balao.abrirSozinhoSeg),
      telaCheiaNoCelular: z.boolean().default(APARENCIA_PADRAO.balao.telaCheiaNoCelular),
    })
    .prefault({}),
});

// Número e link vazios são forma válida: o lojista escolhe o destino e preenche depois.
// Quem cobra o preenchimento é a tela de publicar (PR 8).
const destino = z.discriminatedUnion("tipo", [
  z.strictObject({ tipo: z.literal("whatsapp"), numero: z.string().regex(/^(?:\+?[0-9]{10,15})?$/) }),
  z.strictObject({ tipo: z.literal("grupo"), trackedLinkId: z.union([z.literal(""), z.uuid()]) }),
  z.strictObject({ tipo: z.literal("mensagem") }),
]);

/** Padrão em todo campo: `ajustesSchema.parse({})` devolve `AJUSTES_PADRAO`. */
export const ajustesSchema: z.ZodType<Ajustes> = z.strictObject({
  destino: destino.default(AJUSTES_PADRAO.destino),
  deepLink: z.boolean().default(AJUSTES_PADRAO.deepLink),
  abrirWhatsappSozinho: z.boolean().default(AJUSTES_PADRAO.abrirWhatsappSozinho),
  reconhecerRetorno: z.boolean().default(AJUSTES_PADRAO.reconhecerRetorno),
  horario: z.string().max(LIMITES_DA_APARENCIA.horario).default(AJUSTES_PADRAO.horario),
  pixel: z
    .strictObject({
      navegador: z.boolean().default(AJUSTES_PADRAO.pixel.navegador),
      servidor: z.boolean().default(AJUSTES_PADRAO.pixel.servidor),
    })
    .prefault({}),
  // ID da conta do Google Ads (10 dígitos, sem hífen) e ID numérico da ação de conversão.
  googleAds: z
    .strictObject({
      conta: z.string().regex(/^\d{10}$/).nullable().default(AJUSTES_PADRAO.googleAds.conta),
      conversao: z.string().regex(/^\d{1,20}$/).nullable().default(AJUSTES_PADRAO.googleAds.conversao),
    })
    .prefault({}),
  privacidadeUrl: urlHttps.nullable().default(AJUSTES_PADRAO.privacidadeUrl),
});
