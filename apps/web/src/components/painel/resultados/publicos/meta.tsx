"use client";

import React, { useEffect, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { AVISO_LISTAS_NA_META, painelDaMeta, temListaNaMeta, voltaDaMeta } from "@/lib/jornada/publicos/tela";
import { authenticatedFetch } from "@/lib/supabase/client";

import { BOTAO } from "../funil/alternar";
import { Aviso, gravar, PRINCIPAL, type Recado } from "../rastreamento/comum";

type Props = {
  dados: PublicosDaLoja;
  aoMudar: (dados: PublicosDaLoja) => void;
  recarregar: () => void;
};

/** O que falta agora na Meta, uma etapa por vez. */
export function ConexaoDaMeta({ dados, aoMudar, recarregar }: Props) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [volta, setVolta] = useState<string | null>(null);
  const [recado, setRecado] = useState<Recado>(null);
  const [ocupado, setOcupado] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const { meta, podeMudar } = dados;
  const etapa = painelDaMeta(meta, podeMudar);
  const outras = meta.contas.filter((c) => c.id !== meta.conta?.id);
  const podeTrocar = podeMudar && meta.conexao === "pronta" && outras.length > 0;
  const escolhendo = etapa?.escolher || (podeTrocar && trocando);

  // A volta da conexão (`?meta=`): mostra uma vez e tira o parâmetro do endereço.
  useEffect(() => {
    const url = new URL(window.location.href);
    const frase = voltaDaMeta(url.searchParams.get("meta"));
    if (!url.searchParams.has("meta")) return;
    setVolta(frase);
    url.searchParams.delete("meta");
    window.history.replaceState(null, "", url);
  }, []);

  async function conectar() {
    setOcupado(true);
    setRecado(null);
    try {
      const r = await authenticatedFetch("/api/anuncios/meta/conectar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ publicos: true }),
      });
      const corpo = (await r.json().catch(() => null)) as { authUrl?: unknown; error?: unknown } | null;
      if (!r.ok) setRecado({ erro: true, texto: typeof corpo?.error === "string" ? corpo.error : "Não deu para conectar a Meta. Tente de novo." });
      else if (typeof corpo?.authUrl === "string") return window.location.assign(corpo.authUrl);
      else recarregar();
    } catch {
      setRecado({ erro: true, texto: "Sem conexão. Tente de novo." });
    }
    setOcupado(false);
  }

  async function escolher(contaId: string) {
    if (meta.conta && temListaNaMeta(dados.publicos)) {
      if (!(await pedirConfirmacao({ titulo: "Trocar de conta", texto: AVISO_LISTAS_NA_META, rotulo: "Trocar de conta" }))) return;
    }
    setOcupado(true);
    setRecado(null);
    const r = await gravar("/api/jornada/publicos/meta", { contaId });
    setOcupado(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setVolta(null);
    setTrocando(false);
    setRecado({ erro: false, texto: "Conta escolhida." });
    aoMudar(r.corpo as PublicosDaLoja);
  }

  if (!etapa && !volta && !recado) return folhaDeConfirmacao;
  return (
    <div role="group" aria-label="Meta" className="space-y-2 border-t border-line-200 px-4 py-3 text-13 text-volt-950 sm:px-5">
      {volta && <p role="status" className="pn-aviso rounded-lg px-3 py-2">{volta}</p>}
      {etapa && <p className="[overflow-wrap:anywhere]">{etapa.frase}</p>}
      {etapa?.botao && (
        <button type="button" disabled={ocupado} onClick={conectar} className={PRINCIPAL}>{etapa.botao}</button>
      )}
      {podeTrocar && (
        <button type="button" aria-expanded={trocando} onClick={() => setTrocando(!trocando)} className={BOTAO}>
          {trocando ? "Manter a conta" : "Trocar de conta"}
        </button>
      )}
      {escolhendo && (
        <ul aria-label="Contas de anúncios" className="flex flex-wrap gap-2">
          {(etapa?.escolher ? meta.contas : outras).map((c) => (
            <li key={c.id} className="min-w-0 max-w-full">
              <button type="button" disabled={ocupado} onClick={() => escolher(c.id)} className={`${BOTAO} max-w-full [overflow-wrap:anywhere]`} aria-label={`Usar a conta ${c.nome ?? c.id}`}>
                {c.nome ?? c.id}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Aviso recado={recado} />
      {folhaDeConfirmacao}
    </div>
  );
}
