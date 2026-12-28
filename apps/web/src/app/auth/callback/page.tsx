"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { LEGAL_VERSION } from "@/lib/legal";
import { safeNextPath } from "@/lib/auth/oauth-account";
import { getSupabaseBrowserClient, googleReturnExpected, setActiveTenantId, takeOAuthNext } from "@/lib/supabase/client";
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
  const startedRef = useRef(false);

  useEffect(() => {
    // Sob StrictMode o effect roda duas vezes; provisionar e um POST, roda uma.
    if (startedRef.current) return;
    startedRef.current = true;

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
        setError("Nao foi possivel falar com o servidor. Tente de novo.");
        return;
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        setError(payload.error || "Nao foi possivel concluir seu acesso.");
        return;
      }

      const payload = await response.json().catch(() => ({}));
      setActiveTenantId(payload.tenantId);
      setImpersonating(false);

      router.replace(safeNextPath(takeOAuthNext()));
      router.refresh();
    }

    // A ida vale uma volta so, com sucesso ou com erro.
    void complete().finally(takeOAuthNext);
  }, [router]);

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
            href="/login"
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
