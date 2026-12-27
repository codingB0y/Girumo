import React, { memo, useState, type ClipboardEvent } from "react";
import { Plus } from "lucide-react";

import { CartaoDoSku, EscolhaDeProdutos } from "@/components/painel/produtos/escolha-de-produtos";
import { idDoCampo } from "@/lib/modelos/editor";
import { linhasDaTabela, recusaDaTabela, recusaDasLinhas, textoDaTabela, TIPOS_DE_BLOCO, type TipoDeBloco } from "@/lib/modelos/rico/edicao";
import type { BlocoRico, Campo } from "@/lib/modelos/tipos";
import { cn } from "@/lib/utils";

import { AreaMarcada } from "./area-marcada";
import { BotoesDeOrdem } from "./botoes-de-ordem";
import { CampoFoto } from "./campo-foto";
import { CampoVideo } from "./campo-video";
import { ENTRADA, focarDepois, produtosVisiveis, SECUNDARIO, type Formulario, type ProdutoDoEditor } from "./formulario";
import { Erro } from "./moldura-do-campo";

/** Os tetos do servidor para um bloco (`rico/blocos.ts`). */
const BLOCO_MAX = 5000;
const SUBTITULO_MAX = 200;
const ITEM_MAX = 2000;
const LINHAS_MAX = 50;

const CAIXA_LINHAS_MAX = 20;
const CAIXA_ITEM_MAX = 1000;

/** O que foi digitado num bloco de lista, um item por linha. Os tetos são conferidos antes (`recusaDasLinhas`). */
export const itensDoBloco = (texto: string): string[] => texto.split("\n");

export const NOMES = Object.fromEntries(TIPOS_DE_BLOCO.map((t) => [t.tipo, t.nome])) as Record<TipoDeBloco, string>;

const FOTO_DO_BLOCO: Extract<Campo, { tipo: "foto" }> = {
  id: "foto", nome: "Foto", tipo: "foto", proporcao: [3, 2], minimo: [800, 500], semCorte: true,
};
const FOTO_DO_CARTAO: Extract<Campo, { tipo: "foto" }> = {
  id: "foto", nome: "Foto do cartão", tipo: "foto", proporcao: [9, 16], minimo: [360, 640], opcional: true,
  ajuda: "Sem ela, vale a primeira foto do produto.",
};
const LINK_DO_VIDEO: Extract<Campo, { tipo: "video" }> = { id: "video", nome: "Link do vídeo", tipo: "video" };
const CAPA_DO_VIDEO: Extract<Campo, { tipo: "foto" }> = {
  id: "capa", nome: "Capa do vídeo", tipo: "foto", proporcao: [9, 16], minimo: [360, 640],
  ajuda: "Use uma foto em pé (na vertical). Em vídeo deitado aparece só uma faixa dela: confira o enquadramento.",
};
const SEM_ERROS: ReadonlyMap<string, string> = new Map();
const ROTULO = "text-13 text-slate-600";

/** O que um bloco faz no campo. Uma só para todos e sempre a mesma: é o que deixa cada linha parada enquanto se digita. */
export type Acoes = {
  /** `chave` = o pedaço que está sendo digitado; `null` = passo próprio do desfazer. */
  mudar: (i: number, muda: (b: BlocoRico) => BlocoRico, chave: string | null) => void;
  mover: (i: number, passo: -1 | 1) => void;
  tirar: (i: number) => void;
  inserir: (i: number, tipo: TipoDeBloco) => void;
  colar: (i: number, e: ClipboardEvent<HTMLTextAreaElement>) => void;
  aplicar: Formulario["aplicar"];
  recarregarProdutos: () => void;
};

export type PropsDoBloco = {
  /** O caminho do campo `rico`. */
  caminho: string;
  bloco: BlocoRico;
  i: number;
  total: number;
  cheio: boolean;
  erro?: string;
  aviso?: string;
  modeloId: string;
  /** Os tipos que o campo aceita; sem isto, todos. */
  tipos?: readonly TipoDeBloco[];
  /** `null` enquanto carrega; só chega no bloco de produto. */
  produtos?: readonly ProdutoDoEditor[] | null;
  produtosFalharam?: boolean;
  acoes: Acoes;
};

/** Chave opcional vazia sai do bloco: o esquema não aceita `null` nem `false`. */
function comOpcional<T extends BlocoRico>(bloco: T, chave: keyof T, valor: unknown): T {
  const novo = { ...bloco, [chave]: valor };
  if (!valor) delete novo[chave];
  return novo;
}

function Marcavel({ id, rotulo, marcado, aoMudar }: { id: string; rotulo: string; marcado: boolean; aoMudar: (sim: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-15 text-volt-950">
      <input id={id} type="checkbox" className="h-5 w-5 flex-none accent-volt-950" checked={marcado} onChange={(e) => aoMudar(e.target.checked)} />
      {rotulo}
    </label>
  );
}

function Linha({ id, rotulo, valor, max, exemplo, aoMudar }: {
  id: string; rotulo: string; valor: string; max: number; exemplo?: string; aoMudar: (v: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={ROTULO}>{rotulo}</label>
      <input id={id} type="text" maxLength={max} placeholder={exemplo} className={ENTRADA} value={valor} onChange={(e) => aoMudar(e.target.value)} />
    </div>
  );
}

/** A tabela em texto. O que se digita fica como está enquanto disser a mesma coisa que o bloco. */
function Tabela({ id, bloco, aoMudar }: { id: string; bloco: Extract<BlocoRico, { tipo: "tabela" }>; aoMudar: (texto: string) => void }) {
  const [digitado, setDigitado] = useState(() => textoDaTabela(bloco));
  const salvo = textoDaTabela(bloco);
  const valor = textoDaTabela(linhasDaTabela(digitado)) === salvo ? digitado : salvo;
  const [recusa, setRecusa] = useState<string | null>(null);
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={ROTULO}>Linhas da tabela</label>
      <textarea
        id={id}
        rows={Math.min(12, Math.max(4, bloco.linhas.length + 2))}
        className={`${ENTRADA} font-mono`}
        value={valor}
        aria-describedby={`${id}-dica`}
        onChange={(e) => {
          const motivo = recusaDaTabela(e.target.value);
          setRecusa(motivo);
          if (motivo) return;
          setDigitado(e.target.value);
          aoMudar(e.target.value);
        }}
      />
      {recusa && <p role="alert" className="text-13 font-medium text-danger-700">{recusa}</p>}
      <p id={`${id}-dica`} className={ROTULO}>
        Uma linha por linha, colunas separadas por “ | ”. A primeira linha é o cabeçalho. Até 8 colunas e 60 linhas.
      </p>
    </div>
  );
}

function Miolo({ bloco, i, caminho, modeloId, produtos = null, produtosFalharam, acoes }: PropsDoBloco) {
  const base = `${caminho}.${i}`;
  const id = idDoCampo(base);
  const digitar = (pedaco: string, muda: (b: BlocoRico) => BlocoRico) => acoes.mudar(i, muda, pedaco);
  const passo = (muda: (b: BlocoRico) => BlocoRico) => acoes.mudar(i, muda, null);
  const formDaFoto = { modeloId, aplicar: acoes.aplicar, erros: SEM_ERROS };
  const texto = (rotulo: string, escondido: boolean, valor: string, max: number | undefined, muda: (b: BlocoRico, v: string) => BlocoRico, colar = true, recusar?: (v: string) => string | null) => (
    <AreaMarcada
      id={`${id}-texto`}
      rotulo={rotulo}
      rotuloEscondido={escondido}
      valor={valor}
      max={max}
      aoMudar={(v, digitando) => (digitando ? digitar : (_: string, m: (b: BlocoRico) => BlocoRico) => passo(m))("texto", (b) => muda(b, v))}
      aoColar={colar ? (e) => acoes.colar(i, e) : undefined}
      recusar={recusar}
    />
  );
  const escondido = `Bloco ${i + 1}: ${NOMES[bloco.tipo].toLowerCase()}`;

  switch (bloco.tipo) {
    case "paragrafo":
      return texto(escondido, true, bloco.texto, BLOCO_MAX, (b, v) => ({ ...b, texto: v }) as BlocoRico);
    case "subtitulo":
      return (
        <>
          {texto(escondido, true, bloco.texto, SUBTITULO_MAX, (b, v) => ({ ...b, texto: v }) as BlocoRico)}
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-nivel`} className={ROTULO}>Tamanho do subtítulo</label>
            <select
              id={`${id}-nivel`}
              className={ENTRADA}
              value={bloco.nivel === 3 ? "3" : "2"}
              onChange={(e) => passo((b) => comOpcional(b as typeof bloco, "nivel", e.target.value === "3" ? 3 : undefined))}
            >
              <option value="2">{modeloId === "texto" ? "Título de seção" : "Título de seção (entra no índice)"}</option>
              <option value="3">Subtítulo menor</option>
            </select>
          </div>
          {bloco.ancora && <p className={ROTULO}>O link direto para este trecho termina em #{bloco.ancora} e não muda se você mudar o título.</p>}
        </>
      );
    case "citacao":
      return (
        <>
          {texto(escondido, true, bloco.texto, BLOCO_MAX, (b, v) => ({ ...b, texto: v }) as BlocoRico)}
          <Linha id={`${id}-autor`} rotulo="Quem disse (opcional)" max={120} valor={bloco.autor ?? ""}
            aoMudar={(v) => digitar("autor", (b) => comOpcional(b as typeof bloco, "autor", v))} />
        </>
      );
    case "lista":
      return (
        <>
          {texto("Itens da lista (um por linha)", false, bloco.itens.join("\n"), undefined, (b, v) => ({ ...b, itens: itensDoBloco(v) }) as BlocoRico,
            true, (v) => recusaDasLinhas(v, LINHAS_MAX, ITEM_MAX))}
          <Marcavel id={`${id}-numerada`} rotulo="Numerada" marcado={bloco.ordenada === true}
            aoMudar={(sim) => passo((b) => comOpcional(b as typeof bloco, "ordenada", sim || undefined))} />
        </>
      );
    case "foto":
      return (
        <>
          <CampoFoto campo={FOTO_DO_BLOCO} caminho={`${base}.foto`} valor={bloco.foto} form={formDaFoto} semSugestao />
          <Linha id={`${id}-legenda`} rotulo="Legenda (opcional)" max={500} valor={bloco.legenda ?? ""}
            aoMudar={(v) => digitar("legenda", (b) => comOpcional(b as typeof bloco, "legenda", v))} />
          <Marcavel id={`${id}-meia`} rotulo="Lado a lado com a próxima foto" marcado={bloco.meia === true}
            aoMudar={(sim) => passo((b) => comOpcional(b as typeof bloco, "meia", sim || undefined))} />
          {bloco.meia && <p className={ROTULO}>Marque também na foto seguinte: as duas ficam lado a lado.</p>}
          <Marcavel id={`${id}-ampliar`} rotulo="Abrir maior ao tocar" marcado={bloco.ampliar === true}
            aoMudar={(sim) => passo((b) => comOpcional(b as typeof bloco, "ampliar", sim || undefined))} />
          <p className={ROTULO}>Bom para infográficos: quem lê toca na foto e vê ela grande.</p>
        </>
      );
    case "video":
      return (
        <>
          <CampoVideo campo={LINK_DO_VIDEO} caminho={`${base}.video`} valor={bloco.video} form={formDaFoto} />
          <CampoFoto campo={CAPA_DO_VIDEO} caminho={`${base}.capa`} valor={bloco.capa} form={formDaFoto} semSugestao />
          <Linha id={`${id}-titulo`} rotulo="Nome do vídeo" max={60} valor={bloco.titulo}
            aoMudar={(v) => digitar("titulo", (b) => ({ ...b, titulo: v }) as BlocoRico)} />
          <Linha id={`${id}-texto`} rotulo="Linha menor embaixo (opcional)" max={80} valor={bloco.texto ?? ""}
            aoMudar={(v) => digitar("texto", (b) => comOpcional(b as typeof bloco, "texto", v))} />
          {(!bloco.video || !bloco.capa) && <p className={ROTULO}>Sem o vídeo e a capa, este bloco não aparece na página.</p>}
        </>
      );
    case "tabela":
      return <Tabela id={`${id}-texto`} bloco={bloco} aoMudar={(v) => digitar("tabela", (b) => ({ ...b, ...linhasDaTabela(v) }) as BlocoRico)} />;
    case "produto": {
      const visiveis = produtosVisiveis(produtos);
      const escolhido = produtos?.find((p) => p.sku === bloco.sku) ?? null;
      return (
        <>
          {produtos === null && <p className={ROTULO}>Carregando produtos…</p>}
          {produtosFalharam && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-13 font-medium text-danger-700">Não deu para carregar os produtos.</p>
              <button type="button" className={SECUNDARIO} onClick={acoes.recarregarProdutos}>Tentar de novo</button>
            </div>
          )}
          {bloco.sku && produtos !== null && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-200 p-2">
              <span className="min-w-0 flex-1 basis-48">
                {produtosFalharam ? <span className="text-15 text-volt-950 [overflow-wrap:anywhere]">{bloco.sku}</span> : <CartaoDoSku produto={escolhido} sku={bloco.sku} />}
              </span>
              <button
                type="button"
                id={`${id}-trocar`}
                className={SECUNDARIO}
                onClick={() => {
                  passo((b) => ({ ...b, sku: "" }) as BlocoRico);
                  // O botão sai da tela: o foco vai para a busca de produto.
                  requestAnimationFrame(() => document.getElementById(id)?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
                }}
              >
                Trocar produto
              </button>
            </div>
          )}
          {!bloco.sku && produtos !== null && !produtosFalharam && (
            visiveis.length === 0
              ? <p className={ROTULO}>Nenhum produto para escolher ainda.</p>
              : (
                <EscolhaDeProdutos
                  produtos={visiveis}
                  marcados={[]}
                  max={1}
                  aoMudar={([sku]) => {
                    passo((b) => ({ ...b, sku: sku ?? "" }) as BlocoRico);
                    focarDepois(`${id}-trocar`);
                  }}
                />
              )
          )}
          <Linha id={`${id}-pecas`} rotulo="Quantas peças vêm (só em kit)" max={12} valor={bloco.pecas ?? ""}
            aoMudar={(v) => digitar("pecas", (b) => comOpcional(b as typeof bloco, "pecas", v))} />
          {!bloco.compacto && (
            <Linha id={`${id}-quantidade`} rotulo="Quantidade no cartão (opcional)" max={60} exemplo="10 peças" valor={bloco.quantidade ?? ""}
              aoMudar={(v) => digitar("quantidade", (b) => comOpcional(b as typeof bloco, "quantidade", v))} />
          )}
          <Linha id={`${id}-frase`} rotulo="Frase embaixo do preço (opcional)" max={500} valor={bloco.texto ?? ""}
            aoMudar={(v) => digitar("frase", (b) => comOpcional(b as typeof bloco, "texto", v))} />
          <Marcavel id={`${id}-compacto`} rotulo="Mostrar só o botão de comprar, com o nome" marcado={bloco.compacto === true}
            aoMudar={(sim) => passo((b) => comOpcional(b as typeof bloco, "compacto", sim || undefined))} />
          {!bloco.compacto && <CampoFoto campo={FOTO_DO_CARTAO} caminho={`${base}.foto`} valor={bloco.foto ?? null} form={formDaFoto} semSugestao />}
        </>
      );
    }
    case "caixa":
      return (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-estilo`} className={ROTULO}>Estilo da caixa</label>
            <select id={`${id}-estilo`} className={ENTRADA} value={bloco.estilo}
              onChange={(e) => passo((b) => ({ ...b, estilo: e.target.value as typeof bloco.estilo }) as BlocoRico)}>
              <option value="nota">Nota</option>
              <option value="etiqueta">Etiqueta</option>
              <option value="azul">Caixa em destaque</option>
            </select>
          </div>
          <Linha id={`${id}-titulo`} rotulo="Título da caixa" max={120} valor={bloco.titulo}
            aoMudar={(v) => digitar("titulo", (b) => ({ ...b, titulo: v }) as BlocoRico)} />
          {texto("Linhas da caixa (uma por linha)", false, bloco.itens.join("\n"), undefined,
            (b, v) => ({ ...b, itens: v ? itensDoBloco(v) : [] }) as BlocoRico, false,
            (v) => recusaDasLinhas(v, CAIXA_LINHAS_MAX, CAIXA_ITEM_MAX))}
          {bloco.estilo === "etiqueta" && <p className={ROTULO}>Para pôr um detalhe menor embaixo, escreva “texto | detalhe”.</p>}
        </>
      );
    case "chamada":
      return <p className={ROTULO}>Aqui entra o convite da parte “Convite durante a leitura”. O texto e os botões são escritos lá.</p>;
    case "pergunta":
      return (
        <>
          <Linha id={`${id}-pergunta`} rotulo="Pergunta" max={300} valor={bloco.pergunta}
            aoMudar={(v) => digitar("pergunta", (b) => ({ ...b, pergunta: v }) as BlocoRico)} />
          {texto("Resposta", false, bloco.resposta, 2000, (b, v) => ({ ...b, resposta: v }) as BlocoRico, false)}
        </>
      );
  }
}

/** Os botões dos tipos de bloco, para o fim do texto e para o meio. */
export function EscolhaDeTipo({ rotulo, prefixo, desligada, aoEscolher, tipos }: {
  rotulo: string;
  prefixo: string;
  desligada: boolean;
  aoEscolher: (tipo: TipoDeBloco) => void;
  tipos?: readonly TipoDeBloco[];
}) {
  return (
    <div role="group" aria-label={rotulo} className="flex flex-wrap gap-2">
      {TIPOS_DE_BLOCO.filter((t) => !tipos || tipos.includes(t.tipo)).map(({ tipo, nome }) => (
        <button key={tipo} type="button" className={`${SECUNDARIO} !text-13`} disabled={desligada} onClick={() => aoEscolher(tipo)}>
          {prefixo ? `${prefixo} ${nome.toLowerCase()}` : nome}
        </button>
      ))}
    </div>
  );
}

export const BlocoDoTexto = memo(function BlocoDoTexto(props: PropsDoBloco) {
  const { caminho, bloco, i, total, cheio, erro, aviso, acoes } = props;
  const [inserindo, setInserindo] = useState(false);
  const base = idDoCampo(caminho);
  const onde = `${caminho}.${i}`;
  const id = idDoCampo(onde);
  return (
    <li
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-nome`}
      className={cn("grid min-w-0 gap-2 rounded-lg border p-3 focus-visible:outline-2 focus-visible:outline-cobalt-500", erro ? "border-danger-700" : "border-line-200")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${id}-nome`} className="text-13 font-semibold text-volt-950">{`${i + 1}. ${NOMES[bloco.tipo]}`}</span>
        <BotoesDeOrdem
          nome={`bloco ${i + 1}`}
          base={base}
          posicao={i}
          total={total}
          podeTirar
          mover={(passo) => acoes.mover(i, passo)}
          tirar={() => acoes.tirar(i)}
          depoisDeTirar={base}
        />
      </div>
      <Miolo {...props} />
      <Erro caminho={onde} erro={erro} />
      {aviso && <p role="status" className="pn-aviso rounded-lg text-13">{aviso}</p>}
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-1.5 justify-self-start text-13 font-semibold text-volt-950 underline disabled:opacity-45"
        aria-expanded={inserindo}
        aria-label={`Inserir abaixo do bloco ${i + 1}`}
        disabled={cheio}
        onClick={() => setInserindo((v) => !v)}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Inserir abaixo
      </button>
      {inserindo && !cheio && (
        <EscolhaDeTipo
          rotulo={`Tipo do bloco a inserir abaixo do bloco ${i + 1}`}
          prefixo=""
          tipos={props.tipos}
          desligada={false}
          aoEscolher={(tipo) => {
            setInserindo(false);
            acoes.inserir(i, tipo);
          }}
        />
      )}
    </li>
  );
});
