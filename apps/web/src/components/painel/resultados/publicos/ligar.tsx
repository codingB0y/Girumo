"use client";

import React, { useState } from "react";

import { Folha } from "@/components/painel/folha";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { dia, MINIMO, PLATAFORMA, quantasPodemIr, soExcluir, type Plataforma, type PublicoDaTela } from "@/lib/jornada/publicos/tela";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, gravar, PRINCIPAL, type Recado } from "../rastreamento/comum";

const OPCAO = "flex min-h-11 items-center gap-2 text-13 text-volt-950";
const TERMOS = "A loja aceita os termos do Google para listas de clientes.";
const DECLARACAO = "A loja declara que pode usar esta lista em anúncios.";

function Caixa({ texto, gravadoEm, marcada, aoMarcar }: { texto: string; gravadoEm: string | null; marcada: boolean; aoMarcar: (v: boolean) => void }) {
  if (gravadoEm) return <p className="text-13 text-volt-950">{texto.replace(/\.$/, "")}: aceito em {dia(gravadoEm)}.</p>;
  return (
    <label className={OPCAO}>
      <input type="checkbox" className="h-4 w-4 shrink-0" checked={marcada} onChange={(e) => aoMarcar(e.target.checked)} />
      {texto}
    </label>
  );
}

type Props = {
  dados: PublicosDaLoja;
  publico: PublicoDaTela;
  plataforma: Plataforma;
  aoFechar: () => void;
  aoLigar: (dados: PublicosDaLoja) => void;
  aoMudarAjustes: () => void;
};

/** O que vai acontecer, em palavras, antes de a lista sair. */
export function FolhaDeLigar({ dados, publico, plataforma, aoFechar, aoLigar, aoMudarAjustes }: Props) {
  const [termos, setTermos] = useState(false);
  const [declaracao, setDeclaracao] = useState(false);
  const [recado, setRecado] = useState<Recado>(null);
  const [enviando, setEnviando] = useState(false);
  const { nome, o } = PLATAFORMA[plataforma];
  const google = plataforma === "google";
  const faltaTermo = google && !dados.termosDoGoogleEm;
  const faltaDeclarar = !dados.listaDeclaradaEm;
  const pronto = (!faltaTermo || termos) && (!faltaDeclarar || declaracao);
  const uso = publico[plataforma]?.uso;

  async function ligar() {
    setEnviando(true);
    setRecado(null);
    if (faltaTermo || faltaDeclarar) {
      const aviso = { ...(faltaDeclarar ? { lista: true } : {}), ...(faltaTermo ? { termosDoGoogle: true } : {}) };
      const gravado = await gravar("/api/jornada/ajustes", { aviso });
      if (!gravado.ok) return falhou(gravado.erro);
      aoMudarAjustes();
    }
    const r = await gravar("/api/jornada/publicos", { id: publico.id, plataforma, ligado: true });
    if (!r.ok) return falhou(r.erro);
    aoLigar(r.corpo as PublicosDaLoja);
  }
  function falhou(texto: string) {
    setEnviando(false);
    setRecado({ erro: true, texto });
  }

  return (
    <Folha aberta aoFechar={aoFechar} titulo={`Mandar para ${o}`} testId="publicos-ligar" emQualquerLargura>
      <div className="space-y-2 pb-2 text-15 text-volt-950">
        <p className="font-semibold [overflow-wrap:anywhere]">{publico.nome}</p>
        <p>{quantasPodemIr(publico, dados.listaDeclaradaEm)}</p>
        <p>Vai para a conta {google ? "do Google Ads" : "de anúncio da Meta"} que a loja conectou.</p>
        <p>Vai o telefone e o e-mail embaralhados (ninguém lê de volta), nada de nome.</p>
        <p>Nada sai agora: a rodada passa aos 43 minutos de cada hora.</p>
        {google && <p>O Google só usa lista com {MINIMO} pessoas ou mais: abaixo disso ela espera e sai sozinha quando chegar lá.</p>}
        {soExcluir(dados.publicos) ? (
          <p className="pn-aviso rounded-lg px-3 py-2 text-13">Esta conta do {nome} só pode observar e excluir com listas.</p>
        ) : (
          !uso && <p className={AJUDA}>Conta nova ou com pouco gasto só pode observar e excluir.</p>
        )}
        {google && <Caixa texto={TERMOS} gravadoEm={dados.termosDoGoogleEm} marcada={termos} aoMarcar={setTermos} />}
        <Caixa texto={DECLARACAO} gravadoEm={dados.listaDeclaradaEm} marcada={declaracao} aoMarcar={setDeclaracao} />
        <Aviso recado={recado} />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" onClick={aoFechar} className={BOTAO}>Cancelar</button>
          <button type="button" disabled={!pronto || enviando} onClick={ligar} className={PRINCIPAL}>Ligar a lista</button>
        </div>
      </div>
    </Folha>
  );
}
