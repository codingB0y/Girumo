import { textoAte } from "@/lib/chat/api-publica";
import { connectStateSecret } from "@/lib/ig/segredos";
import { assinaturaConfere } from "@/lib/ig/transport/signature";
import { segredoDoAviso } from "@/lib/jornada/conversa/estado";
import { lerAviso, lerEnvelope } from "@/lib/jornada/conversa/ler-aviso";
import { chavesDaLoja, contarMensagem, marcarQueda, marcarVolta, numeroPelaConta } from "@/lib/stores/jornada-whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/** A Zernio corta o aviso em cerca de 125 KB. */
const CORPO_MAX = 160 * 1024;

/** A Zernio desiste em 5 s. O que ficar rodando depois disto termina ou não, e a repetição dá no mesmo. */
const PRAZO_MS = 4_000;

const recebido = () => new Response(null, { status: 202 });
const grandeDemais = () => new Response("Corpo grande demais.", { status: 413 });

/**
 * POST /api/whatsapp/aviso: o aviso de mensagem do WhatsApp do atendimento, da Zernio. Sem sessão (PROVIDER_WEBHOOKS):
 * quem autentica é o HMAC do corpo cru, com segredo próprio (o do Instagram não vale aqui). 202 para tudo que não é
 * nosso, sempre igual, para o endereço não dizer que número está ligado; 500 só quando vale a Zernio repetir, e repetir
 * não conta duas vezes.
 *
 * O corpo tem a conversa da cliente. Ele só existe nas variáveis desta função e em `lerAviso`: nada dele vai para log,
 * erro, tabela ou `after()`. O erro do JSON traz um pedaço do corpo, por isso é engolido.
 */
export async function POST(req: Request): Promise<Response> {
  if (Number(req.headers.get("content-length")) > CORPO_MAX) return grandeDemais();
  try {
    const cru = await textoAte(req, CORPO_MAX);
    if (cru === null) return grandeDemais();
    if (!assinaturaConfere(cru, req.headers.get("x-zernio-signature"), segredoDoAviso(connectStateSecret()))) {
      return new Response("Assinatura inválida.", { status: 401 });
    }
    await noPrazo(tratar(lerJson(cru)));
    return recebido();
  } catch (e) {
    // As stores só lançam "lugar: código"; o que não tem essa forma não é escrito.
    const mensagem = e instanceof Error && /^[a-z_]{1,60}: [\w ó]{1,20}$/.test(e.message) ? e.message : "erro inesperado";
    console.error(`[whatsapp/aviso] ${mensagem}`);
    return new Response("Tente de novo.", { status: 500 });
  }
}

async function noPrazo(tarefa: Promise<void>): Promise<void> {
  let relogio: NodeJS.Timeout | undefined;
  const estouro = new Promise<never>((_, falhar) => {
    relogio = setTimeout(() => falhar(new Error("prazo: estourou")), PRAZO_MS);
  });
  try {
    await Promise.race([tarefa, estouro]);
  } finally {
    clearTimeout(relogio);
  }
}

function lerJson(cru: string): unknown {
  try {
    return JSON.parse(cru);
  } catch {
    return null;
  }
}

async function tratar(corpo: unknown): Promise<void> {
  const envelope = lerEnvelope(corpo);
  if (!envelope) return;
  const numero = await numeroPelaConta(envelope.conta);
  if (!numero) return;
  const { tenantId, id } = numero;
  if (envelope.tipo === "mensagem") {
    const aviso = lerAviso(corpo, tenantId);
    // A liberação da loja e a hora são conferidas no banco, na mesma chamada que conta.
    if (aviso) await contarMensagem(envelope.conta, aviso);
    return;
  }
  // Hora do futuro prenderia o número na situação: nenhum fato de verdade seria mais novo.
  if (!envelope.em || envelope.em.getTime() > Date.now() + 5 * 60_000 || !(await chavesDaLoja(tenantId)).whatsapp) return;
  if (envelope.tipo === "caiu") await marcarQueda(tenantId, id, "desconectou", envelope.em);
  else await marcarVolta(tenantId, id, envelope.em);
}
