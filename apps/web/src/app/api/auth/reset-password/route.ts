import { NextResponse } from "next/server";
import { IMPERSONATE_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { marcarEmailProvado } from "@/lib/auth/email-provado";
import {
  MENSAGEM_DE_LIMITE,
  mensagemDaNovaSenha,
  metodosDoToken,
  sessaoDeRecuperacao,
  tipoDaFalhaDeLogin,
} from "@/lib/auth/erros-do-auth";
import { revokeSessions } from "@/lib/auth/session-revocation-store";
import { MINIMO_DA_SENHA } from "@/lib/painel/conta";
import { recusarOutroSite } from "@/lib/security/outro-site";
import { createSupabaseAnonClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const falhou = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/auth/reset-password — a senha nova pelo link de "esqueci a senha".
 *
 * Passa pelo servidor, e não direto do navegador ao Supabase, para encerrar também o `dz_session` dos outros aparelhos: o
 * Supabase só encerra as sessões dele. A troca é feita pela sessão do link, e não pela API de admin: valem as regras do Auth.
 */
export async function POST(req: Request) {
  const recusa = recusarOutroSite(req, "senha nova");
  if (recusa) return recusa;

  const token = /^bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return falhou("Este link não vale mais. Peça um novo.", 401);

  const corpo = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const password = corpo?.password;
  if (typeof password !== "string" || password.length < MINIMO_DA_SENHA) {
    return falhou(`A senha precisa de pelo menos ${MINIMO_DA_SENHA} caracteres.`, 400);
  }

  // Cliente descartável: a sessão fica na memória dele. O `setSession` pergunta ao Supabase de quem é o token, e só depois disso
  // o que está escrito nele vale. O segundo valor não renova nada: token vencido é recusado.
  const { auth } = createSupabaseAnonClient();
  const { data, error } = await auth.setSession({ access_token: token, refresh_token: "nao-renova" });
  if (error || !data.user) {
    const tipo = error ? tipoDaFalhaDeLogin(error) : "credencial";
    if (tipo === "limite") return falhou(MENSAGEM_DE_LIMITE, 429);
    if (tipo === "credencial") return falhou("Este link não vale mais. Peça um novo.", 401);
    console.error("[auth] senha nova: Supabase Auth falhou:", error?.status, error?.code);
    return falhou("Não foi possível salvar a senha. Tente de novo.", 503);
  }
  if (!sessaoDeRecuperacao(metodosDoToken(token), Date.now() / 1000)) {
    return falhou("Para criar uma senha nova, peça o link em “Esqueci a senha”.", 403);
  }

  const troca = await auth.updateUser({ password });
  if (troca.error) {
    const tipo = tipoDaFalhaDeLogin(troca.error);
    if (tipo === "indisponivel") console.error("[auth] senha nova: a troca falhou:", troca.error.status, troca.error.code);
    return falhou(mensagemDaNovaSenha(troca.error), tipo === "limite" ? 429 : tipo === "credencial" ? 400 : 503);
  }

  // Só com a senha nova gravada: a de antes pode ser de outra pessoa.
  await marcarEmailProvado(data.user.id, data.user.email);
  try {
    await revokeSessions(data.user.id);
  } catch (erro) {
    // Mesmo trato da aba Conta: a senha já mudou e não há como desfazer; o erro fica no log.
    console.error("[auth] senha nova salva, mas a revogação das sessões falhou:", erro);
  }
  const saida = await auth.signOut({ scope: "global" });
  if (saida.error) console.error("[auth] senha nova salva, mas a sessão do link seguiu aberta:", saida.error.status, saida.error.code);

  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(IMPERSONATE_COOKIE);
  return res;
}
