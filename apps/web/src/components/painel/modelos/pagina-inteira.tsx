"use client";

/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useState, type FormEvent } from "react";

import { CampoDeFoto } from "@/components/painel/link-da-bio/campo-de-foto";
import { urlDaImagem } from "@/lib/bio/render/partes";
import { getPublicSiteUrl } from "@/lib/brand";
import { montarContexto } from "@/lib/modelos/contexto";
import type { RespostaDoEditor } from "@/lib/modelos/painel-api";
import { buscaDoProduto } from "@/lib/modelos/produto/busca";
import { buscaPadrao } from "@/lib/modelos/publicar";
import type { Conteudo, Modelo } from "@/lib/modelos/tipos";

import { ENTRADA, produtosDaPrevia, produtosVisiveis, SECUNDARIO, type ProdutoDoEditor } from "./formulario";
import { nomeDoFunil } from "./prontas";
import { prefixoDoEndereco } from "./publicacao-regras";
import type { Busca, Retorno } from "./use-publicacao";

const ROTULO = "text-13 font-semibold text-volt-950";
const TITULO = "font-brand text-15 font-bold text-volt-950";

type Props = {
  modelo: Modelo;
  resposta: RespostaDoEditor;
  conteudo: Conteudo;
  escondidas: readonly string[];
  /** `null` enquanto carrega. */
  produtos: readonly ProdutoDoEditor[] | null;
  podeAgir: boolean;
  aoMudarEndereco: (caminho: string) => Promise<Retorno>;
  aoSalvarBusca: (busca: Busca) => Promise<Retorno>;
  /** Há texto digitado aqui que ainda não foi enviado. */
  aoMudarSujo: (sujo: boolean) => void;
};

function buscaSalva(b: Record<string, unknown>): Busca {
  const texto = (v: unknown) => (typeof v === "string" ? v : "");
  return { titulo: texto(b.titulo), descricao: texto(b.descricao), imagem: texto(b.imagem) || null, aparecer: b.indexar !== false };
}

function Recado({ retorno }: { retorno: Retorno | null }) {
  return (
    <p role="status" className={`text-13 [overflow-wrap:anywhere] ${retorno && !retorno.ok ? "font-medium text-danger-700" : "text-slate-600"}`}>
      {retorno?.mensagem}
    </p>
  );
}

/** O que vale para a página toda: endereço, cara do link na busca e no WhatsApp, e o funil. */
export function CartaoDaPagina({ modelo, resposta, conteudo, escondidas, produtos, podeAgir, aoMudarEndereco, aoSalvarBusca, aoMudarSujo }: Props) {
  const { pagina, dominio, dominioDoSite, marca } = resposta;
  const salva = buscaSalva(pagina.busca);
  /** `null` = nada digitado: vale o que está salvo. */
  const [endereco, setEndereco] = useState<string | null>(null);
  const [busca, setBusca] = useState<Busca | null>(null);
  const [doEndereco, setDoEndereco] = useState<Retorno | null>(null);
  const [daBusca, setDaBusca] = useState<Retorno | null>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);

  const digitado = endereco ?? pagina.caminho.slice(1);
  const enderecoMudou = digitado !== pagina.caminho.slice(1);
  const b = busca ?? salva;
  const buscaMudou = b.titulo !== salva.titulo || b.descricao !== salva.descricao || b.imagem !== salva.imagem ||
    b.aparecer !== salva.aparecer;
  const sujo = enderecoMudou || buscaMudou;
  useEffect(() => {
    aoMudarSujo(sujo);
    return () => aoMudarSujo(false);
  }, [sujo, aoMudarSujo]);

  const prefixo = prefixoDoEndereco({ site: getPublicSiteUrl(), endereco: resposta.endereco, dominio, dominioDoSite, caminho: pagina.caminho });
  const padrao = buscaPadrao({ modelo, conteudo, marca, escondidas, artigos: resposta.blog?.artigos });
  const imagem = b.imagem ?? padrao.imagem;
  const daPagina = imagem ? urlDaImagem(imagem, 640) : null;
  // Cada produto tem a busca dele: o cartão mostra a do primeiro (sem catálogo, a do exemplo), pela mesma função da página.
  // O título próprio de um produto esconderia o que se digita aqui: o primeiro sem ele vem antes.
  const porProduto = modelo.filhos === "produto";
  const amostra = produtosDaPrevia((produtos ?? []).filter((p) => !p.vitrine.tituloNaBusca))[0] ?? produtosDaPrevia(produtos)[0];
  const doProduto = porProduto
    ? buscaDoProduto(
        { titulo: padrao.titulo, descricao: padrao.descricao, imagem: daPagina, indexar: false, canonica: null },
        montarContexto({
          modelo, modo: "previa", conteudo, marca, lugar: { uso: "girumo", loja: resposta.endereco ?? "loja" }, escondidas,
          produtos: produtosVisiveis(produtos), filho: amostra?.slug ?? null, caminho: pagina.caminho,
        }),
        { titulo: b.titulo, descricao: b.descricao },
      )
    : null;
  // Na página de produto vale a foto do produto. A enviada pela loja vem com o endereço público: aqui, o do próprio painel.
  const miniatura = doProduto ? (doProduto.imagem?.replace(getPublicSiteUrl(), "") ?? null) : daPagina;

  async function mudarEndereco(caminho: string) {
    setDoEndereco(null);
    const r = await aoMudarEndereco(caminho);
    // O que foi digitado durante o envio fica.
    if (r.ok) setEndereco((atual) => (atual === caminho ? null : atual));
    setDoEndereco(r);
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setDaBusca(null);
    const enviada = b;
    const r = await aoSalvarBusca(enviada);
    if (r.ok) setBusca((atual) => (atual === enviada ? null : atual));
    setDaBusca(r);
  }

  const mudar = (parte: Partial<Busca>) => {
    setBusca({ ...b, ...parte });
    setDaBusca(null);
  };

  return (
    <section aria-labelledby="modelo-pagina-inteira" className="pn-card grid min-w-0 gap-5 rounded-xl p-4">
      <h2 id="modelo-pagina-inteira" className="font-brand text-20 font-bold text-volt-950">Página inteira</h2>

      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (enderecoMudou && podeAgir) void mudarEndereco(digitado);
        }}
      >
        <label htmlFor="modelo-endereco" className={ROTULO}>Endereço da página</label>
        <p id="modelo-endereco-prefixo" className="text-13 text-slate-600 [overflow-wrap:anywhere]">{`${prefixo}/`}</p>
        <input
          id="modelo-endereco"
          className={ENTRADA}
          value={digitado}
          maxLength={120}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby="modelo-endereco-prefixo"
          onChange={(e) => {
            setEndereco(e.target.value);
            setDoEndereco(null);
          }}
        />
        {pagina.versao !== null && <p className="text-13 text-slate-600">O endereço antigo passa a levar para o novo.</p>}
        <button type="submit" className={`${SECUNDARIO} justify-self-start`} disabled={!podeAgir || !enderecoMudou}>
          Mudar endereço
        </button>
        <Recado retorno={doEndereco} />
        {doEndereco?.sugestao && (
          <button
            type="button"
            className={`${SECUNDARIO} justify-self-start !whitespace-normal`}
            disabled={!podeAgir}
            onClick={() => {
              const sugestao = doEndereco.sugestao!.slice(1);
              setEndereco(sugestao);
              void mudarEndereco(sugestao);
            }}
          >
            {`Usar ${doEndereco.sugestao}`}
          </button>
        )}
      </form>

      <form className="grid gap-3 border-t border-line-200 pt-4" onSubmit={(e) => void salvar(e)}>
        <h3 className={TITULO}>Como aparece na busca e no WhatsApp</h3>
        {porProduto && (
          <p className="text-13 text-slate-600">
            Cada produto aparece com o nome dele. Para escrever do seu jeito, use marcas como {"{produto}, {kit}, {preco_peca}, {unidade}, {resumo} e {loja}"}. Texto sem marca não é usado. Um produto pode ter o título só dele: escreva em Produtos.
          </p>
        )}
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="modelo-busca-titulo" className={ROTULO}>Título</label>
            <span id="modelo-busca-titulo-contador" className="text-13 text-slate-600">{`${b.titulo.length} de 120`}</span>
          </div>
          <input
            id="modelo-busca-titulo"
            className={ENTRADA}
            value={b.titulo}
            maxLength={120}
            placeholder={porProduto ? "{produto} · {loja}" : padrao.titulo}
            aria-describedby="modelo-busca-titulo-contador"
            onChange={(e) => mudar({ titulo: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="modelo-busca-descricao" className={ROTULO}>Descrição</label>
            <span id="modelo-busca-descricao-contador" className="text-13 text-slate-600">{`${b.descricao.length} de 300`}</span>
          </div>
          <textarea
            id="modelo-busca-descricao"
            rows={3}
            className={ENTRADA}
            value={b.descricao}
            maxLength={300}
            placeholder={porProduto ? "{resumo}" : padrao.descricao}
            aria-describedby="modelo-busca-descricao-contador"
            onChange={(e) => mudar({ descricao: e.target.value })}
          />
        </div>
        <CampoDeFoto
          id="modelo-busca-imagem"
          rotulo="Imagem"
          nome="imagem do link"
          tipo="lp-media"
          formato="foto"
          valor={b.imagem ? { id: b.imagem, foco: null } : null}
          aoMudar={(foto) => mudar({ imagem: foto?.id ?? null })}
          aoEnviando={setEnviandoFoto}
        />
        <figure className="grid gap-1">
          <figcaption className="text-13 text-slate-600">{porProduto ? "Assim o link do primeiro produto aparece numa conversa" : "Assim o link aparece numa conversa"}</figcaption>
          <div className="overflow-hidden rounded-lg border border-line-200 bg-canvas-100">
            {miniatura && <img src={miniatura} alt="" className="aspect-[1.91/1] w-full object-cover" />}
            <div className="grid gap-0.5 p-3 [overflow-wrap:anywhere]">
              <p className="text-15 font-semibold text-volt-950">{doProduto?.titulo ?? (b.titulo.trim() || padrao.titulo)}</p>
              <p className="line-clamp-3 text-13 text-slate-600">{doProduto?.descricao ?? (b.descricao.trim() || padrao.descricao)}</p>
              <p className="text-13 text-slate-600">{prefixo.split("/")[0]}</p>
            </div>
          </div>
        </figure>
        <div className="grid gap-1">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <label htmlFor="modelo-busca-aparecer" className={`${ROTULO} flex min-h-11 flex-1 items-center`}>Aparecer no Google</label>
            {/* O `after` leva o alvo do toque a 44px sem aumentar o desenho. */}
            <button
              type="button"
              role="switch"
              id="modelo-busca-aparecer"
              aria-checked={b.aparecer}
              aria-describedby="modelo-busca-aparecer-ajuda"
              className="pn-interruptor after:absolute after:inset-x-0 after:-inset-y-[9px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500"
              onClick={() => mudar({ aparecer: !b.aparecer })}
            >
              <span className="pn-interruptor__bolinha" />
            </button>
          </div>
          <p id="modelo-busca-aparecer-ajuda" className="text-13 text-slate-600">
            {dominioDoSite ? "Desligue numa página feita só para anúncios." : "Só aparecem na busca as páginas no domínio próprio da sua loja."}
            {modelo.filhos && " Vale também para cada endereço abaixo desta página."}
          </p>
        </div>
        <button type="submit" className={`${SECUNDARIO} justify-self-start`} disabled={!podeAgir || !buscaMudou || enviandoFoto}>
          Salvar
        </button>
        <Recado retorno={daBusca} />
      </form>

      <p className="border-t border-line-200 pt-4 text-15 text-volt-950">Conta no funil {nomeDoFunil(modelo.funil)}</p>
    </section>
  );
}
