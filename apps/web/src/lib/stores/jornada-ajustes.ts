import "server-only";

import { getPublicSiteUrl } from "@/lib/brand";
import {
  funisDaLoja,
  textoDaChave,
  type AjustesDaJornada,
  type RespostasDoAviso,
  type TelefoneDaLoja,
} from "@/lib/jornada/ajustes";
import { lerLinkDaPolitica, TEXTO_PADRAO } from "@/lib/jornada/aviso";
import { EH_DE_PRIVACIDADE } from "@/lib/jornada/aviso-inicial";
import { CODIGO_DE_NINGUEM } from "@/lib/jornada/anuncio-codigo";
import type { Conversoes } from "@/lib/jornada/conversoes/config";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { conversoesDaLoja } from "@/lib/stores/jornada-conversoes";
import { enderecosDaLoja, lerSite, paginasDaLoja, type SiteDaJornada } from "@/lib/stores/jornada-sites";
import { listarPaginas } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que a tela Rastreamento mostra além de `journey_sites`, e a conferência de domínio que é de outra loja.
 * Service-role passa por cima do RLS: o filtro por `tenant_id` é a proteção real.
 */

const MAX_CHATS = 10;
const DIAS_DE_CHAT = 30;
const DIAS_DE_RESPOSTA = 30;

const banco = () => getSupabaseAdmin();

async function linhas<T>(tabela: string, consulta: PromiseLike<unknown>): Promise<T[]> {
  const { data, error } = (await consulta) as { data: T[] | null; error: { code?: string } | null };
  if (error) throw new Error(`${tabela}: ${error.code || "sem código"}`);
  return data ?? [];
}

type Chat = { id: string; settings: { destino?: { tipo?: string; numero?: string } } | null };

const chatsDaLoja = (tenantId: string) =>
  linhas<Chat>(
    "chat_flows",
    banco().from("chat_flows").select("id, settings").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(MAX_CHATS),
  );

/** O chat está no site: alguma conversa, nos últimos 30 dias, aberta de dentro de uma página (`embed_origin`). */
async function temChatNoSite(tenantId: string, chats: Chat[]): Promise<boolean> {
  const desde = new Date(Date.now() - DIAS_DE_CHAT * 86_400_000).toISOString();
  const achadas = await Promise.all(
    chats.map((c) =>
      linhas(
        "chat_sessions",
        banco()
          .from("chat_sessions")
          .select("id")
          .eq("tenant_id", tenantId)
          .eq("flow_id", c.id)
          .gte("created_at", desde)
          .not("embed_origin", "is", null)
          .limit(1),
      ),
    ),
  );
  return achadas.some((l) => l.length > 0);
}

/** Quantos visitantes dos últimos 30 dias estão em cada resposta ao aviso. */
async function respostasDoAviso(tenantId: string): Promise<RespostasDoAviso> {
  const desde = new Date(Date.now() - DIAS_DE_RESPOSTA * 86_400_000).toISOString();
  const [pode, soMedir, semResposta] = await Promise.all(
    ["pode", "so_medir", "sem_resposta"].map(async (resposta) => {
      const { count, error } = await banco()
        .from("journey_visitors")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("consent", resposta)
        // O lugar da visita de anúncio no WhatsApp não é um navegador que viu o aviso.
        .neq("code", CODIGO_DE_NINGUEM)
        .gte("last_seen_at", desde);
      if (error) throw new Error(`journey_visitors: ${error.code || "sem código"}`);
      return count ?? 0;
    }),
  );
  return { pode, soMedir, semResposta };
}

/** A página de texto no ar que fala de privacidade. É só uma sugestão: sem conseguir ler, a tela fica sem ela. */
async function paginaDePrivacidade(tenantId: string): Promise<string | null> {
  try {
    if (!(await getSiteEnabled(tenantId))) return null;
    const pagina = (await listarPaginas(tenantId)).find(
      (p) => p.modelo === "texto" && p.situacao === "no_ar" && EH_DE_PRIVACIDADE.test(`${p.caminho} ${p.nome}`),
    );
    const loja = pagina && (await paginasDaLoja(tenantId));
    return loja ? lerLinkDaPolitica(loja.endereco(pagina.caminho)) : null;
  } catch {
    return null;
  }
}

export async function lerAjustes(tenantId: string, podeMudar: boolean): Promise<AjustesDaJornada> {
  const [site, conversoes, chats, numeros] = await Promise.all([
    lerSite(tenantId),
    conversoesDaLoja(tenantId),
    chatsDaLoja(tenantId),
    linhas<{ phone: string | null }>("instances", banco().from("instances").select("phone").eq("tenant_id", tenantId)),
  ]);
  const [temChat, respostas, paginaDaPolitica, enderecos] = await Promise.all([
    temChatNoSite(tenantId, chats),
    site.aviso?.modo === "aviso" ? respostasDoAviso(tenantId) : null,
    site.aviso?.modo === "aviso" && !site.aviso.link ? paginaDePrivacidade(tenantId) : null,
    enderecosDaLoja(site),
  ]);
  const montado = montar(site, conversoes, podeMudar, temChat, respostas, [
    ...numeros.map((n) => [n.phone, "numero_da_loja"] as const),
    ...chats.map((c) => [c.settings?.destino?.tipo === "whatsapp" ? c.settings.destino.numero : null, "chat"] as const),
  ]);
  return { ...montado, medidos: enderecos.dominios, aviso: { ...montado.aviso, paginaDaPolitica } };
}

function montar(
  site: SiteDaJornada,
  conversoes: Conversoes | null,
  podeMudar: boolean,
  temChat: boolean,
  respostas: RespostasDoAviso | null,
  candidatos: (readonly [string | null | undefined, "numero_da_loja" | "chat"])[],
): Omit<AjustesDaJornada, "medidos"> {
  const telefone = (chave: string): TelefoneDaLoja => ({ chave, texto: textoDaChave(chave) });
  const vistas = new Set(site.telefonesDaLoja);
  const propostos: AjustesDaJornada["telefones"]["propostos"] = [];
  for (const [numero, de] of candidatos) {
    const chave = chaveDoTelefone(numero);
    if (!chave || vistas.has(chave)) continue;
    vistas.add(chave);
    propostos.push({ ...telefone(chave), de });
  }
  return {
    dominios: site.dominios,
    checkout: site.checkout,
    telefones: { salvos: site.telefonesDaLoja.map(telefone), propostos },
    funis: funisDaLoja(site.funis),
    instalacao: {
      temChat,
      chave: site.chave,
      linha: `<script async src="${getPublicSiteUrl()}/j/t.js" data-girumo="${site.chave}"></script>`,
    },
    aviso: {
      ligado: site.aviso?.modo === "aviso",
      texto: site.aviso?.texto || TEXTO_PADRAO,
      link: site.aviso?.link ?? null,
      paginaDaPolitica: null,
      vendaSemVisita: site.aviso?.sem_visita === true,
      listaDeclaradaEm: site.aviso?.declarado_em ?? null,
      termosDoGoogleEm: site.aviso?.termos_google_em ?? null,
      termosDaMetaEm: site.aviso?.termos_meta_em ?? null,
      respostas,
    },
    conversoes,
    podeMudar,
  };
}

const semWww = (host: string) => host.replace(/^www\./, "");

/** Os domínios-pai com duas partes ou mais (`seguro.loja.com.br` → `loja.com.br`, `com.br`). */
function paisDe(host: string): string[] {
  const partes = host.split(".");
  return partes.slice(1, -1).map((_, i) => partes.slice(i + 1).join("."));
}

/**
 * O endereço já é de outra loja? Nos sites autorizados dela (aqui e nos chats), com e sem `www.`, ou no domínio
 * próprio ativo, também como pai ou filho. `host` já passou por `lerDominio`: só letra, número, hífen e ponto.
 */
export async function dominioDeOutraLoja(tenantId: string, host: string): Promise<boolean> {
  const base = semWww(host);
  const par = [base, `www.${base}`];
  const exatos = [...new Set([host, ...par, ...paisDe(base)])];
  const achados = await Promise.all([
    linhas(
      "journey_sites",
      banco().from("journey_sites").select("tenant_id").neq("tenant_id", tenantId).overlaps("allowed_domains", par).limit(1),
    ),
    linhas(
      "chat_flows",
      banco().from("chat_flows").select("tenant_id").neq("tenant_id", tenantId).overlaps("allowed_domains", par).limit(1),
    ),
    linhas(
      "custom_domains",
      banco()
        .from("custom_domains")
        .select("tenant_id")
        .neq("tenant_id", tenantId)
        .eq("status", "active")
        .or(`hostname.in.(${exatos.join(",")}),hostname.like.*.${base}`)
        .limit(1),
    ),
  ]);
  return achados.some((l) => l.length > 0);
}
