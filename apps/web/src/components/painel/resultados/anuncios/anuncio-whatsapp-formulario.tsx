"use client";

import React, { useEffect, useRef, useState, type FormEvent } from "react";

import {
  LIMITE_DA_MENSAGEM, MENSAGEM_SUGERIDA, PLATAFORMAS,
  type AnuncioLido, type CodigoDeAnuncio, type CorpoDoCodigo, type Plataforma,
} from "@/lib/jornada/anuncio-codigo";
import { cn } from "@/lib/utils";

import { Alternar } from "../funil/alternar";
import { CAMPO, FOCO, NOME_DA_PLATAFORMA, PRIMARIO, ROTULO, SECUNDARIO } from "./anuncio-whatsapp-pecas";

/** O que mudar num código: só o que mudou vai para o servidor. */
export type MudancaDoCodigo = {
  anuncioDoCodigo?: { plataforma: Plataforma; campanha: string; conjunto: string | null; anuncio: string | null; anuncioId: string | null };
  mensagem?: string;
};

const EXATO = "Escreva exatamente como está na plataforma de anúncios, com os mesmos acentos, espaços e símbolos. É assim que a venda cai na campanha certa.";

function CampoDaPlataforma({ valor, aoMudar }: { valor: Plataforma; aoMudar: (p: Plataforma) => void }) {
  return (
    <label className={ROTULO}>
      Plataforma
      <select value={valor} onChange={(e) => aoMudar(e.target.value as Plataforma)} className={CAMPO}>
        {PLATAFORMAS.map((p) => (
          <option key={p} value={p}>{NOME_DA_PLATAFORMA[p]}</option>
        ))}
      </select>
    </label>
  );
}

function CampoDeNome({ rotulo, valor, aoMudar, obrigatorio }: { rotulo: string; valor: string; aoMudar: (v: string) => void; obrigatorio?: boolean }) {
  return (
    <label className={ROTULO}>
      {rotulo}
      {/* Sem `maxLength`: ele cortaria o nome colado sem avisar, e o nome cortado não casa com o gasto. */}
      <input type="text" value={valor} required={obrigatorio} onChange={(e) => aoMudar(e.target.value)} className={CAMPO} />
    </label>
  );
}

function CampoDaMensagem({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  return (
    <label className={ROTULO}>
      Mensagem que a cliente já vem escrevendo (até {LIMITE_DA_MENSAGEM} letras)
      <textarea rows={3} value={valor} maxLength={LIMITE_DA_MENSAGEM} onChange={(e) => aoMudar(e.target.value)} className={cn(CAMPO, "py-2")} />
      <span className="font-normal text-slate-600">O código entra sozinho no fim.</span>
    </label>
  );
}

/** Busca e escolha entre os anúncios que a loja já leu da plataforma. */
function Escolha({ anuncios, escolhido, aoEscolher, aoBuscar }: {
  anuncios: AnuncioLido[];
  escolhido: AnuncioLido | null;
  aoEscolher: (a: AnuncioLido) => void;
  aoBuscar: (texto: string) => void;
}) {
  const [texto, setTexto] = useState("");
  const primeira = useRef(true);
  useEffect(() => {
    // A caixa nasce vazia: a lista também, mesmo que a última busca tenha filtrado.
    if (primeira.current) {
      primeira.current = false;
      aoBuscar("");
      return;
    }
    const espera = setTimeout(() => aoBuscar(texto.trim()), 300);
    return () => clearTimeout(espera);
    // `aoBuscar` é recriada a cada desenho; só o texto dispara a busca.
  }, [texto]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid min-w-0 gap-2">
      <label className={ROTULO}>
        Procurar anúncio pelo nome
        <input type="search" value={texto} maxLength={100} onChange={(e) => setTexto(e.target.value)} className={CAMPO} />
      </label>
      {anuncios.length === 0 ? (
        <p role="status" className="text-13 text-slate-600">Nenhum anúncio com esse nome.</p>
      ) : (
        <ul aria-label="Anúncios já lidos" className="max-h-64 overflow-y-auto rounded-lg border border-line-200">
          {anuncios.map((a) => {
            const marcado = escolhido?.anuncioId === a.anuncioId && escolhido.plataforma === a.plataforma;
            return (
              <li key={`${a.plataforma}:${a.anuncioId}`} className="border-b border-line-200 last:border-b-0">
                <button
                  type="button"
                  aria-pressed={marcado}
                  onClick={() => aoEscolher(a)}
                  className={cn("block min-h-11 w-full px-3 py-2 text-left [overflow-wrap:anywhere]", marcado ? "bg-porta-ativa" : "hover:bg-canvas-100", FOCO)}
                >
                  <span className="block text-15 font-semibold text-volt-950">{a.anuncio}</span>
                  <span className="block text-13 text-slate-600">
                    {NOME_DA_PLATAFORMA[a.plataforma]} · {a.campanha}
                    {a.conjunto ? ` · ${a.conjunto}` : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {escolhido && (
        <p role="status" className="text-13 text-volt-950 [overflow-wrap:anywhere]">
          Escolhido: {escolhido.anuncio} ({escolhido.campanha})
        </p>
      )}
    </div>
  );
}

export function FormularioDeCriar({ anuncios, temLidos, aoBuscar, aoCriar, aoCancelar }: {
  anuncios: AnuncioLido[];
  /** A loja tem anúncio lido? Sem nenhum, só dá para digitar. */
  temLidos: boolean;
  aoBuscar: (texto: string) => void;
  /** Devolve o erro, ou `null` quando criou. */
  aoCriar: (corpo: CorpoDoCodigo) => Promise<string | null>;
  aoCancelar: () => void;
}) {
  const [modo, setModo] = useState<"lista" | "digitar">("lista");
  const [escolhido, setEscolhido] = useState<AnuncioLido | null>(null);
  const escolher = (a: AnuncioLido) => {
    setEscolhido(a);
    setErro("");
  };
  const [plataforma, setPlataforma] = useState<Plataforma>("meta");
  const [campanha, setCampanha] = useState("");
  const [anuncio, setAnuncio] = useState("");
  const [mensagem, setMensagem] = useState(MENSAGEM_SUGERIDA);
  const [erro, setErro] = useState("");
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  const daLista = temLidos && modo === "lista";

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    if (daLista && !escolhido) return setErro("Escolha um anúncio da lista.");
    if (!daLista && !campanha.trim()) return setErro("Escreva o nome da campanha.");
    enviando.current = true;
    setOcupado(true);
    setErro("");
    const falha = await aoCriar(
      daLista && escolhido
        ? { ...escolhido, mensagem }
        : { plataforma, campanha: campanha.trim(), anuncio: anuncio.trim() || null, mensagem },
    );
    enviando.current = false;
    setOcupado(false);
    if (falha) setErro(falha);
  }

  return (
    <form aria-label="Criar código" noValidate onChange={() => setErro("")} onSubmit={(e) => void enviar(e)} className="grid min-w-0 gap-3 rounded-lg border border-line-200 p-3.5">
      {temLidos && (
        <div>
          <Alternar rotulo="Como informar o anúncio" opcoes={[["lista", "Escolher da lista"], ["digitar", "Digitar o nome"]]} atual={modo} aoEscolher={setModo} />
        </div>
      )}
      {daLista ? (
        <Escolha anuncios={anuncios} escolhido={escolhido} aoEscolher={escolher} aoBuscar={aoBuscar} />
      ) : (
        <>
          <p className="text-13 text-slate-600">{EXATO}</p>
          <CampoDaPlataforma valor={plataforma} aoMudar={setPlataforma} />
          <CampoDeNome rotulo="Nome da campanha" valor={campanha} aoMudar={setCampanha} obrigatorio />
          <CampoDeNome rotulo="Nome do anúncio (opcional)" valor={anuncio} aoMudar={setAnuncio} />
        </>
      )}
      <CampoDaMensagem valor={mensagem} aoMudar={setMensagem} />
      <p role="alert" className="text-13 font-medium text-danger-700 empty:hidden">{erro}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={ocupado} className={PRIMARIO}>Criar código</button>
        <button type="button" onClick={aoCancelar} className={SECUNDARIO}>Cancelar</button>
      </div>
    </form>
  );
}

export function FormularioDeEditar({ codigo, aoSalvar, aoFechar }: {
  codigo: CodigoDeAnuncio;
  aoSalvar: (mudanca: MudancaDoCodigo) => Promise<string | null>;
  aoFechar: () => void;
}) {
  const [plataforma, setPlataforma] = useState<Plataforma>(codigo.platform);
  const [campanha, setCampanha] = useState(codigo.campaign);
  const [conjunto, setConjunto] = useState(codigo.adset ?? "");
  const [anuncio, setAnuncio] = useState(codigo.ad ?? "");
  const [mensagem, setMensagem] = useState(codigo.message ?? "");
  const [erro, setErro] = useState("");
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    if (!campanha.trim()) return setErro("Escreva o nome da campanha.");
    const novo = { plataforma, campanha: campanha.trim(), conjunto: conjunto.trim() || null, anuncio: anuncio.trim() || null };
    const trocouAnuncio =
      novo.plataforma !== codigo.platform || novo.campanha !== codigo.campaign || novo.conjunto !== codigo.adset || novo.anuncio !== codigo.ad;
    const trocouMensagem = mensagem.trim() !== (codigo.message ?? "");
    if (!trocouAnuncio && !trocouMensagem) return aoFechar();
    enviando.current = true;
    setOcupado(true);
    setErro("");
    const falha = await aoSalvar({
      // O id da plataforma é do anúncio antigo: nome trocado à mão fica sem ele.
      ...(trocouAnuncio && { anuncioDoCodigo: { ...novo, anuncioId: null } }),
      ...(trocouMensagem && { mensagem: mensagem.trim() }),
    });
    enviando.current = false;
    setOcupado(false);
    if (falha) setErro(falha);
    else aoFechar();
  }

  return (
    <form aria-label={`Editar o código ${codigo.code}`} noValidate onChange={() => setErro("")} onSubmit={(e) => void enviar(e)} className="grid min-w-0 gap-3 rounded-lg border border-line-200 p-3.5">
      <p className="text-13 text-slate-600">O código {codigo.code} não muda. Se trocar o anúncio, as vendas dele passam a contar no anúncio novo.</p>
      <p className="text-13 text-slate-600">{EXATO}</p>
      <CampoDaPlataforma valor={plataforma} aoMudar={setPlataforma} />
      <CampoDeNome rotulo="Nome da campanha" valor={campanha} aoMudar={setCampanha} obrigatorio />
      <CampoDeNome rotulo="Nome do conjunto (opcional)" valor={conjunto} aoMudar={setConjunto} />
      <CampoDeNome rotulo="Nome do anúncio (opcional)" valor={anuncio} aoMudar={setAnuncio} />
      <CampoDaMensagem valor={mensagem} aoMudar={setMensagem} />
      <p className="text-13 text-slate-600">Mudou a mensagem? Troque também no anúncio: a Girumo não mexe na plataforma.</p>
      <p role="alert" className="text-13 font-medium text-danger-700 empty:hidden">{erro}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" aria-disabled={ocupado} className={PRIMARIO}>Salvar</button>
        <button type="button" onClick={aoFechar} className={SECUNDARIO}>Cancelar</button>
      </div>
    </form>
  );
}
