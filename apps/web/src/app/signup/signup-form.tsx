"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { LegalConsentCheckbox } from "@/components/legal/legal-consent";
import { SignupProgress } from "@/components/signup-progress";
import { FirstTouchCookie } from "@/components/analytics/first-touch-cookie";
import { planLabel } from "@/lib/billing/plan-catalog";
import { formatarPreco } from "@/lib/billing/plan-display";
import { guardarPlano, planoDaLetra } from "@/lib/billing/plano-escolhido";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { CLASSES_DA_PORTA } from "@/lib/painel/auth-classes";
import { persistSupabaseSession, startGoogleOAuth } from "@/lib/supabase/client";
import { LEGAL_VERSION } from "@/lib/legal";
import { SEGMENTS } from "@/lib/segments";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function SignupForm({ letra }: { letra: string | null }) {
  const c = CLASSES_DA_PORTA;
  const escolhido = planoDaLetra(letra);
  const codigoEscolhido = escolhido?.code ?? null;
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  // Ramo do negócio — opcional de propósito (atrito zero no cadastro).
  const [segment, setSegment] = useState("");

  // Ao abrir a página, antes de qualquer um dos dois cadastros: a oferta do teste lê de lá.
  useEffect(() => {
    if (codigoEscolhido) guardarPlano(codigoEscolhido);
  }, [codigoEscolhido]);

  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  const valid = name.trim().length > 0 && emailOk && password.length >= 6 && acceptedLegal;

  async function signUpWithGoogle() {
    // O mesmo checkbox governa os dois caminhos: criar conta pelo Google sem
    // aceite deixaria o registro de consentimento com um buraco do tamanho do
    // login social. O servidor confere de novo — aqui é só não deixar sair.
    if (!acceptedLegal) {
      setError("Aceite os Termos de Uso e a Política de Privacidade para continuar.");
      return;
    }

    setGoogleLoading(true);
    setError("");
    try {
      await startGoogleOAuth("/painel");
    } catch {
      setError("Não foi possível abrir o cadastro com Google. Tente de novo.");
      setGoogleLoading(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setLoading(true);
    setError("");
    const inviteId = new URLSearchParams(window.location.search).get("convite");
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          legalVersion: LEGAL_VERSION,
          ...(segment ? { segment } : {}),
          // Quem chega pelo botão do e-mail de convite traz o id dele na URL;
          // é com ele que o servidor coloca a pessoa na equipe.
          ...(inviteId ? { inviteId } : {}),
        }),
      });

      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        await persistSupabaseSession(data);
        router.replace("/painel");
        router.refresh();
      } else {
        const data = await response.json().catch(() => ({}));
        setError(data.error || "Não foi possível criar a conta.");
      }
    } catch {
      setError("Erro ao criar conta. Tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Criar sua conta"
      subtitle="7 dias grátis · sem fidelidade · sem multa"
      context="Depois de criar sua conta, você conecta o WhatsApp em 2 minutos e já pode enviar para todos os grupos."
      footer={
        <>
          Já tem conta?{" "}
          <Link
            href="/login"
            className={c.link}
          >
            Entrar
          </Link>
        </>
      }
    >
      <SignupProgress current={1} />
      {escolhido && (
        <p data-testid="plano-escolhido" className="mb-4 text-13 text-volt-950">
          Você escolheu o {planLabel(escolhido)}. {TRIAL_DAYS} dias grátis, depois {formatarPreco(escolhido.priceCents)} por
          mês. Dá para trocar antes de pôr o cartão.
        </p>
      )}
      <form className="space-y-4" onSubmit={submit}>
        <div>
          <label className={c.rotulo} htmlFor="signup-nome">
            Seu nome
          </label>
          <input
            id="signup-nome"
            placeholder="Ex: Maria da Silva"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            autoComplete="name"
            className={c.campo}
          />
        </div>
        <div>
          <label className={c.rotulo} htmlFor="signup-email">
            E-mail
          </label>
          <input
            id="signup-email"
            type="email"
            placeholder="voce@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            className={c.campo}
          />
          {email.length > 0 && !emailOk && (
            <p className={c.aviso}>Digite um e-mail válido.</p>
          )}
        </div>
        <div>
          <label className={c.rotulo} htmlFor="signup-senha">
            Senha
          </label>
          <input
            id="signup-senha"
            type="password"
            placeholder="Mínimo 6 caracteres"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            className={c.campo}
          />
          {password.length > 0 && password.length < 6 && (
            <p className={c.aviso}>A senha precisa de pelo menos 6 caracteres.</p>
          )}
        </div>
        <div>
          {/* Alimenta os packs de conteúdo do painel; quem pular escolhe em Configurações. */}
          <label htmlFor="signup-segment" className={c.rotulo}>
            O que você vende? <span className="font-normal text-slate-600">(opcional)</span>
          </label>
          <select
            id="signup-segment"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className={c.campo}
          >
            <option value="">Escolher depois</option>
            {SEGMENTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <LegalConsentCheckbox checked={acceptedLegal} onChange={setAcceptedLegal} />

        {error && (
          <p
            role="alert"
            className={c.erro}
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading || !valid}
          className={c.primario}
        >
          {loading ? "Criando..." : "Criar conta"}
        </button>

        <p className="pn-porta__ou my-1">ou</p>

        <button
          type="button"
          onClick={signUpWithGoogle}
          disabled={googleLoading}
          className={c.secundario}
        >
          <GoogleIcon />
          {googleLoading ? "Abrindo o Google..." : "Criar conta com Google"}
        </button>

        {/* Na porta da Vitrine o rodapé de privacidade vem do shell — aqui seria a segunda vez. */}
      </form>
      <FirstTouchCookie />
    </AuthShell>
  );
}
