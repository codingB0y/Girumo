import React, { useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";

import { chaveDoBloco, idDoCampo, mudarBloco, mudarCampo } from "@/lib/modelos/editor";
import { valorNoCaminho } from "@/lib/modelos/contexto";
import { blocoVazio } from "@/lib/modelos/rico/blocos";
import { htmlParaBlocos, textoParaBlocos, type Colado } from "@/lib/modelos/rico/colar";
import { avisoDoColado, blocoNovo, juntarColados, pedeBlocos, temFormato, type TipoDeBloco } from "@/lib/modelos/rico/edicao";
import type { BlocoRico, Campo, Conteudo } from "@/lib/modelos/tipos";

import { BlocoDoTexto, EscolhaDeTipo, itensDoBloco, type Acoes } from "./bloco-rico";
import { ENTRADA, SECUNDARIO, type Formulario } from "./formulario";
import { Moldura } from "./moldura-do-campo";

export { itensDoBloco };

type Props = { campo: Extract<Campo, { tipo: "rico" }>; caminho: string; valor: BlocoRico[]; form: Formulario };
type Aviso = { onde: number | null; texto: string };

/** Só para ler: o `DOMParser` não carrega nem roda nada, e nada disto entra na tela. */
const lerHtml = (html: string): Colado => htmlParaBlocos(new DOMParser().parseFromString(html, "text/html").body);

const blocosEm = (c: Conteudo, caminho: string): BlocoRico[] => {
  const v = valorNoCaminho(c, caminho);
  return Array.isArray(v) ? (v as BlocoRico[]) : [];
};

/** O colado sem os tipos de bloco que o campo não aceita. */
const soAceitos = (blocos: Colado["blocos"], tipos: readonly BlocoRico["tipo"][] | undefined): Colado["blocos"] =>
  tipos ? blocos.filter((b) => tipos.includes(b.tipo)) : blocos;

/** Leva o foco ao primeiro controle do bloco, depois que ele for desenhado. */
function focarNoBloco(id: string): void {
  requestAnimationFrame(() => {
    const bloco = document.getElementById(id);
    (bloco?.querySelector<HTMLElement>("textarea, select, input:not([type=file])") ?? bloco)?.focus();
  });
}

export function CampoRico({ campo, caminho, valor, form }: Props) {
  const id = idDoCampo(caminho);
  const { aplicar, recarregarProdutos } = form;
  const semFoto = campo.blocos !== undefined && !campo.blocos.includes("foto");
  const tipos = campo.blocos;
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [colado, setColado] = useState("");
  /** Para quem cola: o texto de agora, sem refazer as ações a cada letra. */
  const atual = useRef(valor);
  useEffect(() => {
    atual.current = valor;
  }, [valor]);

  const acoes = useMemo<Acoes>(() => {
    const trocarTudo = (muda: (blocos: BlocoRico[]) => BlocoRico[], chave: string | null) =>
      aplicar((c) => mudarCampo(c, caminho, muda(blocosEm(c, caminho))), chave);
    const mudar: Acoes["mudar"] = (i, muda, chave) => {
      const bloco = atual.current[i];
      aplicar((c) => mudarBloco(c, caminho, i, muda), chave && bloco ? `${caminho}.${chaveDoBloco(bloco)}.${chave}` : null);
    };
    function entrar(posicao: number | null, lido: Colado) {
      const r = juntarColados(atual.current, posicao, soAceitos(lido.blocos, campo.blocos), campo.max);
      const texto = avisoDoColado(r.entraram, lido.fotosFora, lido.cortados + r.cortados, semFoto);
      if (r.entraram) trocarTudo(() => r.blocos, null);
      return texto;
    }
    return {
      mudar,
      aplicar,
      recarregarProdutos,
      mover: (i, passo) =>
        trocarTudo((blocos) => {
          const novo = [...blocos];
          [novo[i], novo[i + passo]] = [novo[i + passo], novo[i]];
          return novo;
        }, null),
      tirar: (i) => {
        setAviso(null);
        trocarTudo((blocos) => blocos.filter((_, n) => n !== i), null);
      },
      inserir: (i, tipo) => {
        setAviso(null);
        trocarTudo((blocos) => [...blocos.slice(0, i + 1), blocoNovo(tipo), ...blocos.slice(i + 1)], null);
        focarNoBloco(idDoCampo(`${caminho}.${i + 1}`));
      },
      colar(i, e: ClipboardEvent<HTMLTextAreaElement>) {
        const html = e.clipboardData.getData("text/html");
        if (!html) {
          const plano = e.clipboardData.getData("text/plain");
          const { selectionStart: inicio, selectionEnd: fim, value: valor, maxLength } = e.currentTarget;
          // Lista não tem `maxLength`: o que passa do teto dela é recusado na própria caixa.
          if (maxLength < 0 || !pedeBlocos(plano, { valor, inicio, fim, max: maxLength })) return;
          e.preventDefault();
          const onde = blocoVazio(atual.current[i]) ? i : i + 1;
          setAviso({ onde, texto: `O texto colado virou blocos para não perder nada. ${entrar(i, textoParaBlocos(plano))}` });
          return;
        }
        const lido = lerHtml(html);
        // Texto corrido sem formato: a colagem normal já faz o certo.
        if (!temFormato(lido) && !lido.fotosFora) return;
        e.preventDefault();
        const bloco = atual.current[i];
        const [primeiro] = lido.blocos;
        // Um trecho só, no meio de um texto já escrito: entra onde está o cursor, com o negrito e o link dele.
        if (lido.blocos.length === 1 && primeiro.tipo === "paragrafo" && !blocoVazio(bloco) && "texto" in bloco && bloco.tipo !== "produto") {
          const { selectionStart, selectionEnd, value, maxLength } = e.currentTarget;
          const novo = value.slice(0, selectionStart) + primeiro.texto + value.slice(selectionEnd);
          if (maxLength < 0 || novo.length <= maxLength) {
            mudar(i, (b) => ({ ...b, texto: novo }) as BlocoRico, null);
            setAviso(lido.fotosFora || lido.cortados ? { onde: i, texto: avisoDoColado(1, lido.fotosFora, lido.cortados, semFoto) } : null);
            return;
          }
        }
        const onde = blocoVazio(bloco) ? i : i + 1;
        setAviso({ onde, texto: entrar(i, lido) });
      },
    };
  }, [aplicar, recarregarProdutos, caminho, campo.max, campo.blocos, semFoto]);

  function colarNoFim(lido: Colado) {
    const r = juntarColados(atual.current, null, soAceitos(lido.blocos, campo.blocos), campo.max);
    if (r.entraram) aplicar((c) => mudarCampo(c, caminho, r.blocos), null);
    setAviso({ onde: null, texto: avisoDoColado(r.entraram, lido.fotosFora, lido.cortados + r.cortados, semFoto) });
  }

  function adicionar(tipo: TipoDeBloco) {
    setAviso(null);
    aplicar((c) => mudarCampo(c, caminho, [...blocosEm(c, caminho), blocoNovo(tipo)]), null);
    focarNoBloco(idDoCampo(`${caminho}.${valor.length}`));
  }

  const cheio = valor.length >= campo.max;
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} rotulaControle={false}>
      <div className="grid gap-1.5 rounded-lg bg-canvas-100 p-3">
        <label htmlFor={`${id}-colar`} className="text-13 font-semibold text-volt-950">Colar um texto pronto</label>
        <textarea
          id={`${id}-colar`}
          rows={2}
          className={ENTRADA}
          value={colado}
          placeholder="Cole aqui o texto do Word, do Google Docs ou de um site"
          aria-describedby={`${id}-colar-dica`}
          onChange={(e) => setColado(e.target.value)}
          onPaste={(e) => {
            const html = e.clipboardData.getData("text/html");
            const plano = e.clipboardData.getData("text/plain");
            e.preventDefault();
            colarNoFim(html ? lerHtml(html) : textoParaBlocos(plano));
          }}
        />
        <p id={`${id}-colar-dica`} className="text-13 text-slate-600">
          Títulos, listas, tabelas, negrito e links viram blocos no fim do texto.{" "}
          {semFoto ? "Fotos não entram neste texto." : "Fotos são enviadas uma a uma, pelo bloco Foto."}
        </p>
        {colado.trim() && (
          <button
            type="button"
            className={`${SECUNDARIO} justify-self-start`}
            onClick={() => {
              colarNoFim(textoParaBlocos(colado));
              setColado("");
            }}
          >
            Adicionar ao texto
          </button>
        )}
        {aviso?.onde === null && <p role="status" className="pn-aviso rounded-lg text-13">{aviso.texto}</p>}
      </div>
      <p className="text-13 text-slate-600">{`${valor.length} de ${campo.max} blocos`}</p>
      <ol className="grid gap-3">
        {valor.map((bloco, i) => (
          <BlocoDoTexto
            key={chaveDoBloco(bloco)}
            caminho={caminho}
            bloco={bloco}
            i={i}
            total={valor.length}
            cheio={cheio}
            erro={form.erros.get(`${caminho}.${i}`)}
            aviso={aviso?.onde === i ? aviso.texto : undefined}
            modeloId={form.modeloId}
            {...(bloco.tipo === "produto" ? { produtos: form.produtos, produtosFalharam: form.produtosFalharam } : {})}
            acoes={acoes}
            {...(tipos ? { tipos } : {})}
          />
        ))}
      </ol>
      <p className="text-13 font-semibold text-volt-950">Adicionar bloco no fim</p>
      <EscolhaDeTipo rotulo="Adicionar bloco no fim do texto" prefixo="Adicionar" desligada={cheio} aoEscolher={adicionar} tipos={tipos} />
      {campo.promessa && <p className="text-13 text-slate-600">Vai pedir sua confirmação ao publicar.</p>}
      {valor.length > 1 && (
        <button
          type="button"
          className="min-h-11 justify-self-start text-13 font-semibold text-volt-950 underline"
          onClick={() => {
            aplicar((c) => mudarCampo(c, caminho, []), null);
            setAviso({ onde: null, texto: "Os blocos foram apagados. Para trazer de volta, use Desfazer." });
          }}
        >
          Apagar todos os blocos
        </button>
      )}
    </Moldura>
  );
}
