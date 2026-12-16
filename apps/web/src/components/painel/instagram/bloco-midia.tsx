"use client";

/* eslint-disable @next/next/no-img-element */
import React, { useRef, useState } from "react";
import { ANEXO_ACCEPT, classificarAnexo } from "@/lib/ig/conversas/anexo";
import { tituloDoBloco } from "@/lib/ig/flow/labels";
import type { MediaNode } from "@/lib/ig/flow/types";
import { uploadMediaFile } from "@/lib/media-upload-client";
import { ajuda, botaoTexto, erro, nomeAcessivel, Problemas, rotulo, type FormProps } from "./bloco-comum";

const MAX_NOME = 200;
const foco = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** Foto ou vídeo: sobe direto pro Storage (o corpo da função tem teto de 4,5 MB) e guarda só o id, o tipo e o nome. */
export function BlocoMidia({ node, issues, aoMudar }: Pick<FormProps, "issues" | "aoMudar"> & { node: MediaNode }) {
  const nome = nomeAcessivel(tituloDoBloco(node), node.id);
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const src = node.mediaId ? `/api/ig/flow-media/${encodeURIComponent(node.mediaId)}` : null;

  const enviar = async (arquivo: File) => {
    const conferido = classificarAnexo(arquivo.type, arquivo.size);
    if (!conferido.ok) {
      setFalha(conferido.mensagem);
      return;
    }
    setFalha(null);
    setEnviando(true);
    try {
      const { id } = await uploadMediaFile(arquivo);
      aoMudar({ mediaId: id, kind: conferido.tipo, name: arquivo.name.slice(0, MAX_NOME) });
    } catch (e) {
      setFalha(e instanceof Error && e.message ? e.message : "Não deu pra enviar o arquivo. Tente de novo.");
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = ""; // escolher o mesmo arquivo de novo dispara o change
    }
  };

  return (
    <div className="grid gap-3">
      {src && (node.kind === "image"
        ? <img src={src} alt={`Prévia de ${node.name || "foto"}`} className="max-h-60 w-fit max-w-full rounded-[10px] border border-line-200" />
        : <video key={src} src={src} controls preload="metadata" aria-label={`Prévia de ${node.name || "vídeo"}`} className="max-h-60 w-fit max-w-full rounded-[10px] border border-line-200" />)}
      {src && <p className="break-all text-13 text-slate-600">{node.name || (node.kind === "image" ? "Foto" : "Vídeo")}</p>}
      <div>
        <span className={rotulo}>Arquivo</span>
        <p id={`${node.id}-ajuda-midia`} className={ajuda}>Foto em PNG ou JPEG até 8 MB, ou vídeo em MP4 até 25 MB. Vídeo curto e na vertical funciona melhor no direct. Se o arquivo não sair, o fluxo segue sem ele.</p>
        <input ref={entrada} type="file" accept={ANEXO_ACCEPT} aria-label={nome("Arquivo")} tabIndex={-1} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void enviar(f); }} />
        <button type="button" disabled={enviando} aria-label={enviando ? undefined : nome(node.mediaId ? "Trocar arquivo" : "Escolher arquivo")} aria-describedby={`${node.id}-ajuda-midia`} onClick={() => entrada.current?.click()} className={`mt-2 ${botaoTexto} disabled:cursor-wait disabled:opacity-60 ${foco}`}>
          {enviando ? "Enviando…" : node.mediaId ? "Trocar arquivo" : "Escolher arquivo"}
        </button>
        <p role="status" className={erro}>{falha}</p>
      </div>
      <Problemas issues={issues.filter((i) => i.nodeId === node.id)} />
    </div>
  );
}
