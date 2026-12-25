"use client";

import React, { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, X } from "lucide-react";

import { ENTRADA, focarDepois, SECUNDARIO } from "@/components/painel/modelos/formulario";
import { FOTO_ACEITA, problemaDaImagem } from "@/lib/bio/editor-perfil";
import { urlDaImagem } from "@/lib/bio/render/partes";
import { uploadMediaFile } from "@/lib/media-upload-client";
import { ALT_MAX } from "@/lib/modelos/rico/blocos";

/** O mesmo teto do servidor (`FOTOS_DO_PRODUTO_MAX`, em store-products). */
const MAXIMO = 8;
const BOTAO =
  "grid h-11 w-11 place-items-center rounded-lg text-slate-600 hover:bg-canvas-100 hover:text-volt-950 disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-cobalt-500";

/** As fotos da loja para o produto: enviar, mudar a ordem, descrever, tirar ou voltar para as da Yampi. */
export function FotosDoProduto({ fotos, nome, descricoes, aoMudar, aoDescrever }: {
  fotos: readonly string[];
  /** Foto sem descrição leva este nome e a posição. */
  nome: string;
  descricoes: Readonly<Record<string, string>>;
  /** Recebe a mudança, não a lista: o envio termina depois, e o que mudou no meio fica. */
  aoMudar: (muda: (fotos: string[]) => string[]) => void;
  aoDescrever: (id: string, texto: string) => void;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const cabem = MAXIMO - fotos.length;

  async function enviar(arquivos: File[]) {
    setFalha(null);
    setEnviando(true);
    try {
      for (const arquivo of arquivos.slice(0, cabem)) {
        const problema = problemaDaImagem(arquivo, "lp-media");
        if (problema) throw new Error(problema);
        const { id } = await uploadMediaFile(arquivo, "lp-media", { naLojaAberta: true });
        aoMudar((atual) => [...atual, id].slice(0, MAXIMO));
      }
      if (arquivos.length > cabem) setFalha(`Cabem ${MAXIMO} fotos por produto: as outras ficaram de fora.`);
    } catch (e) {
      setFalha(e instanceof Error && e.message ? e.message : "Não deu pra enviar a foto. Tente de novo.");
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = ""; // o mesmo arquivo de novo dispara o change
    }
  }

  function mover(de: number, para: number) {
    aoMudar((atual) => {
      const nova = [...atual];
      nova.splice(para, 0, ...nova.splice(de, 1));
      return nova;
    });
    // Na ponta o botão do mesmo sentido fica desligado: o foco vai para o outro.
    const antes = para < de ? para > 0 : para === fotos.length - 1;
    focarDepois(`foto-${para}-${antes ? "antes" : "depois"}`);
  }

  /** O botão tocado some junto com a foto: o foco vai para o de escolher. */
  function tirar(muda: (fotos: string[]) => string[]) {
    aoMudar(muda);
    focarDepois("fotos-escolher");
  }

  return (
    <div role="group" aria-labelledby="fotos-do-produto" className="grid gap-1.5">
      <span id="fotos-do-produto" className="text-13 font-semibold text-volt-950">Fotos na loja</span>
      <span className="text-13 text-slate-600">
        {fotos.length
          ? "Suas fotos aparecem nas páginas, nesta ordem. A primeira é a principal."
          : "Hoje aparecem as fotos da Yampi. Se enviar as suas (até 8), elas entram no lugar."}
      </span>
      {fotos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {fotos.map((id, i) => (
            <li key={id} className="grid justify-items-center gap-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura já vem pronta do otimizador */}
              <img src={urlDaImagem(id, 256) ?? ""} alt={`Foto ${i + 1}`} className="h-28 w-[90px] rounded-lg bg-canvas-100 object-cover" />
              <span className="flex">
                <button type="button" id={`foto-${i}-antes`} className={BOTAO} disabled={i === 0 || enviando} onClick={() => mover(i, i - 1)} aria-label={`Passar a foto ${i + 1} para antes`}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" className={BOTAO} disabled={enviando} onClick={() => tirar((atual) => atual.filter((f) => f !== id))} aria-label={`Tirar a foto ${i + 1}`}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" id={`foto-${i}-depois`} className={BOTAO} disabled={i === fotos.length - 1 || enviando} onClick={() => mover(i, i + 1)} aria-label={`Passar a foto ${i + 1} para depois`}>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {cabem > 0 && (
          <button type="button" id="fotos-escolher" className={SECUNDARIO} disabled={enviando} onClick={() => entrada.current?.click()}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {enviando ? "Enviando…" : "Escolher fotos"}
          </button>
        )}
        {fotos.length > 0 && (
          <button type="button" className={SECUNDARIO} disabled={enviando} onClick={() => tirar(() => [])}>
            Voltar para as da Yampi
          </button>
        )}
      </div>
      {falha && <p role="alert" className="text-13 font-medium text-danger-700">{falha}</p>}
      {fotos.length > 0 && (
        <details className="rounded-lg border border-line-200">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-13 font-semibold text-volt-950 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500">
            Descrição das fotos
          </summary>
          <div className="grid gap-3 border-t border-line-200 p-3">
            <p className="text-13 text-slate-600">Escreva o que aparece em cada foto: é o que o Google lê e o que ouve quem não enxerga. Em branco, vai o nome do produto.</p>
            {fotos.map((id, i) => (
              <label key={id} className="grid grid-cols-[45px_1fr] items-start gap-x-3 gap-y-1 text-13 font-semibold text-volt-950">
                <span className="col-span-2">{`Foto ${i + 1}`}</span>
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura já vem pronta do otimizador */}
                <img src={urlDaImagem(id, 256) ?? ""} alt="" className="h-14 w-[45px] rounded-md bg-canvas-100 object-cover" />
                <textarea
                  className={ENTRADA}
                  rows={2}
                  aria-label={`Descrição da foto ${i + 1}`}
                  maxLength={ALT_MAX}
                  placeholder={`${nome}, foto ${i + 1}`}
                  value={descricoes[id] ?? ""}
                  onChange={(e) => aoDescrever(id, e.target.value)}
                />
              </label>
            ))}
          </div>
        </details>
      )}
      <input
        ref={entrada}
        type="file"
        multiple
        accept={FOTO_ACEITA.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const arquivos = Array.from(e.target.files ?? []);
          if (arquivos.length) void enviar(arquivos);
        }}
      />
    </div>
  );
}
