/* eslint-disable @next/next/no-img-element -- miniatura já vem pronta do otimizador ou de public/ */
import React, { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";

import { CropFocal } from "@/components/pages/editor/crop-focal";
import { FOTO_ACEITA, focoDoCrop, problemaDaImagem, refDoCrop } from "@/lib/bio/editor-perfil";
import { pontoDoFoco, urlDaImagem } from "@/lib/bio/render/partes";
import { uploadMediaFile } from "@/lib/media-upload-client";
import { donoDoCampo, idDoCampo, mudarCampo, trocarSeIgual, type Visto } from "@/lib/modelos/editor";
import { ALT_MAX } from "@/lib/modelos/rico/blocos";
import type { Campo, ValorDeFoto } from "@/lib/modelos/tipos";

import { ENTRADA, SECUNDARIO, type Formulario } from "./formulario";
import { avisoDeFotoPequena, type Dimensoes } from "./midia";
import { Moldura } from "./moldura-do-campo";

type Props = {
  campo: Extract<Campo, { tipo: "foto" }>;
  caminho: string;
  valor: ValorDeFoto | null | undefined;
  form: Pick<Formulario, "modeloId" | "aplicar" | "erros">;
  /** Sem o atalho que usa o nome do campo como descrição: num bloco do texto ele não descreve nada. */
  semSugestao?: true;
};

const LINHA = "inline-flex min-h-11 items-center rounded-lg px-3 text-15 font-semibold text-volt-950 underline disabled:opacity-45";
const ERRO = "text-13 font-medium text-danger-700";

/** Largura e altura do arquivo, lidas no aparelho antes de enviar; null se não abre como imagem. */
function dimensoes(arquivo: File): Promise<Dimensoes | null> {
  return new Promise((pronto) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    const fim = (d: Dimensoes | null) => {
      URL.revokeObjectURL(url);
      pronto(d);
    };
    img.onload = () => fim({ largura: img.naturalWidth, altura: img.naturalHeight });
    img.onerror = () => fim(null);
    img.src = url;
  });
}

export function CampoFoto({ campo, caminho, valor, form, semSugestao }: Props) {
  const id = idDoCampo(caminho);
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [pequena, setPequena] = useState<{ arquivo: File; aviso: string; visto: Visto } | null>(null);
  const [quebrou, setQuebrou] = useState<string | null>(null);

  const minha = valor && "midia" in valor ? valor : null;
  const src = !valor ? null : "midia" in valor ? urlDaImagem(valor.midia, 384) : `/modelos/${form.modeloId}/${valor.exemplo}`;
  const quebrada = src !== null && quebrou === src;
  const ponto = pontoDoFoco(valor?.foco ?? null);
  const [largura, altura] = campo.proporcao;
  const ajustaFoco = minha !== null && !quebrada && !campo.semCorte;

  async function enviar(arquivo: File, visto: Visto) {
    setPequena(null);
    setEnviando(true);
    try {
      const { id: midia } = await uploadMediaFile(arquivo, "lp-media", { naLojaAberta: true });
      form.aplicar((c) => {
        const novo = trocarSeIgual(c, caminho, visto, { midia, foco: null, alt: "" });
        // Lista reordenada ou campo mexido durante o envio: a foto não vai para o lugar errado.
        if (novo === c) queueMicrotask(() => setFalha("A página mudou durante o envio. Envie a foto de novo."));
        return novo;
      }, null);
    } catch (e) {
      setFalha(e instanceof Error && e.message ? e.message : "Não deu pra enviar a foto. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  async function escolher(arquivo: File) {
    setPequena(null);
    setFalha(problemaDaImagem(arquivo, "lp-media"));
    if (problemaDaImagem(arquivo, "lp-media")) return;
    // O que está no campo agora; o envio só entra se continuar igual.
    const visto: Visto = { valor, dono: null };
    form.aplicar((c) => {
      visto.dono = donoDoCampo(c, caminho);
      return c;
    }, null);
    setEnviando(true);
    const d = await dimensoes(arquivo);
    setEnviando(false);
    if (!d) return setFalha("Não deu pra abrir essa foto. Escolha outra.");
    const aviso = avisoDeFotoPequena(d, campo.minimo, campo.semCorte);
    if (aviso) return setPequena({ arquivo, aviso, visto });
    await enviar(arquivo, visto);
  }

  const abrir = () => entrada.current?.click();

  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <div className="flex flex-wrap items-start gap-3">
        {src && !quebrada && (
          <img
            src={src}
            alt=""
            onError={() => setQuebrou(src)}
            style={{
              ...(campo.semCorte ? {} : { aspectRatio: largura / altura }),
              ...(ponto && !campo.semCorte ? { objectPosition: `${ponto.x}% ${ponto.y}%` } : {}),
            }}
            className={
              // Com o ajuste de foco logo abaixo, a miniatura seria o mesmo quadro duas vezes; ela fica só para
              // perceber foto apagada.
              ajustaFoco ? "sr-only" : campo.semCorte
                ? "h-auto max-h-60 w-auto max-w-40 flex-none rounded-lg border border-line-200 object-contain"
                : `${largura > altura ? "w-40" : "w-24"} flex-none rounded-lg border border-line-200 bg-canvas-100 object-cover`
            }
          />
        )}
        <div className="grid min-w-0 justify-items-start gap-1">
          {valor && "exemplo" in valor && <span className="pn-chip">exemplo</span>}
          {valor && "exemplo" in valor && valor.alt && <p className="text-13 text-slate-600">{`Descrição: ${valor.alt}`}</p>}
          {quebrada && <p className={ERRO}>Esta foto não está mais na biblioteca. Envie outra.</p>}
          {!valor && <p className="text-13 text-slate-600">Sem foto</p>}
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={SECUNDARIO} disabled={enviando} onClick={abrir}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {enviando ? "Enviando…" : valor ? "Trocar foto" : "Escolher foto"}
            </button>
            {valor && (
              <button
                type="button"
                className={LINHA}
                disabled={enviando}
                onClick={() => {
                  setFalha(null);
                  setPequena(null);
                  form.aplicar((c) => mudarCampo(c, caminho, null), null);
                }}
              >
                Remover
              </button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={entrada}
        type="file"
        accept={FOTO_ACEITA.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          e.target.value = ""; // o mesmo arquivo de novo dispara o change
          if (arquivo) void escolher(arquivo);
        }}
      />
      {pequena && (
        <div role="alert" className="grid gap-2 rounded-lg border border-line-200 bg-canvas-100 p-3">
          <p className="text-13 text-volt-950">{pequena.aviso}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECUNDARIO} onClick={() => void enviar(pequena.arquivo, pequena.visto)}>
              Usar assim mesmo
            </button>
            <button
              type="button"
              className={SECUNDARIO}
              onClick={() => {
                setPequena(null);
                abrir();
              }}
            >
              Escolher outra
            </button>
          </div>
        </div>
      )}
      {falha && (
        <p role="alert" className={ERRO}>
          {falha}
        </p>
      )}
      {ajustaFoco && (
        <CropFocal
          media={refDoCrop({ id: minha.midia, foco: minha.foco ?? null })}
          proporcao={largura / altura}
          disabled={enviando}
          onChange={(r) =>
            form.aplicar((c) => mudarCampo(c, caminho, { midia: minha.midia, foco: focoDoCrop(r), alt: minha.alt }), `${caminho}#foco`)
          }
        />
      )}
      {minha && (
        <div className="grid justify-items-start gap-1">
          <label htmlFor={`${id}-alt`} className="text-13 font-semibold text-volt-950">
            Descrição da foto
          </label>
          <input
            id={`${id}-alt`}
            type="text"
            required
            maxLength={ALT_MAX}
            disabled={enviando}
            value={minha.alt}
            className={ENTRADA}
            aria-describedby={`${id}-alt-dica`}
            onChange={(e) => form.aplicar((c) => mudarCampo(c, caminho, { ...minha, alt: e.target.value }), `${caminho}#alt`)}
          />
          <p id={`${id}-alt-dica`} className="text-13 text-slate-600">
            É lida por quem não enxerga a imagem.
          </p>
          {!minha.alt.trim() && <p className={ERRO}>Falta a descrição: sem ela a página não publica.</p>}
          {!minha.alt.trim() && !semSugestao && (
            <button
              type="button"
              className={`${SECUNDARIO} max-w-full !whitespace-normal text-left`}
              disabled={enviando}
              onClick={() => form.aplicar((c) => mudarCampo(c, caminho, { ...minha, alt: campo.nome }), null)}
            >
              {`Usar: ${campo.nome}`}
            </button>
          )}
        </div>
      )}
    </Moldura>
  );
}
