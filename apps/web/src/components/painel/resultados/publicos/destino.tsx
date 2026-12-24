"use client";

import React, { useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { Folha } from "@/components/painel/folha";
import type { Conversoes } from "@/lib/jornada/conversoes/config";
import type { OpcoesDasConversoes, ResultadoDoTeste } from "@/lib/jornada/conversoes/painel";
import { CODIGO_DE_TESTE } from "@/lib/jornada/conversoes/painel";
import {
  confirmacaoDoEnvio, escolhaDoFormulario, formularioDaEscolha, oQueSumiu, semDestino, testePassou, umPixelSo, type FormularioDoEnvio, type SimOuNao,
} from "@/lib/jornada/conversoes/tela";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, CAMPO, gravar, PRINCIPAL, useLeitura, type Recado } from "../rastreamento/comum";

const ehOpcoes = (v: unknown): v is OpcoesDasConversoes => {
  const o = v as Partial<OpcoesDasConversoes> | null;
  return Array.isArray(o?.pixels) && !!o.google;
};
const ROTULO = "block text-15 font-semibold text-volt-950";
const OPCAO = "flex min-h-11 items-center gap-2 text-13 text-volt-950";

function SimNao({ nome, pergunta, valor, aoMudar }: { nome: string; pergunta: string; valor: SimOuNao; aoMudar: (v: SimOuNao) => void }) {
  return (
    <fieldset>
      <legend className={ROTULO}>{pergunta}</legend>
      <div className="flex gap-5">
        {(["sim", "nao"] as const).map((v) => (
          <label key={v} className={OPCAO}>
            <input type="radio" name={nome} className="h-4 w-4" checked={valor === v} onChange={() => aoMudar(v)} />
            {v === "sim" ? "Sim" : "Não"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Formulario({ opcoes, gravado, aoLigar }: { opcoes: OpcoesDasConversoes; gravado: Conversoes | null; aoLigar: () => void }) {
  const [f, setF] = useState<FormularioDoEnvio>(() => formularioDaEscolha(gravado, opcoes));
  const [sumiu] = useState(() => oQueSumiu(gravado, opcoes));
  const [codigo, setCodigo] = useState("");
  const [teste, setTeste] = useState<{ de: string; r: ResultadoDoTeste } | null>(null);
  const [confirmando, setConfirmando] = useState<Conversoes | null>(null);
  const [recado, setRecado] = useState<Recado>(null);
  const [ocupado, setOcupado] = useState(false);
  const { google, pixels } = opcoes;
  const atual = JSON.stringify([f, codigo]);
  const mudar = (m: Partial<FormularioDoEnvio>) => {
    setF({ ...f, ...m });
    setRecado(null);
  };

  if (semDestino(opcoes)) {
    return (
      <p role="status" className="pb-2 text-15 text-volt-950">
        {google.situacao === "sem_resposta"
          ? "O Google não respondeu agora. Tente de novo em alguns minutos."
          : "Não há para onde mandar: a loja não tem pixel com código de acesso numa campanha nem conta do Google Ads conectada."}
      </p>
    );
  }

  async function testar() {
    const lida = escolhaDoFormulario(f, opcoes);
    if ("falta" in lida) return setRecado({ erro: true, texto: lida.falta });
    if (codigo && !CODIGO_DE_TESTE.test(codigo)) return setRecado({ erro: true, texto: "O código de teste começa com TEST." });
    setOcupado(true);
    setRecado(null);
    setTeste(null);
    const r = await gravar("/api/jornada/conversoes/testar", { conversoes: lida.conversoes, ...(codigo ? { codigoDeTeste: codigo } : {}) }, "POST");
    setOcupado(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    setTeste({ de: atual, r: r.corpo as ResultadoDoTeste });
  }

  function pedirParaLigar() {
    const lida = escolhaDoFormulario(f, opcoes);
    if ("conversoes" in lida) setConfirmando(lida.conversoes);
  }

  async function ligar(conversoes: Conversoes) {
    setOcupado(true);
    const r = await gravar("/api/jornada/ajustes", { conversoes });
    setOcupado(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    aoLigar();
  }

  if (confirmando) {
    return (
      <div className="space-y-2 pb-2 text-15 text-volt-950">
        <h3 className="font-semibold">Ligar o envio?</h3>
        {confirmacaoDoEnvio(confirmando, opcoes).map((l) => <p key={l}>{l}</p>)}
        <Aviso recado={recado} />
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" onClick={() => setConfirmando(null)} className={BOTAO}>Voltar</button>
          <button type="button" disabled={ocupado} onClick={() => ligar(confirmando)} className={PRINCIPAL}>Confirmar e ligar</button>
        </div>
      </div>
    );
  }

  const comGoogle = google.situacao === "ok";
  return (
    <div className="space-y-3 pb-2">
      {sumiu.length > 0 && (
        <p role="status" className="pn-aviso rounded-lg px-3 py-2 text-13">
          O que estava escolhido e não existe mais foi limpo: {sumiu.join(", ")}. Confira antes de ligar.
        </p>
      )}
      {pixels.length > 0 ? (
        <label className="block">
          <span className={ROTULO}>Campanha do pixel da Meta</span>
          <select value={f.campanha} onChange={(e) => mudar({ campanha: e.target.value })} className={cn(CAMPO, "mt-1")}>
            <option value="">{umPixelSo(opcoes) ? "A única que a loja tiver" : "Escolha a campanha"}</option>
            {pixels.map((p) => <option key={p.campanhaId} value={p.campanhaId}>{p.nome || p.pixelId}</option>)}
          </select>
        </label>
      ) : (
        <p className={AJUDA}>A loja não tem pixel com código de acesso: a Meta não recebe nada.</p>
      )}
      {comGoogle ? (
        <>
          <label className="block">
            <span className={ROTULO}>Google</span>
            <select value={f.google} onChange={(e) => mudar({ google: e.target.value as FormularioDoEnvio["google"] })} className={cn(CAMPO, "mt-1")}>
              <option value="nao">Não mandar</option>
              <option value="conta">Conta conectada ({google.conta})</option>
            </select>
          </label>
          {f.google === "conta" &&
            ([["contatoBom", "Ação de conversão do Contato bom"], ["venda", "Ação de conversão da Venda paga"]] as const).map(([chave, rotulo]) => (
              <label key={chave} className="block">
                <span className={ROTULO}>{rotulo}</span>
                <select value={f[chave]} onChange={(e) => mudar({ [chave]: e.target.value })} className={cn(CAMPO, "mt-1")}>
                  <option value="">Não mandar</option>
                  {google.acoes.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                </select>
              </label>
            ))}
        </>
      ) : (
        <p role={gravado?.google ? "alert" : undefined} className={gravado?.google ? "text-13 text-danger-700" : AJUDA}>
          {gravado?.google
            ? "Não deu para ler as ações do Google agora: salvar assim tira o Google do envio."
            : "Sem conta do Google Ads conectada e respondendo, o Google não recebe nada."}
        </p>
      )}
      <SimNao nome="yampi-meta" pergunta="O pixel da Meta está configurado dentro da Yampi?" valor={f.yampiMeta} aoMudar={(v) => mudar({ yampiMeta: v })} />
      <SimNao nome="yampi-google" pergunta="O Google Ads está configurado dentro da Yampi?" valor={f.yampiGoogle} aoMudar={(v) => mudar({ yampiGoogle: v })} />
      <p className={AJUDA}>Marcado sim, a Girumo não manda a venda da Yampi para aquela plataforma.</p>
      {pixels.length > 0 && (
        <label className="block">
          <span className={ROTULO}>Código de teste da Meta (TEST…)</span>
          <input value={codigo} maxLength={34} onChange={(e) => { setCodigo(e.target.value.trim()); setRecado(null); }} className={cn(CAMPO, "mt-1")} />
          <span className={cn(AJUDA, "block")}>
            A Meta registra um evento de teste. Enquanto o código estiver gravado na campanha, os eventos de verdade dela também vão para o teste.
          </span>
        </label>
      )}
      <Aviso recado={recado} />
      <div role="status" className="space-y-1 text-13">
        {teste && teste.de === atual &&
          (["meta", "google"] as const).map((p) => (
            <p key={p} className={teste.r[p].ok ? "text-success-700" : "text-danger-700"}>
              {p === "meta" ? "Meta" : "Google"}: {teste.r[p].frase}
            </p>
          ))}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={ocupado} onClick={testar} className={BOTAO}>Testar</button>
        <button type="button" disabled={ocupado || !testePassou(teste?.r ?? null, teste?.de ?? null, atual, pixels.length > 0)} onClick={pedirParaLigar} className={PRINCIPAL}>
          Ligar o envio
        </button>
      </div>
    </div>
  );
}

/** As opções só são lidas quando a folha abre. */
export function FolhaDoDestino({ gravado, aoFechar, aoLigar }: { gravado: Conversoes | null; aoFechar: () => void; aoLigar: () => void }) {
  const opcoes = useLeitura("/api/jornada/conversoes/opcoes", ehOpcoes);
  return (
    <Folha aberta aoFechar={aoFechar} titulo="Escolher para onde vai" testId="publicos-destino" emQualquerLargura fundoFecha={false}>
      {opcoes.falhou ? (
        <ErroDeCarga titulo="Não deu para ler as opções." aoTentarDeNovo={opcoes.carregar} />
      ) : opcoes.dados ? (
        <Formulario opcoes={opcoes.dados} gravado={gravado} aoLigar={aoLigar} />
      ) : (
        <div role="status" aria-label="Carregando as opções" className="pn-skeleton h-72 rounded-xl" />
      )}
    </Folha>
  );
}
