"use client";

import React, { useState } from "react";

import type { AjustesDaJornada, CorpoDoAviso } from "@/lib/jornada/ajustes";
import { lerLinkDaPolitica, TEXTO_MAX } from "@/lib/jornada/aviso";
import { textoDasRespostas } from "@/lib/jornada/tela-rastreamento";
import { cn } from "@/lib/utils";

import { BOTAO } from "../funil/alternar";
import { AJUDA, Aviso, CAMPO, Cartao, gravar, PRINCIPAL, VALE_NO_SITE, type Recado } from "./comum";

const EFEITO =
  "Com o aviso ligado, quem não responder deixa de virar evento de anúncio nas páginas e nos links da Girumo (Pixel, Google e envio para a Meta). Vale também para o chat do site e para as vendas. Quem chega direto pelo link do anúncio (/r/) não vê o aviso, então esse clique só conta se a pessoa já tiver respondido Pode.";
const VENDA = "Usar também a venda de quem nunca abriu o site";
const LISTA = "Declaro que posso usar a minha lista de clientes em anúncios.";
const POLITICA = "Tenho uma política de privacidade publicada no link acima.";
const SEM_LINK = "Falta o link da sua política de privacidade. Cole aqui para ele aparecer no aviso.";
const OPCAO = "flex min-h-11 items-center gap-2 text-13 text-volt-950";

/** Como `lib/jornada/medidor/a.ts` desenha no site. Os dois "botões" são o mesmo, e nenhum é clicável. */
function Previa({ texto, link }: { texto: string; link: string }) {
  return (
    <figure aria-label="Prévia do aviso">
      <figcaption className={cn(AJUDA, "mb-1")}>Como o visitante vê, no topo do site:</figcaption>
      <div className="break-words border border-b-[#111] border-line-200 bg-white p-3 text-left text-[14px] leading-[1.4] text-[#111]">
        <div>{texto}</div>
        {lerLinkDaPolitica(link) && <span className="inline-block py-1 underline">Política de privacidade</span>}
        <div className="mt-2 flex gap-2">
          {["Pode", "Só medir a visita"].map((rotulo) => (
            <span key={rotulo} className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-md border border-[#111] bg-white p-2 text-center">
              {rotulo}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

export function AvisoDeCookies({ ajustes, aoSalvar }: { ajustes: AjustesDaJornada; aoSalvar: (a: AjustesDaJornada) => void }) {
  const { aviso, podeMudar } = ajustes;
  const [texto, setTexto] = useState(aviso.texto);
  const [link, setLink] = useState(aviso.link ?? "");
  const [politica, setPolitica] = useState(false);
  const [recado, setRecado] = useState<Recado>(null);
  const [salvando, setSalvando] = useState(false);

  async function mudar(muda: CorpoDoAviso) {
    setSalvando(true);
    const r = await gravar("/api/jornada/ajustes", { aviso: muda });
    setSalvando(false);
    if (!r.ok) return setRecado({ erro: true, texto: r.erro });
    const novos = r.corpo as AjustesDaJornada;
    // Os campos só são repostos quando foram eles que mudaram: marcar uma caixa não apaga o que está sendo escrito.
    if (muda.texto !== undefined) setTexto(novos.aviso.texto);
    if (muda.link !== undefined) setLink(novos.aviso.link ?? "");
    setRecado({ erro: false, texto: VALE_NO_SITE });
    aoSalvar(novos);
  }

  const situacao = (
    <div className="space-y-1">
      <p className="text-15 font-semibold text-volt-950">{aviso.ligado ? "Ligado" : "Desligado"}</p>
      {aviso.respostas && <p className={AJUDA}>{textoDasRespostas(aviso.respostas)}</p>}
    </div>
  );

  if (!podeMudar) {
    return (
      <Cartao titulo="Aviso de cookies">
        {situacao}
        <p className="break-words text-13 text-volt-950">Texto: {aviso.texto}</p>
        <p className="break-all text-13 text-volt-950">Política de privacidade: {aviso.link ?? "sem link"}</p>
        <Previa texto={aviso.texto} link={aviso.link ?? ""} />
        <p className="text-13 text-volt-950">{VENDA}: {aviso.vendaSemVisita ? "sim" : "não"}</p>
        <p className="text-13 text-volt-950">Lista de clientes em anúncios: {aviso.listaDeclaradaEm ? "declarada" : "não declarada"}</p>
      </Cartao>
    );
  }

  return (
    <Cartao titulo="Aviso de cookies">
      {situacao}
      <label className="block">
        <span className="block text-15 font-semibold text-volt-950">Texto do aviso</span>
        <textarea rows={5} maxLength={TEXTO_MAX} value={texto} onChange={(e) => setTexto(e.target.value)} className={cn(CAMPO, "mt-1 py-2")} />
        <span className={cn(AJUDA, "block")}>
          {texto.length}/{TEXTO_MAX}. Mudar o texto pergunta de novo a quem já respondeu.
        </span>
      </label>
      {aviso.ligado && !aviso.link && (
        <div className="space-y-2">
          <p role="status" className="pn-aviso rounded-lg text-13 font-semibold">{SEM_LINK}</p>
          {aviso.paginaDaPolitica && (
            <>
              <p className="break-all text-13 text-volt-950">A loja publicou {aviso.paginaDaPolitica}</p>
              <button type="button" disabled={salvando} onClick={() => mudar({ link: aviso.paginaDaPolitica ?? "" })} className={BOTAO}>
                Usar este endereço
              </button>
            </>
          )}
        </div>
      )}
      <label className="block">
        <span className="block text-15 font-semibold text-volt-950">Link da política de privacidade</span>
        <input type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} className={cn(CAMPO, "mt-1")} />
      </label>
      <Previa texto={texto} link={link} />
      {!aviso.ligado && (
        <>
          <p className={AJUDA}>{EFEITO}</p>
          <label className={OPCAO}>
            <input type="checkbox" className="h-4 w-4 shrink-0" checked={politica} onChange={(e) => setPolitica(e.target.checked)} />
            {POLITICA}
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {aviso.ligado ? (
          <button type="button" disabled={salvando} onClick={() => mudar({ ligado: false })} className={BOTAO}>
            Desligar aviso
          </button>
        ) : (
          <button type="button" disabled={salvando || !politica} onClick={() => mudar({ ligado: true, politica, texto, link })} className={PRINCIPAL}>
            Ligar aviso
          </button>
        )}
        <button type="button" disabled={salvando} onClick={() => mudar({ texto, link })} className={BOTAO}>
          Salvar texto
        </button>
      </div>
      <Aviso recado={recado} />
      <div className="border-t border-line-200 pt-3">
        <label className={OPCAO}>
          <input
            type="checkbox"
            role="switch"
            className="h-4 w-4 shrink-0"
            disabled={salvando}
            checked={aviso.vendaSemVisita}
            onChange={(e) => mudar({ vendaSemVisita: e.target.checked })}
          />
          {VENDA}
        </label>
        <label className={OPCAO}>
          <input type="checkbox" className="h-4 w-4 shrink-0" disabled={salvando} checked={!!aviso.listaDeclaradaEm} onChange={(e) => mudar({ lista: e.target.checked })} />
          {LISTA}
        </label>
      </div>
    </Cartao>
  );
}
