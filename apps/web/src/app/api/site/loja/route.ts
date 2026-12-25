import { z } from "zod";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import { humanizeName } from "@/lib/email/invite-copy";
import { midiasPublicasDaLoja } from "@/lib/media-store";
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { formDaLoja, paraGravar, sugestoesDaLoja } from "@/lib/modelos/dados-da-loja";
import { garantirEnderecoDaLoja } from "@/lib/modelos/endereco-da-loja";
import { lerMarca } from "@/lib/modelos/marca";
import { lojaDoSite, recusa, type RespostaDaLoja, type RespostaDoPutDaLoja } from "@/lib/modelos/painel-api";
import { lerPaginaDaLoja } from "@/lib/stores/bio-pages";
import { getOrganizationProfile } from "@/lib/stores/organization-profile";
import { ajustesDoSite, salvarAjustesDoSite, type AjustesDoSite } from "@/lib/stores/site-ajustes";
import { listarPaginas } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SALVAR_POR_MINUTO = 30;
const CORPO_MAX = 64 * 1024;

// Quem limita é o corpo: campo comprido demais cai em `errosDaLoja`, fica como está e é listado.
const texto = z.string().max(CORPO_MAX);
const corpoDoPut = z.strictObject({
  atualizadoEm: z.string().max(60).nullable(),
  form: z.strictObject({
    nome: texto,
    logo: texto.nullable(),
    logoClaro: texto.nullable().optional(),
    icone: texto.nullable().optional(),
    cores: z.strictObject({ principal: texto, destaque: texto, fundo: texto, texto }),
    cnpj: texto,
    endereco: texto,
    whatsapp: texto,
    instagram: texto,
    politicas: z.array(z.strictObject({ nome: texto, url: texto })).max(20),
    pixel: texto,
    ga4: texto,
    retirada: z.strictObject({ nome: texto, prazo: texto }).optional(),
  }),
});

function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** Sem linha no banco, a marca é vazia e não há o que medir. */
function gravado(ajustes: AjustesDoSite | null): Omit<RespostaDaLoja, "sugestoes" | "modelos"> {
  return {
    marca: lerMarca(ajustes?.marca),
    rastreio: ajustes?.rastreio ?? { pixel: null, ga4: null },
    atualizadoEm: ajustes?.atualizadoEm ?? null,
  };
}

const conflito = (): Response => recusa("Outra pessoa salvou antes.", 409, { motivo: "rev" });

/** Linha que nasceu e não recebeu dados (o salvar falhou no meio): ninguém preencheu nada. */
const intocada = (a: AjustesDoSite): boolean => !Object.keys(a.marca).length && !a.rastreio.pixel && !a.rastreio.ga4;

/** GET /api/site/loja — os dados da loja e o que dá para sugerir a partir do link da bio. Não grava. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  try {
    const [ajustes, organizacao, bio, paginas] = await Promise.all([
      ajustesDoSite(tenantId),
      getOrganizationProfile(tenantId),
      lerPaginaDaLoja(tenantId),
      listarPaginas(tenantId),
    ]);
    const atual = gravado(ajustes);
    const sugestoes = sugestoesDaLoja(formDaLoja(atual.marca, atual.rastreio), {
      // Muitas `organizations.name` são o e-mail de quem criou a conta.
      nomeDaOrganizacao: humanizeName(organizacao.storeName),
      bio: bio?.documento ?? null,
    });
    if (sugestoes.nome?.includes("@")) delete sugestoes.nome;
    if (sugestoes.logo && !(await midiasPublicasDaLoja(tenantId, [sugestoes.logo])).has(sugestoes.logo)) {
      delete sugestoes.logo;
    }
    const modelos = [...new Set(paginas.map((p) => p.modelo))];
    return resposta({ ...atual, sugestoes, modelos } satisfies RespostaDaLoja, 200);
  } catch (e) {
    return falhou("api/site/loja GET", tenantId, e, "Não deu pra carregar os dados da loja.");
  }
}

/**
 * PUT /api/site/loja — salva os dados da loja, com trava por `atualizadoEm`. Campo inválido fica como está e sai em
 * `naoSalvos`. Pixel e GA4 pedem `campaign:edit`, como no link da bio: os papéis que passam do guard de módulo
 * (dono, administração, operação) já têm essa permissão.
 */
export async function PUT(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const limitado = await limiteDaLoja("site-loja", tenantId, SALVAR_POR_MINUTO);
  if (limitado) return limitado;

  const bruto = await textoAte(req, CORPO_MAX);
  if (bruto === null) return recusa("Pedido grande demais.", 413);
  const envelope = corpoDoPut.safeParse(lerJson(bruto));
  if (!envelope.success) return recusa("Pedido inválido.", 400, { campo: envelope.error.issues[0]?.path.join(".") || undefined });
  const { atualizadoEm, form } = envelope.data;

  try {
    const ajustes = await ajustesDoSite(tenantId);
    const primeiraVez = atualizadoEm === null && (!ajustes || intocada(ajustes));
    if (!primeiraVez && (ajustes?.atualizadoEm ?? null) !== atualizadoEm) return conflito();
    const atual = gravado(ajustes);
    const { marca, rastreio, naoSalvos } = paraGravar(form, atual);
    for (const campo of ["logo", "logoClaro", "icone"] as const) {
      const id = marca[campo];
      if (id && id !== atual.marca[campo] && !(await midiasPublicasDaLoja(tenantId, [id])).has(id)) {
        return recusa("Imagem inválida. Envie de novo.", 400, { campo });
      }
    }

    let seAtualizadoEm = ajustes?.atualizadoEm ?? null;
    if (!ajustes) {
      // Loja sem linha: nasce com o endereço, e a gravação trava sobre ela. Se já veio preenchida, outra pessoa salvou.
      await garantirEnderecoDaLoja(tenantId);
      const nova = await ajustesDoSite(tenantId);
      if (!nova || !intocada(nova)) return conflito();
      seAtualizadoEm = nova.atualizadoEm;
    }
    const resultado = await salvarAjustesDoSite(tenantId, { marca, rastreio, seAtualizadoEm });
    if (!resultado.ok) {
      if (resultado.motivo === "mudou") return conflito();
      throw new Error(resultado.motivo);
    }

    try {
      invalidarSiteDaLoja(tenantId);
    } catch (e) {
      console.error(`[api/site/loja PUT] ${tenantId}: cache não invalidado: ${(e as Error).message}`);
    }
    const salvo = gravado(await ajustesDoSite(tenantId));
    return resposta({ ...salvo, naoSalvos } satisfies RespostaDoPutDaLoja, 200);
  } catch (e) {
    return falhou("api/site/loja PUT", tenantId, e, "Não deu pra salvar os dados da loja.");
  }
}
