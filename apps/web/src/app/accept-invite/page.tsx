"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { LegalConsentCheckbox } from "@/components/legal/legal-consent";
import { FalarComAGirumo } from "@/components/painel/plano-com-a-gente";
import { LEGAL_VERSION } from "@/lib/legal";
import { CLASSES_DA_PORTA } from "@/lib/painel/auth-classes";
import { MINIMO_DA_SENHA } from "@/lib/painel/conta";
import { persistSupabaseSession } from "@/lib/supabase/client";

/**
 * O código do link sai do endereço na hora e fica nesta aba até ser usado ou recusado: recarregar a página, que é o que o celular faz
 * com a aba esquecida e o que o aviso de termos novos pede, não pode perder um convite que vale.
 */
const CHAVE = "girumo.convite-da-loja";
let codigo = "";
function guardar(novo: string) {
  codigo = novo;
  try {
    if (novo) window.sessionStorage.setItem(CHAVE, novo);
    else window.sessionStorage.removeItem(CHAVE);
  } catch {
    // Navegador sem armazenamento: vale a memória.
  }
}
function guardado(): string {
  try {
    return codigo || (window.sessionStorage.getItem(CHAVE) ?? "");
  } catch {
    return codigo;
  }
}

/** O convite de quem ganhou a loja pelo admin: nome, senha e o aceite dos termos, e a pessoa entra. */
export default function AcceptInvitePage() {
  const c = CLASSES_DA_PORTA;
  const router = useRouter();
  const [tela, setTela] = useState<"abrindo" | "criar" | "nao-vale">("abrindo");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [aceitou, setAceitou] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const abrir = () => {
      const { hash, pathname, search } = window.location;
      const doLink = new URLSearchParams(hash.slice(1)).get("codigo");
      if (doLink) {
        guardar(doLink);
        window.history.replaceState(window.history.state, "", `${pathname}${search}`);
      }
      codigo = guardado();
      setErro("");
      setTela(codigo ? "criar" : "nao-vale");
    };
    abrir();
    // Outro convite aberto nesta mesma aba só muda o fragmento, e o navegador não recarrega a página.
    const outroLink = () => window.location.hash.includes("codigo=") && abrir();
    window.addEventListener("hashchange", outroLink);
    return () => window.removeEventListener("hashchange", outroLink);
  }, []);

  const pronto = tela === "criar" && name.trim().length > 0 && password.length >= MINIMO_DA_SENHA && aceitou;

  async function entrar(event: React.FormEvent) {
    event.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const res = await fetch("/api/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${codigo}` },
        body: JSON.stringify({ name, password, legalVersion: LEGAL_VERSION }),
      });
      const corpo = (await res.json().catch(() => ({}))) as { error?: string; tenantId?: string; accessToken?: string; refreshToken?: string };
      if (res.ok) {
        guardar("");
        await persistSupabaseSession(corpo);
        router.replace("/painel");
        router.refresh();
        return;
      }
      if (res.status === 401) {
        guardar("");
        setTela("nao-vale");
      } else {
        setErro(corpo.error || "Não foi possível salvar a senha. Tente de novo.");
      }
    } catch {
      setErro("Erro de conexão. Tente de novo.");
    }
    setEnviando(false);
  }

  if (tela === "nao-vale") {
    return (
      <AuthShell title="Este convite não vale mais" subtitle="Se você já criou a senha, é só entrar. Se não, peça outro convite.">
        <div className="space-y-4">
          <Link href="/login" className={c.primario}>
            Entrar
          </Link>
          <div className="flex justify-center">
            <FalarComAGirumo sobre="o convite da loja" mensagem="Olá! Meu convite para entrar na loja não vale mais. Pode mandar outro?" />
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Crie sua senha" subtitle="Sua loja já está pronta">
      <form className="space-y-4" onSubmit={entrar}>
        <div>
          <label className={c.rotulo} htmlFor="convite-nome">
            Seu nome
          </label>
          <input
            id="convite-nome"
            placeholder="Ex: Maria da Silva"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            autoComplete="name"
            className={c.campo}
          />
        </div>
        <div>
          <label className={c.rotulo} htmlFor="convite-senha">
            Senha
          </label>
          <input
            id="convite-senha"
            type="password"
            placeholder={`Mínimo ${MINIMO_DA_SENHA} caracteres`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            className={c.campo}
          />
          {password.length > 0 && password.length < MINIMO_DA_SENHA && (
            <p className={c.aviso}>A senha precisa de pelo menos {MINIMO_DA_SENHA} caracteres.</p>
          )}
        </div>
        <LegalConsentCheckbox checked={aceitou} onChange={setAceitou} />
        {erro && (
          <p className={c.erro} role="alert">
            {erro}
          </p>
        )}
        <button type="submit" disabled={enviando || !pronto} className={c.primario}>
          {enviando ? "Entrando..." : "Entrar na minha loja"}
        </button>
      </form>
    </AuthShell>
  );
}
