"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { LEGAL_VERSION } from "@/lib/legal";
import { safeNextPath } from "@/lib/auth/oauth-account";
import {
  getSupabaseBrowserClient,
  googleReturnExpected,
  persistSupabaseSession,
  setActiveTenantId,
  takeOAuthNext,
  tirarSessaoSupabase,
} from "@/lib/supabase/client";
import { setImpersonating } from "@/lib/supabase/troca-no-navegador";
import { CLASSES_DA_PORTA } from "@/lib/painel/auth-classes";

/**
 * Retorno do consentimento do Google.
 *
 * O supabase-js recebe os tokens no fragmento da URL (`#access_token=...`) e os
 * grava sozinho ao inicializar (`detectSessionInUrl`), se foi este navegador que
 * comecou o login (`sessao-no-endereco.ts`). Daqui, so precisamos
 * pedir ao servidor que provisione a conta no primeiro acesso e emita o cookie
 * de sessao — o fragmento nunca chegaria ao servidor por conta propria.
 */
export default function OAuthCallbackPage() {
  const c = CLASSES_DA_PORTA;
  const router = useRouter();
  const [error, setError] = useState("");
  /** Para onde a pessoa ia: vai junto para o login, se ela precisar entrar de novo. */
  const [destino, setDestino] = useState("/painel");
  /** A senha antiga caiu agora. A vendedora não tem a aba Equipe. */
  const [aviso, setAviso] = useState<{ veEquipe: boolean } | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    // Sob StrictMode o effect roda duas vezes; provisionar e um POST, roda uma.
    if (startedRef.current) return;
    startedRef.current = true;

    // Sem resposta, ou com o servidor parado no meio, a sessao que veio do Google pode ja ter caido.
    function parou(mensagem: string) {
      tirarSessaoSupabase(window.localStorage);
      setDestino(safeNextPath(takeOAuthNext()));
      setError(mensagem);
    }

    async function complete() {
      // O erro do provedor chega no fragmento no fluxo implicit, mas o Supabase
      // também o repassa na query em alguns cenários. Checa os dois.
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const queryParams = new URLSearchParams(window.location.search);
      const providerError = hashParams.get("error") ?? queryParams.get("error");

      if (providerError) {
        const code = providerError === "access_denied" ? "oauth_denied" : "oauth_failed";
        router.replace(`/login?error=${code}`);
        return;
      }

      // Tambem antes de usar uma sessao ja guardada: esta pagina so fecha um
      // login com Google que comecou aqui. Quem ja esta dentro (botao Voltar,
      // segunda aba) segue para o painel: quem diz e o servidor, pelo cookie.
      if (!googleReturnExpected()) {
        const jaDentro = await fetch("/api/auth/me").then((r) => r.ok, () => false);
        router.replace(jaDentro ? "/painel" : "/login?error=oauth_failed");
        return;
      }

      const { data, error: sessionError } = await getSupabaseBrowserClient().auth.getSession();

      if (sessionError || !data.session) {
        router.replace("/login?error=oauth_failed");
        return;
      }

      let response: Response;
      try {
        response = await fetch("/api/auth/oauth-complete", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            "Content-Type": "application/json",
          },
          // A versão que a tela de origem exibiu. Só o primeiro acesso a usa —
          // é onde a conta nasce, e sem ela o servidor recusa provisionar.
          body: JSON.stringify({ legalVersion: LEGAL_VERSION }),
        });
      } catch {
        parou("Nao foi possivel falar com o servidor. Tente de novo.");
        return;
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const mensagem = payload.error || "Nao foi possivel concluir seu acesso.";
        if (response.status >= 500) parou(mensagem);
        else setError(mensagem);
        return;
      }

      const payload = await response.json().catch(() => ({}));

      // A troca da senha encerrou a sessao que veio do Google. Sem a nova, o cookie basta.
      if (payload.passwordCancelled) {
        tirarSessaoSupabase(window.localStorage);
        await persistSupabaseSession(payload);
        setDestino(safeNextPath(takeOAuthNext()));
        setAviso({ veEquipe: payload.role !== "seller" });
        return;
      }

      setActiveTenantId(payload.tenantId);
      setImpersonating(false);

      router.replace(safeNextPath(takeOAuthNext()));
      router.refresh();
    }

    // A ida vale uma volta so, com sucesso ou com erro.
    void complete().finally(takeOAuthNext);
  }, [router]);

  if (aviso) {
    return (
      <AuthShell title="Sua senha antiga não vale mais" subtitle="Seu acesso continua pelo Google">
        <div className="space-y-4">
          <p className={c.texto}>
            Esta conta foi aberta com senha, e o cadastro não confere de quem é o e-mail. O Google confirmou que ele é seu. Por
            segurança, cancelamos a senha antiga e a conta saiu dos outros aparelhos.
          </p>
          <p className={c.texto}>
            Quer voltar a entrar com senha? Crie uma nova em “Esqueci a senha”, na tela de entrada.
          </p>
          {aviso.veEquipe && (
            <p className={c.texto}>
              Não foi você que abriu esta conta? Em Configurações, na aba Equipe, confira quem tem acesso à loja.
            </p>
          )}
          <button
            type="button"
            className={c.primario}
            onClick={() => {
              router.replace(destino);
              router.refresh();
            }}
          >
            Ir para o painel
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={error ? "Nao deu para entrar" : "Entrando..."}
      subtitle={error ? "Algo falhou ao concluir seu acesso" : "Confirmando seu acesso com o Google"}
    >
      {error ? (
        <div className="space-y-4">
          <p
            role="alert"
            className={c.erro}
          >
            {error}
          </p>
          <Link
            href={`/login?next=${encodeURIComponent(destino)}`}
            className={c.primario}
          >
            Voltar para o login
          </Link>
        </div>
      ) : (
        <p className={c.texto} aria-live="polite">
          Só um instante — estamos preparando seu painel.
        </p>
      )}
    </AuthShell>
  );
}
