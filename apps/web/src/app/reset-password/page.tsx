"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { tirarSessaoSupabase } from "@/lib/supabase/client";
import { abrirLinkDeRecuperacao, type LinkAberto } from "@/lib/supabase/cliente-da-recuperacao";
import { CLASSES_DA_PORTA } from "@/lib/painel/auth-classes";

type EstadoDoLink = "conferindo" | LinkAberto["estado"];

export default function ResetPasswordPage() {
  const c = CLASSES_DA_PORTA;
  const router = useRouter();
  const [link, setLink] = useState<EstadoDoLink>("conferindo");
  /** O token da sessão do link: fica só na memória desta aba. */
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const valid = password.length >= 6 && password === confirmPassword;

  // Link vencido ou já usado (aberto antes em outro aparelho, clicado duas vezes)
  // chega com o erro na URL e sem sessão: o formulário não teria como salvar, e
  // o lojista só descobria no fim, com "Auth session missing!" em inglês.
  // Sessão comum (login por senha ou Google) também não serve: só a aberta pelo
  // link de recuperação, senão o aparelho com a conta aberta troca a senha sem a atual.
  function abrirLink() {
    void abrirLinkDeRecuperacao().then((aberto) => {
      if (aberto.estado === "valido") setToken(aberto.token);
      setLink(aberto.estado);
    });
  }
  useEffect(() => {
    abrirLink();
    // Outro link do e-mail aberto nesta mesma aba só muda o fragmento, e o navegador não recarrega a página.
    const outroLink = () => window.location.hash.includes("token_hash=") && window.location.reload();
    window.addEventListener("hashchange", outroLink);
    return () => window.removeEventListener("hashchange", outroLink);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const { error: motivo } = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 401) setLink("vencido");
        else setError(motivo || "Não foi possível salvar a senha. Tente de novo.");
        setLoading(false);
        return;
      }
    } catch {
      setError("Erro de conexão. Tente de novo.");
      setLoading(false);
      return;
    }

    // A entrada que estava neste navegador também caiu.
    try {
      tirarSessaoSupabase(window.localStorage);
    } catch {
      // localStorage bloqueado: não há sessão guardada.
    }
    router.replace("/login");
    router.refresh();
  }

  if (link === "vencido") {
    return (
      <AuthShell title="Link vencido" subtitle="Este link de recuperação não vale mais">
        <div className="space-y-4">
          <p className={c.texto}>
            O link venceu ou já foi usado. Cada link de recuperação funciona uma vez só e por tempo limitado.
          </p>
          <Link href="/forgot-password" className={c.primario}>
            Pedir um novo link
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (link === "tente-de-novo") {
    return (
      <AuthShell title="Não deu para abrir o link" subtitle="A conexão falhou no meio do caminho">
        <div className="space-y-4">
          <p className={c.texto}>Confira a internet, espere um pouco e tente de novo.</p>
          <button
            type="button"
            className={c.primario}
            onClick={() => {
              setLink("conferindo");
              abrirLink();
            }}
          >
            Tentar de novo
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Nova senha" subtitle="Defina uma senha segura para sua conta">
      <form className="space-y-4" onSubmit={submit}>
        <div>
          <label className={c.rotulo}>Nova senha</label>
          <Input
            type="password"
            placeholder="Minimo 6 caracteres"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            autoFocus
          />
        </div>
        <div>
          <label className={c.rotulo}>Confirmar senha</label>
          <Input
            type="password"
            placeholder="Repita a nova senha"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
          />
        </div>
        {password.length > 0 && password.length < 6 && (
          <p className={c.aviso}>A senha precisa de pelo menos 6 caracteres.</p>
        )}
        {confirmPassword.length > 0 && password !== confirmPassword && (
          <p className={c.aviso}>As senhas precisam ser iguais.</p>
        )}
        {error && <p className={c.erro}>{error}</p>}
        <Button className="w-full" type="submit" disabled={loading || !valid || link !== "valido"}>
          {link === "conferindo" ? "Conferindo o link..." : loading ? "Salvando..." : "Salvar nova senha"}
        </Button>
      </form>
    </AuthShell>
  );
}
