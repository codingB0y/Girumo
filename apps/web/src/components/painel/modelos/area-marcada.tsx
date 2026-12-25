import React, { useRef, useState, type ClipboardEvent } from "react";
import { flushSync } from "react-dom";

import { envolver, type Marcacao } from "@/lib/modelos/rico/edicao";
import { destinoDoZapDaLoja, linkSeguro } from "@/lib/modelos/rico/marcas";

import { ENTRADA, focarDepois, SECUNDARIO } from "./formulario";

type Props = {
  id: string;
  rotulo: string;
  /** O rótulo só para o leitor de tela: o cabeçalho do bloco já diz o que é. */
  rotuloEscondido?: boolean;
  /** Quem chama já desenhou o `<label>` desta caixa. */
  semRotulo?: boolean;
  descritoPor?: string;
  invalido?: boolean;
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

export type TipoDeLink = "endereco" | "zap";
const TIPOS_DE_LINK: readonly { valor: TipoDeLink; nome: string }[] = [
  { valor: "endereco", nome: "Um endereço" },
  { valor: "zap", nome: "WhatsApp da loja" },
];

/** Para onde o link leva. No WhatsApp da loja, o número vem de Dados da loja e nunca é digitado aqui. */
export function PainelDoLink({ id, tipo, destino, mensagem, aoMudarTipo, aoMudarDestino, aoMudarMensagem, aoPor, aoCancelar }: {
  id: string;
  tipo: TipoDeLink;
  destino: string;
  mensagem: string;
  aoMudarTipo: (tipo: TipoDeLink) => void;
  aoMudarDestino: (v: string) => void;
  aoMudarMensagem: (v: string) => void;
  aoPor: () => void;
  aoCancelar: () => void;
}) {
  const zap = tipo === "zap";
  return (
    <div className="grid gap-1.5 rounded-lg bg-canvas-100 p-2">
      <div role="radiogroup" aria-label="O link leva para" className="flex flex-wrap gap-x-4">
        {TIPOS_DE_LINK.map((t) => (
          <label key={t.valor} className="flex min-h-11 items-center gap-2 text-15 text-volt-950">
            <input type="radio" name={`${id}-tipo`} className="h-5 w-5 flex-none accent-volt-950" checked={tipo === t.valor} onChange={() => aoMudarTipo(t.valor)} />
            {t.nome}
          </label>
        ))}
      </div>
      <label htmlFor={`${id}-link`} className="text-13 font-semibold text-volt-950">{zap ? "Mensagem pronta (opcional)" : "Endereço do link"}</label>
      <input
        key={tipo}
        id={`${id}-link`}
        type="text"
        {...(zap ? { maxLength: 300 } : { inputMode: "url" as const, autoCapitalize: "none", autoCorrect: "off", spellCheck: false })}
        className={ENTRADA}
        placeholder={zap ? "Olá! Vim pelo blog." : "https://loja-exemplo.com.br"}
        value={zap ? mensagem : destino}
        onChange={(e) => (zap ? aoMudarMensagem : aoMudarDestino)(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            aoPor();
          }
          if (e.key === "Escape") aoCancelar();
        }}
      />
      {zap && <p className="text-13 text-slate-600">Quem tocar abre a conversa no número de Dados da loja.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BOTAO} onClick={aoPor}>Pôr o link</button>
        <button type="button" className={BOTAO} onClick={aoCancelar}>Cancelar</button>
      </div>
    </div>
  );
}

/** Uma caixa de texto com os botões que escrevem as marcas em volta do que está selecionado. */
export function AreaMarcada({ id, rotulo, rotuloEscondido, semRotulo, descritoPor, invalido, valor, max, linhas = 3, aoMudar, aoColar, recusar }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  /** O trecho que vai virar link, enquanto o endereço é pedido. */
  const [link, setLink] = useState<{ inicio: number; fim: number } | null>(null);
  const [destino, setDestino] = useState("");
  const [tipo, setTipo] = useState<TipoDeLink>("endereco");
  const [mensagem, setMensagem] = useState("");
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
    // Já desenhado aqui: esperando o próximo quadro, num aparelho lento a seleção volta por cima da que a pessoa fez depois.
    flushSync(() => {
      setRecusa(null);
      aoMudar(novo.texto, false);
    });
    area.current?.focus();
    area.current?.setSelectionRange(novo.inicio, novo.fim);
    return true;
  }

  function porLink() {
    const limpo = tipo === "zap" ? destinoDoZapDaLoja(mensagem) : destino.trim();
    if (!link || linkSeguro(limpo) === null) {
      setRecusa(tipo === "zap"
        ? "A mensagem ficou grande demais para um link. Encurte."
        : "Esse link não é aceito. Use https://, um endereço da loja (como /catalogo) ou mailto:.");
      return;
    }
    if (marcar({ link: limpo }, link)) {
      setLink(null);
      setDestino("");
      setMensagem("");
    }
  }

  function cancelar() {
    setLink(null);
    setRecusa(null);
    focarDepois(id);
  }

  return (
    <div className="grid gap-1.5">
      {!semRotulo && <label htmlFor={id} className={rotuloEscondido ? "sr-only" : "text-13 text-slate-600"}>{rotulo}</label>}
      <textarea
        ref={area}
        id={id}
        rows={Math.min(12, Math.max(linhas, Math.ceil(valor.length / 45)))}
        maxLength={max}
        className={ENTRADA}
        value={valor}
        aria-invalid={invalido ? true : undefined}
        aria-describedby={descritoPor}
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
            setTipo("endereco");
            setRecusa(null);
            focarDepois(`${id}-link`);
          }}
        >
          Link
        </button>
      </div>
      {link && (
        <PainelDoLink
          id={id}
          tipo={tipo}
          destino={destino}
          mensagem={mensagem}
          aoMudarTipo={(t) => { setTipo(t); setRecusa(null); }}
          aoMudarDestino={(v) => { setDestino(v); setRecusa(null); }}
          aoMudarMensagem={(v) => { setMensagem(v); setRecusa(null); }}
          aoPor={porLink}
          aoCancelar={cancelar}
        />
      )}
      {recusa && <p role="alert" className="text-13 font-medium text-danger-700">{recusa}</p>}
    </div>
  );
}
