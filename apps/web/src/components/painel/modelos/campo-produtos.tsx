import React from "react";

import { CartaoDoSku, EscolhaDeProdutos } from "@/components/painel/produtos/escolha-de-produtos";
import { nomeDoSku } from "@/lib/modelos/catalogo/produtos";
import { avisoDoCampo } from "@/lib/modelos/avisos";
import { idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import type { Campo } from "@/lib/modelos/tipos";

import { BotoesDeOrdem } from "./botoes-de-ordem";
import { produtosVisiveis, SECUNDARIO, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

type Props = { campo: Extract<Campo, { tipo: "produtos" }>; caminho: string; valor: string[]; form: Formulario };

/** No lugar de "catálogo vazio" quando o pedido falhou. */
export function FalhaDosProdutos({ form }: { form: Formulario }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-13 font-medium text-danger-700">Não deu para carregar os produtos.</p>
      <button type="button" className={SECUNDARIO} onClick={form.recarregarProdutos}>Tentar de novo</button>
    </div>
  );
}

/** Escolha e ordem dos produtos. */
export function CampoProdutos({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const visiveis = produtosVisiveis(form.produtos);
  const todos = new Map((form.produtos ?? []).map((p) => [p.sku, p]));
  const gravar = (skus: string[]) => form.aplicar((c) => mudarCampo(c, caminho, skus), null);
  const carregando = form.produtos === null;

  function mover(i: number, passo: -1 | 1) {
    const novo = [...valor];
    [novo[i], novo[i + passo]] = [novo[i + passo], novo[i]];
    gravar(novo);
  }

  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} aviso={avisoDoCampo(campo, valor, form.avisos)} rotulaControle={false}>
      {carregando && <p className="text-13 text-slate-600">Carregando produtos…</p>}
      {form.produtosFalharam && <FalhaDosProdutos form={form} />}
      {!carregando && !form.produtosFalharam && visiveis.length === 0 && <p className="text-13 text-slate-600">Nenhum produto para escolher ainda.</p>}
      {!carregando && valor.length > 0 && (
        <ol aria-label="Produtos escolhidos, na ordem da página" className="grid gap-2">
          {valor.map((sku, i) => {
            const produto = todos.get(sku) ?? null;
            const nome = produto ? nomeDoSku(produto) : sku;
            return (
              <li key={sku} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-200 p-2">
                <span className="min-w-0 flex-1 basis-48">
                  {form.produtosFalharam ? <span className="text-15 text-volt-950 [overflow-wrap:anywhere]">{sku}</span> : <CartaoDoSku produto={produto} sku={sku} />}
                </span>
                <BotoesDeOrdem
                  nome={nome}
                  base={id}
                  posicao={i}
                  total={valor.length}
                  podeTirar
                  mover={(passo) => mover(i, passo)}
                  tirar={() => gravar(valor.filter((s) => s !== sku))}
                  depoisDeTirar={id}
                />
              </li>
            );
          })}
        </ol>
      )}
      {visiveis.length > 0 && (
        <>
          <p className="text-13 text-slate-600">{`${valor.length} de ${campo.max} escolhidos`}</p>
          <EscolhaDeProdutos produtos={visiveis} marcados={valor} max={campo.max} aoMudar={gravar} />
        </>
      )}
    </Moldura>
  );
}
