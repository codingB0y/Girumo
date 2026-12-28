"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthShellVitrine as AuthShell } from "@/components/auth/auth-shell-vitrine";
import { Button } from "@/components/ui/button";
import { CLASSES_DA_PORTA } from "@/lib/painel/auth-classes";

type Estado = { tela: "abrindo" | "confirmar" | "vencido" | "de-outra-conta" } | { tela: "feito"; etapa: "atual" | "novo"; email: string };

/** O código do link: sai do endereço na hora, e fica só na memória desta aba. */
let codigo = "";

/**
 * Os dois links da troca de e-mail abrem aqui. A página não confirma sozinha: antivírus de e-mail abre link, e só o botão vale.
 */
export default function ConfirmEmailPage() {
  const c = CLASSES_DA_PORTA;
  const [estado, setEstado] = useState<Estado>({ tela: "abrindo" });
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const abrir = () => {
      const { hash, pathname, search } = window.location;
      const doLink = new URLSearchParams(hash.slice(1)).get("codigo");
      if (doLink) {
        codigo = doLink;
        window.history.replaceState(window.history.state, "", `${pathname}${search}`);
      }
      setErro("");
      setEstado({ tela: codigo ? "confirmar" : "vencido" });
    };
    abrir();
    // O segundo link aberto nesta mesma aba só muda o fragmento, e o navegador não recarrega a página.
    const outroLink = () => window.location.hash.includes("codigo=") && abrir();
    window.addEventListener("hashchange", outroLink);
    return () => window.removeEventListener("hashchange", outroLink);
  }, []);

  async function confirmar() {
    setEnviando(true);
    setErro("");
    try {
      const res = await fetch("/api/auth/confirm-email", { method: "POST", headers: { Authorization: `Bearer ${codigo}` } });
      const corpo = (await res.json().catch(() => ({}))) as { error?: string; etapa?: "atual" | "novo"; email?: string };
      if (res.ok && corpo.etapa && corpo.email) {
        codigo = "";
        setEstado({ tela: "feito", etapa: corpo.etapa, email: corpo.email });
      } else if (res.status === 401 || res.status === 409) {
        codigo = "";
        setEstado({ tela: res.status === 401 ? "vencido" : "de-outra-conta" });
      } else {
        setErro(corpo.error || "Não deu para confirmar. Tente de novo.");
      }
    } catch {
      setErro("Erro de conexão. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  if (estado.tela === "vencido" || estado.tela === "de-outra-conta") {
    const vencido = estado.tela === "vencido";
    return (
      <AuthShell title={vencido ? "Link vencido" : "Não deu para trocar"} subtitle={vencido ? "Este link não vale mais" : "Este e-mail já é usado por outra conta"}>
        <div className="space-y-4">
          <p className={c.texto}>
            {vencido ? "Peça a troca de novo em Configurações, na aba Conta." : "Peça a troca para outro e-mail em Configurações, na aba Conta."}
          </p>
          <Link href="/painel/configuracoes?secao=conta" className={c.primario}>
            Ir para Configurações
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (estado.tela === "feito") {
    const trocou = estado.etapa === "novo";
    return (
      <AuthShell title={trocou ? "Pronto" : "Confirmado"} subtitle={trocou ? "O e-mail da sua conta mudou" : "Falta só mais um passo"}>
        <div className="space-y-4">
          <p className={`${c.texto} break-words`} role="status">
            {trocou ? (
              <>Agora você entra com <strong>{estado.email}</strong>.</>
            ) : (
              <>Agora abra o e-mail que mandamos para <strong>{estado.email}</strong> e toque no botão de lá.</>
            )}
          </p>
          {trocou && (
            <Link href="/painel" className={c.primario}>
              Abrir o painel
            </Link>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirme a troca de e-mail" subtitle="Toque no botão para confirmar">
      <div className="space-y-4">
        {erro && (
          <p className={c.erro} role="alert">
            {erro}
          </p>
        )}
        <Button className="w-full" type="button" onClick={() => void confirmar()} disabled={enviando || estado.tela === "abrindo"}>
          {enviando ? "Confirmando..." : "Confirmar"}
        </Button>
      </div>
    </AuthShell>
  );
}
