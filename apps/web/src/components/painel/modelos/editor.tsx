"use client";

import React, { useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useGuardaDeSaida } from "@/components/painel/link-da-bio/guarda-de-saida";
import { useRole } from "@/components/painel/role-provider";
import { hasPermission } from "@/lib/permissions";
import { partesEmUso } from "@/lib/modelos/campos";
import { trocarLojaEMes } from "@/lib/modelos/contexto";
import { campoDoErro, errosPorParte, idDoCampo, parteDoCampo } from "@/lib/modelos/editor";
import { cn } from "@/lib/utils";

import { AcoesDePublicacao } from "./acoes-de-publicacao";
import { AvisoDoBrinde } from "./aviso-do-brinde";
import { CamposDaParte } from "./campos";
import { dadosDosAvisos, focarDepois, SECUNDARIO, type Formulario } from "./formulario";
import { FolhasDePublicacao } from "./folhas-de-publicacao";
import { CartaoDaPagina } from "./pagina-inteira";
import { PartesDaPagina } from "./partes-da-pagina";
import { Previa, type Largura, type Selecao } from "./previa";
import { statusDaPagina, temMudancas } from "./publicacao-regras";
import { CartaoDoTesteAb } from "./teste-ab";
import { useEditorPagina, type EditorPagina } from "./use-editor-pagina";
import { usePublicacao } from "./use-publicacao";

export type Aba = "campos" | "previa";

const ID_DA_PARTE = "modelo-parte-titulo";
const ABAS: readonly [Aba, string][] = [["campos", "Campos"], ["previa", "Prévia"]];

/** Editor de uma página-modelo: liga o estado (`useEditorPagina`) à tela. */
export function EditorDaPagina({ id }: { id: string }) {
  const editor = useEditorPagina(id);
  const { role } = useRole();
  const podePedir = role !== null && hasPermission(role, "billing:view");
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [cartaoSujo, setCartaoSujo] = useState(false);
  const folhaDeSaida = useGuardaDeSaida(editor.sujo || cartaoSujo, "O que você mudou nesta página e ainda não foi salvo vai se perder.", editor.descartar);
  const [selecao, setSelecao] = useState<Selecao>({ parte: "", daLista: 0 });
  const [aba, setAba] = useState<Aba>("campos");
  const [largura, setLargura] = useState<Largura>("celular");

  /** `campo` = o caminho a focar; sem ele, o título do painel de campos. */
  function escolherParte(parte: string, daLista: boolean, campo?: string) {
    setSelecao((s) => ({ parte, daLista: daLista ? s.daLista + 1 : s.daLista }));
    setAba("campos");
    focarDepois(campo ? idDoCampo(campo) : ID_DA_PARTE);
  }

  const publicacao = usePublicacao(editor, pedirConfirmacao, (parte, campo) => escolherParte(parte, true, campo));
  const { resposta, modelo, rascunho } = editor;
  const pagina = resposta?.pagina;
  const foraDoPlano = !!resposta?.foraDoPlano;
  const mudou = !!resposta && !!rascunho &&
    temMudancas(resposta.publicada, rascunho.conteudo, rascunho.escondidas, resposta.pagina.versaoDoModelo);

  async function excluir() {
    const ok = await pedirConfirmacao({
      titulo: "Excluir o rascunho?",
      texto: "A página e o que você escreveu nela são apagados. Não dá para desfazer.",
      rotulo: "Excluir rascunho",
      destrutivo: true,
    });
    if (ok) editor.excluir();
  }

  async function carregarASalva() {
    const ok = await pedirConfirmacao({
      titulo: "Carregar a versão salva?",
      texto: "O que você digitou e não foi salvo vai se perder.",
      rotulo: "Carregar a versão salva",
      destrutivo: true,
    });
    if (ok) editor.carregarASalva();
  }

  return (
    <>
      <TelaDoEditor
        publicacao={resposta && modelo && rascunho && pagina ? {
          situacao: statusDaPagina(pagina, mudou),
          aviso: publicacao.aviso,
          botoes: (
            <AcoesDePublicacao
              versao={pagina.versao}
              situacao={pagina.situacao}
              podePublicar={publicacao.podePublicar}
              podeAgir={publicacao.podeAgir}
              publicando={publicacao.publicando}
              foraDoPlano={foraDoPlano}
              podePedir={podePedir}
              aoPublicar={() => void publicacao.publicar()}
              aoVerVersoes={() => void publicacao.abrirVersoes()}
              aoPausar={() => void publicacao.pausar()}
              aoVoltarAoAr={() => void publicacao.voltarAoAr()}
            />
          ),
          cartao: (
            <>
              <CartaoDaPagina
                key={pagina.id}
                modelo={modelo}
                resposta={resposta}
                conteudo={rascunho.conteudo}
                escondidas={rascunho.escondidas}
                produtos={editor.produtos}
                podeAgir={publicacao.podeAgir}
                aoMudarEndereco={publicacao.mudarEndereco}
                aoSalvarBusca={publicacao.salvarBusca}
                aoMudarSujo={setCartaoSujo}
              />
              <CartaoDoTesteAb
                key={`teste-${pagina.id}`}
                modelo={modelo}
                resposta={resposta}
                produtos={editor.produtos}
                temRascunho={mudou}
                podeAgir={publicacao.podeAgir}
                pedirConfirmacao={pedirConfirmacao}
                aoTrocarAPagina={editor.carregar}
                podePedir={podePedir}
              />
            </>
          ),
        } : undefined}
        editor={{ ...editor, excluir: () => void excluir(), carregarASalva: () => void carregarASalva() }}
        selecao={selecao}
        aba={aba}
        largura={largura}
        aoEscolherParte={escolherParte}
        aoEscolherAba={setAba}
        aoTrocarLargura={() => setLargura((l) => (l === "celular" ? "computador" : "celular"))}
      />
      <FolhasDePublicacao
        publicacao={publicacao}
        modelo={modelo}
        mudou={mudou}
        pausada={pagina?.situacao === "pausada"}
        pronto={editor.carga === "ok"}
        ocupado={editor.emAcao}
        foraDoPlano={foraDoPlano}
        podePedir={podePedir}
      />
      {folhaDeConfirmacao}
      {folhaDeSaida}
    </>
  );
}

/** Com campo inválido, a situação diz qual e onde, e leva até lá. */
function Situacao({ editor, aoEscolherParte }: { editor: EditorPagina; aoEscolherParte: PropsDaTela["aoEscolherParte"] }) {
  const erro = editor.situacao === "invalido" ? editor.erros[0] : undefined;
  const parte = erro && editor.modelo ? parteDoCampo(editor.modelo, erro.campo) : undefined;
  if (!erro || !parte) return textoDaSituacao(editor);
  return (
    <button type="button" className="min-h-11 text-left font-semibold underline" onClick={() => aoEscolherParte(parte.id, true, erro.campo)}>
      {`Corrija ${erro.nome || "o campo marcado"} em ${parte.nome}`}
    </button>
  );
}

function textoDaSituacao(editor: EditorPagina): string {
  switch (editor.situacao) {
    case "salvo":
      return "Rascunho salvo";
    case "pendente":
      return "Alterações não salvas";
    case "salvando":
      return "Salvando…";
    case "invalido":
      return "Corrija o campo marcado para salvar";
    case "conflito":
      return "Não salvou: outra pessoa salvou antes";
    case "falhou":
      return "Não salvou";
  }
}

function Voltar() {
  return (
    <Link href="/painel/pages" className="inline-flex min-h-11 items-center gap-1.5 text-15 font-semibold text-slate-600 hover:text-volt-950">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Páginas
    </Link>
  );
}

function SemPagina({ editor }: { editor: EditorPagina }) {
  if (editor.carga === "carregando") {
    return (
      <div role="status" className="space-y-3">
        <span className="sr-only">Carregando a página…</span>
        <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
        <div aria-hidden="true" className="pn-skeleton h-72 rounded-xl" />
      </div>
    );
  }
  if (editor.carga === "erro") return <ErroDeCarga titulo="Não deu para carregar a página." aoTentarDeNovo={editor.carregar} />;
  return (
    <div className="pn-card rounded-xl p-6">
      <p className="text-15 text-volt-950">
        {editor.carga === "sem_modelo"
          ? "O modelo desta página não está mais disponível, por isso ela não abre no editor."
          : "Esta página não existe ou foi excluída."}
      </p>
      <Link href="/painel/pages" className={cn(SECUNDARIO, "mt-3")}>Voltar para Páginas</Link>
    </div>
  );
}

type PropsDaTela = {
  editor: EditorPagina;
  selecao: Selecao;
  aba: Aba;
  largura: Largura;
  aoEscolherParte: (parte: string, daLista: boolean, campo?: string) => void;
  aoEscolherAba: (aba: Aba) => void;
  aoTrocarLargura: () => void;
  /** O que a publicação põe na tela. */
  publicacao?: { situacao: string; aviso: string | null; botoes: ReactNode; cartao: ReactNode };
};

/** A tela (mockup "Editor"). Só desenha: o estado vem de `useEditorPagina`. */
export function TelaDoEditor({ editor, selecao, aba, largura, aoEscolherParte, aoEscolherAba, aoTrocarLargura, publicacao }: PropsDaTela) {
  const { resposta, modelo, rascunho, situacao } = editor;
  const moldura = "mx-auto w-full max-w-[1440px] px-4 pb-24 pt-4 lg:px-8";
  if (editor.carga !== "ok" || !resposta || !modelo || !rascunho) {
    return (
      <div className={moldura}>
        <Voltar />
        <div className="mt-3"><SemPagina editor={editor} /></div>
      </div>
    );
  }

  const partes = partesEmUso(modelo, rascunho.conteudo);
  const parte = partes.find((p) => p.id === selecao.parte) ?? partes[0];
  const escondida = rascunho.escondidas.includes(parte.id);
  // O que o servidor recusou, levado ao campo (ou ao bloco) da tela.
  const recusado = editor.campoDaFalha
    ? campoDoErro(modelo, editor.campoDaFalha.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p))).campo
    : "";
  const parteRecusada = recusado ? parteDoCampo(modelo, recusado) : undefined;
  const form: Formulario = {
    conteudo: rascunho.conteudo,
    modeloId: modelo.id,
    campanhas: resposta.campanhas,
    chats: resposta.chats,
    paginas: resposta.paginas,
    artigos: resposta.blog?.artigos.map((a) => ({ caminho: a.caminho, titulo: trocarLojaEMes(a.titulo, resposta.marca) })),
    produtos: editor.produtos,
    produtosFalharam: editor.produtosFalharam,
    recarregarProdutos: editor.recarregarProdutos,
    erros: new Map([
      ...(recusado && editor.falha ? [[recusado, editor.falha] as const] : []),
      ...editor.erros.map((e) => [e.campo, e.mensagem] as const),
    ]),
    avisos: dadosDosAvisos(resposta, editor.produtos, editor.produtosFalharam),
    aplicar: editor.aplicar,
  };
  const problema = situacao === "conflito" || situacao === "falhou" || situacao === "invalido";

  function aoTeclarNaAba(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const outra: Aba = aba === "campos" ? "previa" : "campos";
    aoEscolherAba(outra);
    document.getElementById(`modelo-aba-${outra}`)?.focus();
  }

  return (
    <div className={moldura}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Voltar />
        <h1 className="min-w-0 break-words font-brand text-[22px] font-bold leading-tight text-volt-950">{resposta.pagina.nome}</h1>
        {publicacao && (
          <p role="status" className="rounded-full border border-line-200 bg-paper-0 px-3 py-1 text-13 font-semibold text-volt-950">
            {publicacao.situacao}
          </p>
        )}
        <p aria-live="polite" className={cn("text-13", problema ? "font-semibold text-danger-700" : "text-slate-600")}>
          <Situacao editor={editor} aoEscolherParte={aoEscolherParte} />
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className={SECUNDARIO} disabled={!editor.podeDesfazer} onClick={editor.desfazer} title="Desfazer a última mudança">
            Desfazer
          </button>
          <button type="button" className={SECUNDARIO} onClick={aoTrocarLargura}>
            {largura === "celular" ? "Ver no computador" : "Ver no celular"}
          </button>
          {resposta.pagina.versao === null && (
            <button type="button" className={SECUNDARIO} disabled={editor.emAcao} onClick={editor.excluir}>Excluir rascunho</button>
          )}
          {publicacao?.botoes}
        </div>
      </header>

      {publicacao?.aviso && (
        <p role="status" className="pn-aviso mt-3 rounded-[var(--radius-control)]">{publicacao.aviso}</p>
      )}

      {situacao === "conflito" && (
        <div role="alert" className="pn-aviso mt-3 flex flex-wrap items-center gap-3 rounded-[var(--radius-control)]">
          <p className="min-w-0 flex-1">Outra pessoa salvou antes. O que você digitou continua na tela.</p>
          <button type="button" className={SECUNDARIO} onClick={editor.carregarASalva}>Carregar a versão salva</button>
        </div>
      )}
      {(situacao === "falhou" || editor.falha) && (
        <div role="alert" className="pn-aviso mt-3 flex flex-wrap items-center gap-3 rounded-[var(--radius-control)]">
          <p className="min-w-0 flex-1">{editor.falha ?? "Não salvou. Confira a internet e tente de novo."}</p>
          {parteRecusada && (
            <button type="button" className={SECUNDARIO} onClick={() => aoEscolherParte(parteRecusada.id, true, recusado)}>Ver onde</button>
          )}
          {situacao === "falhou" && <button type="button" className={SECUNDARIO} onClick={editor.tentarDeNovo}>Tentar de novo</button>}
        </div>
      )}
      {editor.invalidos.length > 0 && (
        <p className="pn-aviso mt-3 rounded-[var(--radius-control)]">
          Estes campos tinham um valor que não abre e voltaram ao texto de exemplo:{" "}
          {[...new Set(editor.invalidos.map((i) => i.nome))].join(", ")}. A troca é salva na sua próxima mudança. Confira antes de publicar.
        </p>
      )}

      <div role="tablist" aria-label="O que ver" className="mt-3 flex border-b border-line-200 xl:hidden">
        {ABAS.map(([id, nome]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`modelo-aba-${id}`}
            aria-selected={aba === id}
            aria-controls={`modelo-painel-${id}`}
            tabIndex={aba === id ? 0 : -1}
            onClick={() => aoEscolherAba(id)}
            onKeyDown={aoTeclarNaAba}
            className={cn(
              "min-h-11 flex-1 border-b-2 font-brand text-15 font-bold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-cobalt-500",
              aba === id ? "text-volt-950 shadow-[inset_0_-2px_0_var(--color-volt-950)]" : "text-slate-600",
            )}
          >
            {nome}
          </button>
        ))}
      </div>

      {/* No computador, a lista e a prévia ficam à vista enquanto os campos rolam: os de um artigo passam de dez telas. */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[230px_minmax(0,1fr)_360px] xl:items-start">
        <div className={cn("xl:sticky xl:top-[72px]", aba !== "campos" && "max-xl:hidden")}>
          <PartesDaPagina partes={partes} escondidas={rascunho.escondidas} comErro={errosPorParte(modelo, editor.erros)} escolhida={parte.id} aoEscolher={(p) => aoEscolherParte(p, true)} />
        </div>
        <div id="modelo-painel-previa" role="tabpanel" aria-labelledby="modelo-aba-previa" className={cn("min-w-0 xl:sticky xl:top-[72px]", aba !== "previa" && "max-xl:hidden")}>
          <Previa
            modelo={modelo}
            resposta={resposta}
            conteudo={rascunho.conteudo}
            escondidas={rascunho.escondidas}
            produtos={editor.produtos}
            largura={largura}
            selecao={{ parte: parte.id, daLista: selecao.daLista }}
            aoEscolherParte={(p) => aoEscolherParte(p, false)}
          />
        </div>
        <div className={cn("grid min-w-0 gap-4", aba !== "campos" && "max-xl:hidden")}>
        <section id="modelo-painel-campos" role="tabpanel" aria-labelledby="modelo-aba-campos" className="pn-card min-w-0 rounded-xl p-4">
          <h2 id={ID_DA_PARTE} tabIndex={-1} className="font-brand text-20 font-bold text-volt-950 focus:outline-none">{parte.nome}</h2>
          {parte.podeEsconder && (
            <button type="button" className={cn(SECUNDARIO, "mt-2")} onClick={() => editor.alternarEscondida(parte.id)}>
              {escondida ? "Mostrar esta parte" : "Esconder esta parte"}
            </button>
          )}
          {modelo.mostraBrinde && <AvisoDoBrinde parte={parte.id} motivo={resposta.brindeRecusado} />}
          <div className="mt-4">
            <CamposDaParte campos={parte.campos} conteudo={rascunho.conteudo} form={form} />
          </div>
          <Link href="/painel/pages/site/dados" className={cn(SECUNDARIO, "mt-4")}>Dados da loja</Link>
        </section>
        {publicacao?.cartao}
        </div>
      </div>
    </div>
  );
}
