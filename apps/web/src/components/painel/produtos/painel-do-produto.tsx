"use client";

import Link from "next/link";
import React from "react";

import { precoDeVenda } from "@/lib/modelos/sacola/conferir";
import { ENTRADA } from "@/components/painel/modelos/formulario";
import { haQuanto } from "@/lib/jornada/fontes";
import { marcaErrada } from "@/lib/modelos/produto/marcas";
import type { Vitrine } from "@/lib/modelos/tipos";
import type { Textos } from "@/lib/produtos/gravacao";
import { vitrineDoProduto, type Produto } from "@/lib/produtos/tela";
import { estoqueEmPalavras, faixaEmReais, reais } from "@/lib/produtos/texto";
import type { PaginaQueUsa } from "@/lib/produtos/uso";

import { capaDoVideo, linkDoVideo } from "@/components/painel/modelos/midia";
import { FotosDoProduto } from "./fotos-do-produto";
import { FotoDoProduto, SeloDoProduto } from "./cartao-do-produto";

/** O formulário como a pessoa digita; "O que vem" é uma linha por item. `visivel: null` = não se mexeu. */
export type Rascunho = {
  nome: string; fotos: string[]; descricoes: Record<string, string>; resumo: string; selo: string; idades: string; video: string; noKit: string;
  tituloNaBusca: string; visivel: boolean | null;
};
/** O salvar de um produto. Mora na tela: trocar de produto ou fechar a folha não perde o resultado. */
export type Envio = { salvando: boolean; aviso: { erro: boolean; texto: string } | null };

export function rascunhoDe(v: Vitrine): Rascunho {
  return {
    nome: v.nome ?? "", fotos: v.fotos, descricoes: Object.fromEntries(v.fotos.map((id) => [id, v.descricaoDasFotos?.[id] ?? ""])),
    resumo: v.resumo ?? "", selo: v.selo ?? "", idades: v.idades ?? "", video: v.video ?? "", noKit: v.noKit.join("\n"),
    tituloNaBusca: v.tituloNaBusca ?? "", visivel: null,
  };
}

const itensDoKit = (texto: string): string[] => texto.split("\n").map((i) => i.trim()).filter(Boolean);

/** O que impede salvar, em palavras. */
export function problemaDe(r: Rascunho): string | null {
  const itens = itensDoKit(r.noKit);
  if (itens.length > 20) return "Em “O que vem”, são até 20 linhas.";
  if (itens.some((i) => i.length > 80)) return "Em “O que vem”, cada linha vai até 80 letras.";
  if (linkDoVideo(r.video) === null) return "Vídeo inválido: use um link do YouTube, do Vimeo ou um .mp4/.webm.";
  const errada = marcaErrada(r.tituloNaBusca);
  if (errada) return `Em “Título no Google”, ${errada} não funciona. Para o preço, escreva {preco}.`;
  return null;
}

export const textosDe = (r: Rascunho): Textos => ({
  nome: r.nome.trim() || null,
  fotos: r.fotos,
  descricaoDasFotos: Object.fromEntries(r.fotos.map((id) => [id, (r.descricoes[id] ?? "").trim()]).filter(([, texto]) => texto)),
  resumo: r.resumo.trim() || null,
  selo: r.selo.trim() || null,
  idades: r.idades.trim() || null,
  video: linkDoVideo(r.video) || null,
  noKit: itensDoKit(r.noKit),
  tituloNaBusca: r.tituloNaBusca.trim() || null,
  visivel: r.visivel,
});

const BOTAO = "inline-flex min-h-11 items-center justify-center rounded-lg bg-volt-950 px-5 text-15 font-semibold text-paper-0 disabled:opacity-45";

export function PainelDoProduto({ produto: p, paginas, rascunho, envio, aoMudar, aoMudarFotos, aoSalvar, podeEditar }: {
  produto: Produto;
  paginas: readonly PaginaQueUsa[];
  /** `null` = nada foi digitado: vale o que está gravado. */
  rascunho: Rascunho | null;
  envio: Envio | null;
  aoMudar: (r: Rascunho) => void;
  aoMudarFotos: (muda: (fotos: string[]) => string[]) => void;
  aoSalvar: (r: Rascunho) => void;
  podeEditar: boolean;
}) {
  const { vitrine, visibilidade, diferentes } = vitrineDoProduto(p);
  const r = rascunho ?? rascunhoDe(vitrine);
  const salvando = envio?.salvando === true;
  const aviso = envio?.aviso ?? null;
  const skus = new Set(p.variacoes.map((v) => v.sku));
  const usam = paginas.filter((pg) => pg.todos || pg.skus.some((s) => skus.has(s)));
  const some = p.foraDoCatalogo ? "está fora do catálogo" : p.escondido ? "está escondido" : null;
  const mudar = (m: Partial<Rascunho>) => aoMudar({ ...r, ...m });

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    aoSalvar(r);
  }

  const campo = (rotulo: string, controle: React.ReactNode) => (
    <label className="grid gap-1 text-13 font-semibold text-volt-950">
      {rotulo}
      {controle}
    </label>
  );

  return (
    <div className="grid gap-4">
      <div className="flex gap-3">
        <FotoDoProduto url={p.foto?.url} className="h-28 w-[90px]" />
        <div className="min-w-0 space-y-1">
          <p className="font-brand text-20 font-bold text-volt-950 [overflow-wrap:anywhere]">{p.nome}</p>
          <p className="text-15 tabular-nums text-volt-950">
            {p.precoCheio && <s className="mr-2 text-slate-600">{faixaEmReais(p.precoCheio)}</s>}
            {faixaEmReais(p.preco)}
          </p>
          <p className="text-13 text-slate-600">{estoqueEmPalavras(p.estoque)}</p>
          {p.custo !== undefined && p.custo !== null && <p className="text-13 text-slate-600">{`Custo ${faixaEmReais(p.custo)}`}</p>}
        </div>
      </div>

      <section aria-label="O que vem da Yampi" className="rounded-lg border border-line-200 p-3 text-13 text-slate-600">
        <p className="flex flex-wrap items-center gap-2">
          <SeloDoProduto>vem da Yampi</SeloDoProduto>
          <span>{`Atualizado ${haQuanto(p.atualizadoEm, new Date())}`}</span>
        </p>
        <p className="mt-2">
          <strong className="font-semibold text-volt-950">{p.preco.ate > 0 ? `Preço ${faixaEmReais(p.preco)}, da Yampi.` : "O preço vem da Yampi."}</strong> Para mudar o preço,
          mude na Yampi. Assim a página nunca promete um valor e cobra outro.
        </p>
        <p className="mt-1">Promoção, estoque e link de pagamento também vêm de lá, um para cada variação. As fotos também, se você não escolher as suas.</p>
        {p.nome !== p.nomeDaYampi && <p className="mt-1 [overflow-wrap:anywhere]">{`Nome na Yampi: ${p.nomeDaYampi}`}</p>}
        <ul aria-label="Variações" className="mt-2 divide-y divide-line-200 border-t border-line-200">
          {p.variacoes.map((v) => (
            <li key={v.sku} className="flex flex-wrap justify-between gap-x-3 py-1.5 tabular-nums">
              <span className="min-w-0 font-medium text-volt-950 [overflow-wrap:anywhere]">{v.rotulo}</span>
              <span>
                {precoDeVenda(v) < v.preco && <s className="mr-1">{reais(v.preco)}</s>}
                {reais(precoDeVenda(v))} · {v.ativo ? estoqueEmPalavras(v.estoque) : "Fora do catálogo"} ·{" "}
                {v.temLink ? "com link de pagamento" : "sem link de pagamento"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={salvar} aria-label="Na sua loja" className="grid gap-3">
        {diferentes && (
          <p className="pn-aviso rounded-lg px-3 py-2 text-13">
            {`As variações estão diferentes entre si${visibilidade === "mista" ? " (umas visíveis, outras escondidas)" : ""}. Salvar deixa os textos de todas iguais ao que está abaixo; o “visível” só muda se você tocar nele.`}
          </p>
        )}
        <fieldset disabled={!podeEditar || salvando} className="grid min-w-0 gap-3">
          {campo("Nome na loja", <input className={ENTRADA} maxLength={60} placeholder={p.nomeDaYampi} value={r.nome} onChange={(e) => mudar({ nome: e.target.value })} />)}
          <p className="-mt-2 text-13 text-slate-600">Um nome curto para as suas páginas. Em branco, vale o da Yampi.</p>
          <FotosDoProduto
            fotos={r.fotos}
            nome={r.nome.trim() || p.nomeDaYampi}
            descricoes={r.descricoes}
            aoMudar={aoMudarFotos}
            aoDescrever={(id, texto) => mudar({ descricoes: { ...r.descricoes, [id]: texto } })}
          />
          <div className="grid grid-cols-2 gap-3">
            {campo("Selo", <input className={ENTRADA} maxLength={40} value={r.selo} onChange={(e) => mudar({ selo: e.target.value })} />)}
            {campo("Idades", <input className={ENTRADA} maxLength={60} value={r.idades} onChange={(e) => mudar({ idades: e.target.value })} />)}
          </div>
          {campo("Resumo", <textarea className={ENTRADA} rows={3} maxLength={300} value={r.resumo} onChange={(e) => mudar({ resumo: e.target.value })} />)}
          {campo("O que vem (um item por linha)", <textarea className={ENTRADA} rows={3} value={r.noKit} onChange={(e) => mudar({ noKit: e.target.value })} />)}
          {campo("Vídeo (link)", <input className={ENTRADA} type="url" inputMode="url" value={r.video} onChange={(e) => mudar({ video: e.target.value })} />)}
          <CapaDoLink link={linkDoVideo(r.video)} />
          {campo("Título no Google", <textarea className={ENTRADA} rows={2} maxLength={120} value={r.tituloNaBusca} onChange={(e) => mudar({ tituloNaBusca: e.target.value })} />)}
          <p className="-mt-2 text-13 text-slate-600">
            Em branco, vale o da página de produto. Para citar o preço, escreva {"{preco}"}: ele acompanha a Yampi.
          </p>
          <label className="flex min-h-11 items-center gap-3 text-15 text-volt-950">
            <input
              type="checkbox"
              className="h-5 w-5 flex-none accent-volt-950"
              checked={r.visivel ?? visibilidade === true}
              ref={(caixa) => {
                if (caixa) caixa.indeterminate = r.visivel === null && visibilidade === "mista";
              }}
              onChange={(e) => mudar({ visivel: e.target.checked })}
            />
            Visível nas páginas
          </label>
        </fieldset>
        {/* Sempre à vista: o painel ao lado rola por dentro, e a folha do celular também. */}
        <div className="sticky bottom-0 grid gap-2 bg-paper-0 py-2">
          {aviso && (
            <p role={aviso.erro ? "alert" : "status"} className={aviso.erro ? "text-13 font-medium text-danger-700" : "text-13 font-medium text-volt-950"}>
              {aviso.texto}
            </p>
          )}
          {podeEditar ? (
            <button type="submit" className={BOTAO} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
          ) : (
            <p className="text-13 text-slate-600">Seu acesso só permite ver.</p>
          )}
        </div>
      </form>

      <section aria-label="Onde o produto aparece" className="text-13 text-slate-600">
        {some && <p className="font-medium text-volt-950">{`Agora não aparece em nenhuma página: ${some}.`}</p>}
        {usam.length === 0 ? (
          <p>Nenhuma página pronta usa este produto ainda.</p>
        ) : (
          <>
            <p>{some ? "Está escolhido em" : "Aparece em"}</p>
            <ul className="flex flex-wrap gap-x-3">
              {usam.map((pg) => (
                <li key={pg.id}>
                  <Link href={`/painel/pages/site/${pg.id}`} className="inline-flex min-h-11 items-center font-data text-cobalt-700 underline underline-offset-2 [overflow-wrap:anywhere]">
                    {pg.caminho}
                  </Link>
                  {!pg.noAr && " (fora do ar)"}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** A mesma capa do campo de vídeo do editor das páginas; link recusado ou vazio não tem capa. */
function CapaDoLink({ link }: { link: string | null }) {
  const capa = link ? capaDoVideo(link) : null;
  if (!capa) return null;
  if (capa.tipo === "caixa") return <p className="text-13 text-slate-600">{capa.nome}</p>;
  // eslint-disable-next-line @next/next/no-img-element -- capa pública do YouTube, já no tamanho
  return <img src={capa.src} alt="Capa do vídeo" className="aspect-video w-full max-w-60 rounded-lg border border-line-200 object-cover" />;
}
