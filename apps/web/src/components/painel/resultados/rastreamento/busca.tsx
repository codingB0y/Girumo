"use client";

import React, { useEffect, useRef, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import type { RespostaDaBusca, ResultadoDoTeste } from "@/lib/jornada/busca/testar";
import { haQuanto } from "@/lib/jornada/fontes";

import { AJUDA, Aviso, Cartao, CODIGO, Copiar, PRINCIPAL, useLeitura, type Recado } from "./comum";

const TITULO_DO_CARTAO = "Busca de graça no Google";
const AJUDA_DO_CARTAO = "Quais palavras trazem gente sem anúncio, pelo Search Console do Google.";
const LIGOU = "Pronto, está ligada. A primeira leitura traz até 16 meses e leva algumas horas: chega nas próximas leituras automáticas.";

const ehBusca = (v: unknown): v is RespostaDaBusca => {
  const b = v as Partial<RespostaDaBusca> | null;
  return typeof b?.disponivel === "boolean" && Array.isArray(b.sites);
};

function Passos({ email }: { email: string }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-15 text-volt-950">
      <li>
        Abra{" "}
        <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer" className="font-semibold underline">
          search.google.com/search-console
        </a>{" "}
        e escolha o seu site.
      </li>
      <li>No menu da esquerda: Configurações › Usuários e permissões › Adicionar usuário.</li>
      <li className="space-y-2">
        <span>Cole este e-mail e, em Permissão, escolha &quot;Restrito&quot;.</span>
        <code className={CODIGO}>{email}</code>
        <Copiar valor={email} rotulo="Copiar o e-mail da Girumo" />
      </li>
      <li>Volte aqui e toque em Testar.</li>
    </ol>
  );
}

type Props = { dados: RespostaDaBusca; agora: Date; recado: Recado; testando: boolean; aoTestar: () => void };

export function CartaoDaBusca({ dados, agora, recado, testando, aoTestar }: Props) {
  const { disponivel, email, podeMudar, sites, conexao } = dados;
  return (
    <Cartao titulo={TITULO_DO_CARTAO} ajuda={AJUDA_DO_CARTAO}>
      {!disponivel ? (
        <p className={AJUDA}>Ainda não disponível.</p>
      ) : (
        <>
          {conexao && (
            <div className="space-y-1">
              <p className="break-words text-15 font-semibold text-volt-950">Ligada: {conexao.endereco}</p>
              <p className={AJUDA}>{conexao.lidaEm ? `lida ${haQuanto(conexao.lidaEm, agora)}` : "aguardando a primeira leitura"}</p>
              {conexao.aviso && <p className="text-13 text-danger-700">{conexao.aviso}</p>}
            </div>
          )}
          {!podeMudar ? (
            <p className={AJUDA}>Só o dono ou a administração da loja pode ligar.</p>
          ) : sites.length === 0 ? (
            <p className={AJUDA}>Primeiro cadastre o endereço do site em &quot;Endereços&quot;, nesta página.</p>
          ) : (
            <>
              {email && (
                <details open={conexao?.status !== "ativa"} className="min-w-0">
                  <summary className="min-h-11 cursor-pointer text-15 font-semibold text-volt-950">Como ligar, em 1 minuto</summary>
                  <Passos email={email} />
                </details>
              )}
              <button type="button" onClick={aoTestar} disabled={testando} className={PRINCIPAL}>
                {testando ? "Testando…" : "Testar"}
              </button>
              <Aviso recado={recado} />
            </>
          )}
        </>
      )}
    </Cartao>
  );
}

async function pedirTeste(): Promise<Recado> {
  try {
    const r = await fetch("/api/jornada/busca", { method: "POST" });
    const corpo = (await r.json().catch(() => null)) as (ResultadoDoTeste & { error?: unknown }) | null;
    if (r.ok && corpo) return corpo.ok ? { erro: false, texto: LIGOU } : { erro: true, texto: corpo.texto };
    return { erro: true, texto: typeof corpo?.error === "string" ? corpo.error : "Não deu para testar. Tente de novo." };
  } catch {
    return { erro: true, texto: "Sem conexão. Tente de novo." };
  }
}

/** `dominios`: os sites salvos na tela. Mudaram, o cartão lê de novo. */
export function BuscaDeGraca({ dominios }: { dominios?: string }) {
  const { dados, falhou, carregar } = useLeitura("/api/jornada/busca", ehBusca);
  const [recado, setRecado] = useState<Recado>(null);
  const [testando, setTestando] = useState(false);
  const bloco = useRef<HTMLDivElement>(null);
  const lido = dados !== null;

  const antes = useRef(dominios);
  useEffect(() => {
    if (antes.current !== undefined && antes.current !== dominios) carregar();
    antes.current = dominios;
  }, [dominios, carregar]);

  // O aviso do sino chega com `#busca-de-graca`: o cartão só tem altura depois da leitura.
  useEffect(() => {
    if (!lido || window.location.hash !== "#busca-de-graca") return;
    bloco.current?.scrollIntoView({ block: "center" });
    bloco.current?.focus({ preventScroll: true });
  }, [lido]);

  async function testar() {
    setTestando(true);
    setRecado(null);
    const resultado = await pedirTeste();
    setRecado(resultado);
    setTestando(false);
    if (resultado && !resultado.erro) carregar();
  }

  return (
    <div id="busca-de-graca" ref={bloco} tabIndex={-1} className="min-w-0">
      {falhou ? (
        <ErroDeCarga titulo="Não deu para carregar a busca do Google." aoTentarDeNovo={carregar} />
      ) : dados ? (
        <CartaoDaBusca dados={dados} agora={new Date()} recado={recado} testando={testando} aoTestar={testar} />
      ) : (
        <div role="status" aria-label="Carregando a busca do Google" className="pn-skeleton h-48 rounded-xl" />
      )}
    </div>
  );
}
