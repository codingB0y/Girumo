"use client";

import React, { useEffect, useState } from "react";

import { Folha } from "@/components/painel/folha";
import type { Contagem } from "@/lib/jornada/publicos/montar";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import {
  avisoDoMinimo, dia, frasePendenteDoEnvioNaMeta, PLATAFORMA, quantasPodemIr, soExcluir, textoParaAPolitica, type Plataforma, type PublicoDaTela,
} from "@/lib/jornada/publicos/tela";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, Copiar, gravar, PRINCIPAL, type Recado } from "../rastreamento/comum";

const OPCAO = "flex min-h-11 items-center gap-2 text-13 text-volt-950";
const TERMOS = "A loja aceita os termos do Google para listas de clientes.";
const TERMOS_DA_META = "A loja aceitou os termos de Públicos Personalizados da Meta.";
const DECLARACAO = "A loja declara que pode usar esta lista em anúncios.";

function Caixa({ texto, gravadoEm, marcada, aoMarcar }: { texto: string; gravadoEm: string | null; marcada: boolean; aoMarcar: (v: boolean) => void }) {
  if (gravadoEm) return <p className="text-13 text-volt-950">{texto.replace(/\.$/, "")}: marcado em {dia(gravadoEm)}.</p>;
  return (
    <label className={OPCAO}>
      <input type="checkbox" className="h-4 w-4 shrink-0" checked={marcada} onChange={(e) => aoMarcar(e.target.checked)} />
      {texto}
    </label>
  );
}

/** O texto fica à vista de quem abre: sem área de transferência, dá para copiar à mão. */
function TextoDaPolitica({ plataforma }: { plataforma: Plataforma }) {
  const texto = textoParaAPolitica(plataforma);
  return (
    <details className="rounded-lg border border-line-200 text-13 text-volt-950">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500">
        A política de privacidade da loja precisa contar isto: ver um texto pronto
      </summary>
      <div className="space-y-2 px-3 pb-3">
        <p>{texto}</p>
        <Copiar valor={texto} rotulo="Copiar o texto para a política" />
        <p className={AJUDA}>Quem usa a política pronta das páginas da Girumo não precisa mudar nada.</p>
      </div>
    </details>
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
  const termosEm = google ? dados.termosDoGoogleEm : dados.termosDaMetaEm;
  const faltaTermo = !termosEm;
  const conta = dados.meta.conta;
  const faltaDeclarar = !dados.listaDeclaradaEm;
  const [contadas, setContadas] = useState<number | null>(null);
  const contado: PublicoDaTela = { ...publico, achadas: publico.achadas ?? contadas };
  const pronto = contado.achadas !== null && (!faltaTermo || termos) && (!faltaDeclarar || declaracao);
  const uso = publico[plataforma]?.uso;

  // Lista ainda sem contagem: conta agora, para ninguém ligar sem saber o tamanho.
  const semContagem = publico.achadas === null;
  const regra = JSON.stringify(publico.regra);
  useEffect(() => {
    if (!semContagem) return;
    let valendo = true;
    void gravar("/api/jornada/publicos/contar", { regra: JSON.parse(regra) }, "POST").then((c) => {
      if (!valendo) return;
      if (c.ok) setContadas((c.corpo as Contagem).achadas);
      else setRecado({ erro: true, texto: c.erro });
    });
    return () => {
      valendo = false;
    };
  }, [semContagem, regra]);

  async function ligar() {
    setEnviando(true);
    setRecado(null);
    if (faltaTermo || faltaDeclarar) {
      const termo = google ? { termosDoGoogle: true } : { termosDaMeta: true };
      const aviso = { ...(faltaDeclarar ? { lista: true } : {}), ...(faltaTermo ? termo : {}) };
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
        <p role="status">{contado.achadas === null ? (recado ? null : "Contando quem cumpre a regra…") : quantasPodemIr(contado, dados.listaDeclaradaEm, plataforma)}</p>
        {google ? (
          <>
            <p>Vai para a conta do Google Ads que a loja conectou.</p>
            <p>Vai o telefone e o e-mail embaralhados (ninguém lê de volta), nada de nome.</p>
          </>
        ) : (
          <>
            <p className="[overflow-wrap:anywhere]">Vai para a conta de anúncios {conta ? (conta.nome ?? conta.id) : "escolhida"} da Meta.</p>
            <p>{frasePendenteDoEnvioNaMeta(contado, dados.listaDeclaradaEm)}</p>
          </>
        )}
        <p>Nada sai agora: a rodada passa aos 43 minutos de cada hora.</p>
        <p>{avisoDoMinimo(publico, plataforma)}</p>
        {google &&
          (soExcluir(dados.publicos) ? (
            <p className="pn-aviso rounded-lg px-3 py-2 text-13">Esta conta do {nome} só pode observar e excluir com listas.</p>
          ) : (
            !uso && <p className={AJUDA}>Conta nova ou com pouco gasto só pode observar e excluir.</p>
          ))}
        <TextoDaPolitica plataforma={plataforma} />
        <Caixa texto={google ? TERMOS : TERMOS_DA_META} gravadoEm={termosEm} marcada={termos} aoMarcar={setTermos} />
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
