import { z } from "zod";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import { midiasPublicasDaLoja } from "@/lib/media-store";
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { formDaLoja, paraGravar, sugestoesDaLoja } from "@/lib/modelos/dados-da-loja";
import { garantirEnderecoDaLoja } from "@/lib/modelos/endereco-da-loja";
import { lerMarca } from "@/lib/modelos/marca";
import { lojaDoSite, recusa, type RespostaDaLoja, type RespostaDoPutDaLoja } from "@/lib/modelos/painel-api";
import { lerPaginaDaLoja } from "@/lib/stores/bio-pages";
import { getOrganizationProfile } from "@/lib/stores/organization-profile";
import { ajustesDoSite, salvarAjustesDoSite, type AjustesDoSite } from "@/lib/stores/site-ajustes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SALVAR_POR_MINUTO = 30;
const CORPO_MAX = 64 * 1024;

const texto = z.string().max(600);
const corpoDoPut = z.strictObject({
  atualizadoEm: z.string().max(60).nullable(),
  form: z.strictObject({
    nome: texto,
    logo: texto.nullable(),
    cores: z.strictObject({ principal: texto, destaque: texto, fundo: texto, texto }),
    cnpj: texto,
    endereco: texto,
    whatsapp: texto,
    instagram: texto,
    politicas: z.array(z.strictObject({ nome: texto, url: texto })).max(20),
    pixel: texto,
    ga4: texto,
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
function gravado(ajustes: AjustesDoSite | null): Omit<RespostaDaLoja, "sugestoes"> {
  return {
    marca: lerMarca(ajustes?.marca),
    rastreio: ajustes?.rastreio ?? { pixel: null, ga4: null },
    atualizadoEm: ajustes?.atualizadoEm ?? null,
  };
}

const conflito = (): Response => recusa("Outra pessoa salvou antes.", 409, { motivo: "rev" });

/** GET /api/site/loja — os dados da loja e o que dá para sugerir a partir do link da bio. Não grava. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  try {
    const [ajustes, organizacao, bio] = await Promise.all([
      ajustesDoSite(tenantId),
      getOrganizationProfile(tenantId),
      lerPaginaDaLoja(tenantId),
    ]);
    const atual = gravado(ajustes);
    const sugestoes = sugestoesDaLoja(formDaLoja(atual.marca, atual.rastreio), {
      nomeDaOrganizacao: organizacao.storeName,
      bio: bio?.documento ?? null,
    });
    if (sugestoes.logo && !(await midiasPublicasDaLoja(tenantId, [sugestoes.logo])).has(sugestoes.logo)) {
      delete sugestoes.logo;
    }
    return resposta({ ...atual, sugestoes } satisfies RespostaDaLoja, 200);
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
    if ((ajustes?.atualizadoEm ?? null) !== atualizadoEm) return conflito();
    const atual = gravado(ajustes);
    const { marca, rastreio, naoSalvos } = paraGravar(form, atual);
    if (marca.logo && marca.logo !== atual.marca.logo && !(await midiasPublicasDaLoja(tenantId, [marca.logo])).has(marca.logo)) {
      return recusa("Imagem inválida. Envie de novo.", 400, { campo: "logo" });
    }

    let seAtualizadoEm = atualizadoEm;
    if (!ajustes) {
      // Loja sem linha: nasce com o endereço, e a gravação trava sobre ela. Se já veio preenchida, outra pessoa salvou.
      await garantirEnderecoDaLoja(tenantId);
      const nova = await ajustesDoSite(tenantId);
      if (!nova || Object.keys(nova.marca).length || nova.rastreio.pixel || nova.rastreio.ga4) return conflito();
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
