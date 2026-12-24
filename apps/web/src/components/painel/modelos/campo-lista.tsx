import React, { type ComponentType } from "react";

import { adicionarItem, idDoCampo, moverItem, podeRemover, removerItem, type CampoDaLista } from "@/lib/modelos/editor";
import type { Campo as TipoDoCampo, ItemDeLista, ValorDeCampo } from "@/lib/modelos/tipos";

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

export function CampoLista({ campo, caminho, valor, form, Campo }: Props) {
  const id = idDoCampo(caminho);
  const nomeDoItem = (campo.item[0]?.nome ?? "item").toLowerCase();
  const adicionar = `${id}-adicionar`;
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <ol className="grid gap-3">
        {valor.map((item, i) => (
          <li key={i} className="grid gap-3 rounded-lg border border-line-200 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-13 text-slate-600">{`${i + 1} de ${valor.length}`}</span>
              <BotoesDeOrdem
                nome={`${nomeDoItem} ${i + 1}`}
                base={id}
                posicao={i}
                total={valor.length}
                podeTirar={podeRemover(campo, valor.length)}
                mover={(passo) => form.aplicar((c) => moverItem(c, caminho, i, passo), null)}
                tirar={() => form.aplicar((c) => removerItem(c, caminho, i, campo), null)}
                depoisDeTirar={adicionar}
              />
            </div>
            {campo.item.map((sub) => (
              <Campo key={sub.id} campo={sub} caminho={`${caminho}.${i}.${sub.id}`} valor={item[sub.id]} form={form} />
            ))}
          </li>
        ))}
      </ol>
      <button
        type="button"
        id={adicionar}
        className={SECUNDARIO}
        disabled={valor.length >= campo.max}
        onClick={() => {
          form.aplicar((c) => adicionarItem(c, caminho, campo), null);
          // O primeiro campo do item novo.
          focarDepois(idDoCampo(`${caminho}.${valor.length}.${campo.item[0]?.id}`));
        }}
      >
        {`Adicionar ${nomeDoItem}`}
      </button>
    </Moldura>
  );
}
