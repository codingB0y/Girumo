import React, { useRef, useState, type ClipboardEvent } from "react";

import { envolver, type Marcacao } from "@/lib/modelos/rico/edicao";
import { linkSeguro } from "@/lib/modelos/rico/marcas";

import { ENTRADA, focarDepois, SECUNDARIO } from "./formulario";

type Props = {
  id: string;
  rotulo: string;
  /** O rótulo só para o leitor de tela: o cabeçalho do bloco já diz o que é. */
  rotuloEscondido?: boolean;
  valor: string;
  max?: number;
  linhas?: number;
  /** `chave` = falso quando a mudança veio de um botão: é um passo próprio do desfazer. */
  aoMudar: (valor: string, digitando: boolean) => void;
  aoColar?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  /** Por que um texto novo não pode entrar; o campo fica como estava e o motivo aparece. */
  recusar?: (valor: string) => string | null;
};

const BOTAO = `${SECUNDARIO} !px-3 !text-13`;

/** Uma caixa de texto com os botões que escrevem as marcas em volta do que está selecionado. */
export function AreaMarcada({ id, rotulo, rotuloEscondido, valor, max, linhas = 3, aoMudar, aoColar, recusar }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  /** O trecho que vai virar link, enquanto o endereço é pedido. */
  const [link, setLink] = useState<{ inicio: number; fim: number } | null>(null);
  const [destino, setDestino] = useState("");
  const [recusa, setRecusa] = useState<string | null>(null);

  function selecao() {
    const a = area.current;
    return { inicio: a?.selectionStart ?? valor.length, fim: a?.selectionEnd ?? valor.length };
  }

  const naoCabe = (texto: string) =>
    max !== undefined && texto.length > max ? `Não cabe: este texto vai até ${max} caracteres.` : (recusar?.(texto) ?? null);

  /** O `maxLength` cortaria o colado sem dizer nada: o que não cabe não entra, com aviso. */
  function colar(e: ClipboardEvent<HTMLTextAreaElement>) {
    aoColar?.(e);
    if (e.defaultPrevented || max === undefined) return;
    const plano = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const { selectionStart, selectionEnd } = e.currentTarget;
    const motivo = naoCabe(valor.slice(0, selectionStart) + plano + valor.slice(selectionEnd));
    if (!motivo) return;
    e.preventDefault();
    setRecusa(motivo);
  }

  function marcar(marca: Marcacao, { inicio, fim }: { inicio: number; fim: number }): boolean {
    const novo = envolver(valor, inicio, fim, marca);
    const motivo = naoCabe(novo.texto);
    if (motivo) {
      setRecusa(motivo);
      return false;
    }
    setRecusa(null);
    aoMudar(novo.texto, false);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(novo.inicio, novo.fim);
    });
    return true;
  }

  function porLink() {
    const limpo = destino.trim();
    if (!link || linkSeguro(limpo) === null) {
      setRecusa("Esse link não é aceito. Use https://, um endereço da loja (como /catalogo), mailto: ou whatsapp://send?…");
      return;
    }
    if (marcar({ link: limpo }, link)) {
      setLink(null);
      setDestino("");
    }
  }

  function cancelar() {
    setLink(null);
    setRecusa(null);
    focarDepois(id);
  }

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={rotuloEscondido ? "sr-only" : "text-13 text-slate-600"}>{rotulo}</label>
      <textarea
        ref={area}
        id={id}
        rows={Math.min(12, Math.max(linhas, Math.ceil(valor.length / 45)))}
        maxLength={max}
        className={ENTRADA}
        value={valor}
        onChange={(e) => {
          const motivo = recusar?.(e.target.value) ?? null;
          setRecusa(motivo);
          if (!motivo) aoMudar(e.target.value, true);
        }}
        onPaste={colar}
      />
      <div role="group" aria-label={`Formatar: ${rotulo}`} className="flex flex-wrap gap-1">
        <button type="button" className={`${BOTAO} font-bold`} onClick={() => marcar("**", selecao())}>Negrito</button>
        <button type="button" className={BOTAO} onClick={() => marcar("*", selecao())}>Itálico</button>
        <button
          type="button"
          className={`${BOTAO} underline`}
          aria-expanded={link !== null}
          onClick={() => {
            setLink(selecao());
            setRecusa(null);
            focarDepois(`${id}-link`);
          }}
        >
          Link
        </button>
      </div>
      {link && (
        <div className="grid gap-1.5 rounded-lg bg-canvas-100 p-2">
          <label htmlFor={`${id}-link`} className="text-13 font-semibold text-volt-950">Endereço do link</label>
          <input
            id={`${id}-link`}
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={ENTRADA}
            placeholder="https://loja-exemplo.com.br"
            value={destino}
            onChange={(e) => {
              setDestino(e.target.value);
              setRecusa(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                porLink();
              }
              if (e.key === "Escape") cancelar();
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BOTAO} onClick={porLink}>Pôr o link</button>
            <button type="button" className={BOTAO} onClick={cancelar}>Cancelar</button>
          </div>
        </div>
      )}
      {recusa && <p role="alert" className="text-13 font-medium text-danger-700">{recusa}</p>}
    </div>
  );
}
