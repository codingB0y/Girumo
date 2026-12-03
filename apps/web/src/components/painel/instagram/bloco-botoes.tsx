"use client";

import React from "react";
import { Plus } from "lucide-react";
import { linkDoWhatsApp, telefoneDoWhatsApp } from "@/lib/ig/flow/buttons";
import { addButton, blocosSoltos, removeButton, updateButton } from "@/lib/ig/flow/buttons-edit";
import { nodeById } from "@/lib/ig/flow/graph";
import { tituloDoBloco } from "@/lib/ig/flow/labels";
import { MAX_BUTTON_LABEL, MAX_BUTTONS, type ButtonAction, type FlowButton, type FlowDef, type MessageNode } from "@/lib/ig/flow/types";
import { ajuda, botaoTexto, campo, rotulo, type CampanhaOpcao, type Confirmar } from "./bloco-comum";
import { ContadorBytes } from "./contador-bytes";

type TipoDeLink = "group" | "whatsapp" | "url";
/** Mesmo teto da validação (`MAX_TEXTO_PRONTO` em buttons.ts). */
const MAX_TEXTO_PRONTO = 500;
const LINKS: [TipoDeLink, string, string][] = [
  ["group", "Grupo VIP", "link da campanha, conta o clique"],
  ["whatsapp", "WhatsApp", "abre a conversa com a mensagem pronta"],
  ["url", "Outro link", "catálogo, loja virtual, Linktree"],
];
const foco = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const opcao = "flex items-start gap-2 rounded-[var(--radius-control)] border border-line-200 p-2.5 text-13 text-volt-950 has-[:checked]:border-slate-600 has-[:checked]:bg-hover-ficha";

function acaoNova(tipo: "goto" | TipoDeLink, campanhas: CampanhaOpcao[]): ButtonAction {
  if (tipo === "goto") return { kind: "goto" };
  if (tipo === "group") return { kind: "group", campaignSlug: campanhas.length === 1 ? campanhas[0].slug : null };
  if (tipo === "whatsapp") return { kind: "whatsapp", phone: "", text: "Oi! Vim pelo Instagram." };
  return { kind: "url", url: "" };
}

type Props = {
  node: MessageNode;
  def: FlowDef;
  campanhas: CampanhaOpcao[];
  primeiroDepoisDoComentario: boolean;
  nome: (campo: string) => string;
  confirmar: Confirmar;
  editarDef: (fn: (d: FlowDef) => FlowDef) => void;
};

function OndeLeva({ botao, i, node, campanhas, nome, trocar }: Pick<Props, "node" | "campanhas" | "nome"> & { botao: FlowButton; i: number; trocar: (acao: ButtonAction) => void }) {
  const a = botao.action;
  const grupo = `${node.id}-${i}`;
  return (
    <>
      <fieldset>
        <legend className={rotulo}>Ao tocar</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          <label className={opcao}>
            <input type="radio" name={`acao-${grupo}`} checked={a.kind === "goto"} onChange={() => trocar(acaoNova("goto", campanhas))} className="mt-0.5" />
            <span><span className="block font-medium">Leva a outro bloco</span><span className="text-12 text-slate-600">A conversa continua com o robô.</span></span>
          </label>
          <label className={opcao}>
            <input type="radio" name={`acao-${grupo}`} checked={a.kind !== "goto"} onChange={() => a.kind === "goto" && trocar(acaoNova("group", campanhas))} className="mt-0.5" />
            <span><span className="block font-medium">Abre um link</span><span className="text-12 text-slate-600">Sai do Instagram. O fluxo para nesse botão.</span></span>
          </label>
        </div>
      </fieldset>
      {a.kind !== "goto" && (
        <fieldset>
          <legend className={rotulo}>Qual link</legend>
          <div className="mt-1 grid gap-2">
            {LINKS.map(([tipo, titulo, texto]) => (
              <label key={tipo} className={opcao}>
                <input type="radio" name={`link-${grupo}`} checked={a.kind === tipo} onChange={() => trocar(acaoNova(tipo, campanhas))} className="mt-0.5" />
                <span><span className="font-medium">{titulo}</span> <span className="text-12 text-slate-600">{texto}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {a.kind === "group" && (
        <label className="block">
          <span className={rotulo}>Campanha</span>
          <select aria-label={nome(`Campanha do botão ${i + 1}`)} value={a.campaignSlug ?? ""} onChange={(e) => trocar({ kind: "group", campaignSlug: e.target.value || null })} className={`${campo} mt-1`}>
            <option value="">Escolha a campanha</option>
            {a.campaignSlug && !campanhas.some((c) => c.slug === a.campaignSlug) && <option value={a.campaignSlug}>{a.campaignSlug} (não existe mais)</option>}
            {campanhas.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </label>
      )}
      {a.kind === "whatsapp" && (
        <div className="grid gap-3">
          <label className="block">
            <span className={rotulo}>Número <span className="font-normal text-slate-600">com DDI e DDD, como 55 11 91234-5678</span></span>
            <input aria-label={nome(`Número do WhatsApp do botão ${i + 1}`)} type="tel" inputMode="tel" autoComplete="off" maxLength={30} value={a.phone} onChange={(e) => trocar({ ...a, phone: e.target.value })} className={`${campo} mt-1`} />
          </label>
          <label className="block">
            <span className={rotulo}>Mensagem pronta <span className="font-normal text-slate-600">a pessoa só aperta enviar</span></span>
            <textarea aria-label={nome(`Mensagem pronta do botão ${i + 1}`)} rows={2} maxLength={MAX_TEXTO_PRONTO} value={a.text} onChange={(e) => trocar({ ...a, text: e.target.value })} className={`${campo} mt-1 resize-y`} />
          </label>
          {telefoneDoWhatsApp(a.phone) && <p className="break-all font-data text-12 text-slate-600">{linkDoWhatsApp(a.phone, a.text)}</p>}
        </div>
      )}
      {a.kind === "url" && (
        <label className="block">
          <span className={rotulo}>Link</span>
          <input aria-label={nome(`Link do botão ${i + 1}`)} type="url" inputMode="url" placeholder="https://" maxLength={2000} value={a.url} onChange={(e) => trocar({ kind: "url", url: e.target.value })} className={`${campo} mt-1`} />
        </label>
      )}
    </>
  );
}

/** Até 3 botões numa mensagem: cada um leva a outro bloco (a saída dele no roteiro) ou abre um link. */
export function BotoesDaMensagem({ node, def, campanhas, primeiroDepoisDoComentario, nome, confirmar, editarDef }: Props) {
  const botoes = node.buttons ?? [];
  const podeAdicionar = botoes.length < MAX_BUTTONS && !primeiroDepoisDoComentario;
  /** Virar link ou sair solta a ligação do botão: se algum bloco perde o caminho, pergunta antes (como Remover bloco). */
  const mudar = async (fn: (d: FlowDef) => FlowDef, titulo: string, rotuloOk: string) => {
    const soltos = blocosSoltos(def, fn(def));
    if (soltos.length > 0) {
      const nomes = soltos.map((id) => { const n = nodeById(def, id); return n ? `“${tituloDoBloco(n)}”` : id; }).join(", ");
      const ok = await confirmar({ titulo, texto: `Assim, ${nomes} ficam sem caminho e vão para “Blocos soltos”.`, rotulo: rotuloOk, destrutivo: true });
      if (!ok) return;
    }
    editarDef(fn);
  };
  if (botoes.length === 0 && !podeAdicionar) return null;
  return (
    <div className="grid gap-3">
      <span className={rotulo}>Botões <span className="font-normal text-slate-600">até {MAX_BUTTONS}, com até {MAX_BUTTON_LABEL} caracteres cada</span></span>
      {botoes.map((b, i) => (
        <fieldset key={i} className="grid gap-3 rounded-[10px] border border-line-200 p-3">
          <legend className="px-1 text-13 font-semibold text-volt-950">Botão {i + 1}</legend>
          <label className="block">
            <span className="flex items-center justify-between">
              <span className={rotulo}>Texto do botão</span>
              <ContadorBytes texto={b.label} max={MAX_BUTTON_LABEL} emCaracteres />
            </span>
            <input aria-label={nome(`Texto do botão ${i + 1}`)} maxLength={MAX_BUTTON_LABEL} value={b.label} onChange={(e) => editarDef((d) => updateButton(d, node.id, i, { ...b, label: e.target.value }))} className={`${campo} mt-1`} />
          </label>
          <OndeLeva botao={b} i={i} node={node} campanhas={campanhas} nome={nome} trocar={(action) => void mudar((d) => updateButton(d, node.id, i, { ...b, action }), "Trocar o botão", "Trocar")} />
          <div>
            <button type="button" aria-label={nome(`Remover botão ${i + 1}`)} onClick={() => void mudar((d) => removeButton(d, node.id, i), "Remover botão", "Remover")} className={`${botaoTexto} ${foco}`}>
              Remover botão
            </button>
          </div>
        </fieldset>
      ))}
      {podeAdicionar && (
        <div>
          <button
            type="button"
            aria-label={nome("Adicionar botão")}
            onClick={() => editarDef((d) => addButton(d, node.id, { label: "", action: { kind: "goto" } }))}
            className={`inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-line-200 px-2.5 text-13 text-volt-950 hover:bg-hover-ficha ${foco}`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Adicionar botão
          </button>
        </div>
      )}
      {botoes.some((b) => b.action.kind !== "goto") && <p className={ajuda}>Botão de link sai do Instagram e não avisa o robô do toque: nada vem depois dele.</p>}
      {primeiroDepoisDoComentario && botoes.length > 0 && (
        <p className={ajuda} role="note">Este é o 1º direct depois do comentário: o Instagram não aceita botão aqui. Tire os botões ou ponha a mensagem depois da resposta da pessoa.</p>
      )}
    </div>
  );
}
