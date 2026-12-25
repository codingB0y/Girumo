import React, { useState, type ComponentType } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";

import { avisoDoItem } from "@/lib/modelos/avisos";
import { nomeDoSku } from "@/lib/modelos/catalogo/produtos";
import { adicionarItem, idDoCampo, linhagem, moverItem, podeRemover, removerItem, type CampoDaLista } from "@/lib/modelos/editor";
import { faltaNoItem, recolhe, temErroNoItem, tituloDoItem, puladaPorRegra } from "@/lib/modelos/item-recolhido";
import type { Campo as TipoDoCampo, ItemDeLista, ValorDeCampo } from "@/lib/modelos/tipos";
import { cn } from "@/lib/utils";

import { BotoesDeOrdem } from "./botoes-de-ordem";
import { focarDepois, SECUNDARIO, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = {
  campo: CampoDaLista;
  caminho: string;
  valor: ItemDeLista[];
  form: Formulario;
  /** O `CampoDoTipo`, recebido para os dois arquivos não se importarem um ao outro. */
  Campo: ComponentType<{ campo: TipoDoCampo; caminho: string; valor: ValorDeCampo | undefined; form: Formulario }>;
};

/** A `key` de cada item: o que está aberto dentro dele (a lista de respostas) vai junto quando ele muda de lugar. */
const CHAVES = new WeakMap<object, number>();
let proximaChave = 0;
function chaveDoItem(item: ItemDeLista): number {
  const dono = linhagem(item)!;
  if (!CHAVES.has(dono)) CHAVES.set(dono, ++proximaChave);
  return CHAVES.get(dono)!;
}

/** A linha que abre e fecha um item: o texto dele e o aviso, sem precisar abrir. */
function Cabeca({ id, titulo, aberto, aviso, nota, aoTocar }: {
  id: string;
  titulo: string;
  aberto: boolean;
  aviso: string;
  nota: string;
  aoTocar: () => void;
}) {
  return (
    <button
      type="button"
      id={`${id}-abre`}
      aria-expanded={aberto}
      aria-controls={`${id}-corpo`}
      onClick={aoTocar}
      className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
    >
      <ChevronDown className={cn("h-4 w-4 flex-none text-slate-600", !aberto && "-rotate-90")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-15 font-semibold text-volt-950 [overflow-wrap:anywhere]">{titulo}</span>
        {nota && <span className="block text-13 text-slate-600">{nota}</span>}
        {aviso && (
          <span className="flex items-center gap-1 text-13 font-medium text-danger-700">
            <TriangleAlert className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
            {aviso}
          </span>
        )}
      </span>
    </button>
  );
}

export function CampoLista({ campo, caminho, valor, form, Campo }: Props) {
  const id = idDoCampo(caminho);
  const nomeDoItem = (campo.item[0]?.nome ?? "item").toLowerCase();
  const adicionar = `${id}-adicionar`;
  const recolhida = recolhe(campo);
  // Um por vez. O número é o item que acabou de ser criado, pela posição; os outros, pela identidade.
  const [aberto, setAberto] = useState<object | number | null>(null);
  const ehOAberto = (item: ItemDeLista, i: number) => aberto === i || aberto === linhagem(item);
  /** Antes de mudar a ordem, o aberto deixa de ser uma posição. */
  const fixarAberto = () => typeof aberto === "number" && setAberto(valor[aberto] ? linhagem(valor[aberto]) : null);
  const produtos = new Map((form.produtos ?? []).map((p) => [p.sku, nomeDoSku(p)]));
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <ol className="grid gap-3">
        {valor.map((item, i) => {
          const doItem = `${caminho}.${i}`;
          const idDoItem = idDoCampo(doItem);
          const estaAberto = !recolhida || ehOAberto(item, i);
          return (
            <li key={chaveDoItem(item)} className="grid gap-3 rounded-lg border border-line-200 p-3">
              {recolhida && (
                <Cabeca
                  id={idDoItem}
                  titulo={tituloDoItem(campo, item, i, produtos)}
                  aberto={estaAberto}
                  aviso={temErroNoItem(form.erros, doItem) ? "Tem campo para corrigir" : faltaNoItem(campo.item, item) ? "Falta preencher" : (avisoDoItem(campo, item) ?? "")}
                  // Só a pergunta do quiz tem regra de pular.
                  nota={puladaPorRegra(item, i) ? "Pulada conforme a resposta" : ""}
                  aoTocar={() => setAberto(estaAberto ? null : linhagem(item))}
                />
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-13 text-slate-600">{`${i + 1} de ${valor.length}`}</span>
                <BotoesDeOrdem
                  nome={`${nomeDoItem} ${i + 1}`}
                  base={id}
                  posicao={i}
                  total={valor.length}
                  podeTirar={podeRemover(campo, valor.length)}
                  mover={(passo) => {
                    fixarAberto();
                    form.aplicar((c) => moverItem(c, caminho, i, passo), null);
                  }}
                  tirar={() => {
                    fixarAberto();
                    form.aplicar((c) => removerItem(c, caminho, i, campo), null);
                  }}
                  depoisDeTirar={adicionar}
                />
              </div>
              {/* Fechado fica montado: um envio de foto em andamento não se perde. */}
              {!recolhida && avisoDoItem(campo, item) && <p className="text-13 font-medium text-danger-700">{avisoDoItem(campo, item)}</p>}
              <div id={`${idDoItem}-corpo`} className={estaAberto ? "grid gap-3" : "hidden"} data-recolhido={recolhida ? "" : undefined}>
                {campo.item.map((sub) => (
                  <Campo key={sub.id} campo={sub} caminho={`${doItem}.${sub.id}`} valor={item[sub.id]} form={form} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        id={adicionar}
        className={SECUNDARIO}
        disabled={valor.length >= campo.max}
        onClick={() => {
          form.aplicar((c) => adicionarItem(c, caminho, campo), null);
          setAberto(valor.length);
          // O primeiro campo do item novo.
          focarDepois(idDoCampo(`${caminho}.${valor.length}.${campo.item[0]?.id}`));
        }}
      >
        {`Adicionar ${nomeDoItem}`}
      </button>
    </Moldura>
  );
}
