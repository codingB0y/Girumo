import "server-only";
/**
 * O registro de acesso que a lei manda guardar por 6 meses (Marco Civil, art. 15): data, hora e IP de quem entra e de quem usa com
 * a sessão aberta. Sem e-mail, sem nome e sem o navegador. Nada aqui lança: não gravar vai para o log, e a pessoa entra.
 * Spec: docs/superpowers/specs/2026-12-26-registros-de-acesso-design.md.
 */
import { isIP } from "node:net";

import { after } from "next/server";

import { dayBR } from "@/lib/date-br";
import { clientIpFromHeaders } from "@/lib/legal-acceptance";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** `tenantId` nulo: a pessoa não tem loja, ou está no admin. O banco grava a da plataforma. */
type Acesso = { authUserId: string; tenantId: string | null; headers: Headers };

/** Quem entra espera a gravação: o banco lento não pode segurar o login por mais que isto. */
const PRAZO_MS = 3_000;

function ipDoPedido(headers: Headers): string | null {
  const ip = clientIpFromHeaders(headers);
  // IPv6 com zona (`fe80::1%eth0`) passa no `isIP`, o banco recusa, e a mensagem dele levaria o IP para o log.
  return ip && isIP(ip) && !ip.includes("%") ? ip : null;
}

const acusar = (oQue: string, authUserId: string, e: unknown): void =>
  console.error(`[acesso] ${oQue} de ${authUserId} sem registro: ${e instanceof Error ? e.message : String(e)}`);

async function gravar(authUserId: string, tenantId: string | null, ip: string, entrada: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .rpc("record_access", { p_user: authUserId, p_tenant: tenantId, p_ip: ip, p_entry: entrada })
    .abortSignal(AbortSignal.timeout(PRAZO_MS));
  if (error) throw new Error(error.message);
}

/** Senha, cadastro ou Google: um registro por entrada, gravado antes de a resposta sair. */
export async function registrarEntrada({ authUserId, tenantId, headers }: Acesso): Promise<void> {
  try {
    const ip = ipDoPedido(headers);
    if (!ip) throw new Error("o pedido chegou sem IP");
    await gravar(authUserId, tenantId, ip, true);
  } catch (e) {
    acusar("entrada", authUserId, e);
  }
}

/** O que esta instância já mandou gravar hoje. Só poupa idas ao banco: quem garante um por dia é ele. */
let deHoje = { dia: "", vistos: new Set<string>() };

/** Uso com a sessão já aberta: um registro por pessoa, IP e dia, gravado depois da resposta. */
export function registrarUso({ authUserId, tenantId, headers }: Acesso): void {
  // Sem IP não há o que gravar, e a entrada já acusa isso no log.
  const ip = ipDoPedido(headers);
  if (!ip) return;
  const dia = dayBR();
  if (deHoje.dia !== dia) deHoje = { dia, vistos: new Set() };
  const { vistos } = deHoje;
  const chave = `${authUserId} ${ip}`;
  if (vistos.has(chave)) return;
  vistos.add(chave);
  // Não gravou: a próxima chamada tenta de novo.
  const falhou = (e: unknown): void => {
    vistos.delete(chave);
    acusar("uso", authUserId, e);
  };
  try {
    after(() => gravar(authUserId, tenantId, ip, false).catch(falhou));
  } catch (e) {
    falhou(e);
  }
}
