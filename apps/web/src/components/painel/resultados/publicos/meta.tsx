"use client";

import React, { useEffect, useRef, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { painelDaMeta, perguntaDaConta, voltaDaMeta } from "@/lib/jornada/publicos/tela";
import { authenticatedFetch } from "@/lib/supabase/client";

import { BOTAO } from "../funil/alternar";
import { Aviso, gravar, PRINCIPAL, type Recado } from "../rastreamento/comum";

type Props = {
  dados: PublicosDaLoja;
  aoMudar: (dados: PublicosDaLoja) => void;
  recarregar: () => void;
};

/** Pede a conexão que escreve e sai para a Meta. A tela inteira e a travada pelo plano usam o mesmo. */
export async function conectarAMeta(setOcupado: (v: boolean) => void, setRecado: (r: Recado) => void, recarregar: () => void) {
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

/** O que falta agora na Meta, uma etapa por vez. */
export function ConexaoDaMeta({ dados, aoMudar, recarregar }: Props) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [volta, setVolta] = useState<string | null>(null);
  const [recado, setRecado] = useState<Recado>(null);
  const [ocupado, setOcupado] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const [focarFrase, setFocarFrase] = useState(false);
  const frase = useRef<HTMLParagraphElement>(null);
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

  // Os botões das contas somem depois de escolher: o foco vai para a frase que diz a conta.
  useEffect(() => {
    if (!focarFrase) return;
    frase.current?.focus();
    setFocarFrase(false);
  }, [focarFrase]);

  const conectar = () => conectarAMeta(setOcupado, setRecado, recarregar);

  async function escolher(contaId: string) {
    const texto = perguntaDaConta(dados.publicos, meta.contas.find((c) => c.id === contaId)?.nome ?? contaId);
    if (texto) {
      const titulo = meta.conta ? "Trocar de conta" : "Escolher a conta";
      if (!(await pedirConfirmacao({ titulo, texto, rotulo: titulo }))) return;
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
    setFocarFrase(true);
  }

  if (!etapa && !volta && !recado) return folhaDeConfirmacao;
  return (
    <div role="group" aria-label="Meta" className="space-y-2 border-t border-line-200 px-4 py-3 text-13 text-volt-950 sm:px-5">
      {volta && meta.conexao !== "nao_liberada" && <p role="status" className="pn-aviso rounded-lg px-3 py-2">{volta}</p>}
      {etapa && <p ref={frase} tabIndex={-1} className="[overflow-wrap:anywhere]">{etapa.frase}</p>}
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
