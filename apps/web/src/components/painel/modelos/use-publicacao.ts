"use client";

import { useState } from "react";

import type { useConfirmacao } from "@/components/painel/confirmacao";
import type { Aviso } from "@/lib/modelos/avisos";
import type {
  RespostaDaPublicacao, RespostaDasVersoes, RespostaDoEditor, RespostaDoEndereco,
} from "@/lib/modelos/painel-api";
import type { Falta } from "@/lib/modelos/publicar";
import { authenticatedFetch } from "@/lib/supabase/client";

import { focarDepois } from "./formulario";
import { assinaturaDaConfirmacao, buscaGravada, confirmacoesQueValem, type Mudancas } from "./publicacao-regras";
import type { EditorPagina, ResultadoDaAcao } from "./use-editor-pagina";

export const ID_PUBLICAR = "modelo-publicar";
export const ID_VOLTAR_AO_AR = "modelo-voltar-ao-ar";
export const ID_PERGUNTA_DA_VERSAO = "modelo-versao-pergunta";
export const ID_LISTA_DE_VERSOES = "modelo-versoes-lista";

export type Busca = { titulo: string; descricao: string; imagem: string | null; aparecer: boolean };
export type Retorno = { ok: boolean; mensagem: string; sugestao?: string | null };

export type FolhaDaPublicacao =
  | { tipo: "pendencias"; faltas: Falta[]; erro: string | null }
  | { tipo: "publicada"; url: string; aviso: string; avisos: readonly Aviso[] }
  | {
      tipo: "versoes";
      /** `null` enquanto carrega ou quando falhou. */
      dados: RespostaDasVersoes | null;
      escolhida: number | null;
      erro: string | null;
    };

/** A frase para o que não deu certo. `null` = o editor já mostra (conflito). */
export function mensagemDaFalha(r: ResultadoDaAcao, padrao: string): string | null {
  switch (r.tipo) {
    case "ok":
    case "conflito":
      return null;
    case "recusa":
      return r.corpo.error ?? padrao;
    case "ocupado":
      return "Espere terminar de salvar e tente de novo.";
    case "sem_resposta":
      if (r.conferido === "nada_mudou") return "Sem conexão. Nada mudou: o que estava no ar continua no ar. Tente de novo.";
      if (r.conferido === "mudou") return "A conexão falhou, mas a mudança foi feita. Confira a situação no alto da tela.";
      return "Sem conexão. Não deu para saber se deu certo. Confira a internet antes de tentar de novo.";
  }
}

/** Depois de publicar, o que está no ar é o rascunho que o servidor tinha no envio. */
export function depoisDePublicar(c: RespostaDaPublicacao, antes: RespostaDoEditor, confirmar: readonly string[]): Mudancas {
  const { rascunho, escondidas, versaoDoModelo, confirmadas } = antes.pagina;
  // Na primeira publicação a loja ganha o endereço dela, que só aparece na url.
  const loja = antes.endereco ?? (antes.dominio || antes.dominioDoSite ? null : (/\/s\/([^/]+)/.exec(c.url)?.[1] ?? null));
  return {
    pagina: {
      situacao: "no_ar", versao: c.versao, confirmadas: [...new Set([...confirmadas, ...confirmar])],
      ...(c.caminho ? { caminho: c.caminho } : {}),
    },
    publicada: { conteudo: rascunho, escondidas, versaoDoModelo },
    endereco: loja,
  };
}

const pendenciasDe = (r: ResultadoDaAcao): Falta[] | null =>
  r.tipo === "recusa" && r.corpo.motivo === "pendencias" ? (r.corpo.faltas ?? []) : null;

const folhaDaPublicada = (c: RespostaDaPublicacao): FolhaDaPublicacao => ({
  tipo: "publicada", url: c.url, aviso: "",
  // Na troca de versão do sistema, a resposta pode vir sem a lista.
  avisos: c.avisos ?? [],
});

const folhaDePendencias = (faltas: Falta[]): FolhaDaPublicacao => ({ tipo: "pendencias", faltas, erro: null });

/** Publicar, pausar, versões, endereço e busca de uma página: o que se pede ao servidor e o que a tela mostra. */
export function usePublicacao(
  editor: EditorPagina,
  pedirConfirmacao: ReturnType<typeof useConfirmacao>["pedirConfirmacao"],
  irParaOCampo: (parte: string, campo: string) => void,
) {
  const [folha, setFolha] = useState<FolhaDaPublicacao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [publicando, setPublicando] = useState(false);
  // Chave da confirmação → o que a pessoa leu. Vale enquanto o editor estiver aberto, com a folha fechada ou não.
  const [guardadas, setGuardadas] = useState<ReadonlyMap<string, string>>(new Map());
  const conteudo = editor.rascunho?.conteudo ?? {};
  const loja = editor.resposta?.marca ?? {};
  const marcadas = confirmacoesQueValem(guardadas, folha?.tipo === "pendencias" ? folha.faltas : [], conteudo, loja);

  const livre = editor.carga === "ok" && !editor.emAcao;
  const podeAgir = livre && (editor.situacao === "salvo" || editor.situacao === "pendente" || editor.situacao === "invalido");
  const podePublicar = livre && editor.situacao === "salvo";

  async function publicar(confirmar: string[] = []) {
    setAviso(null);
    setPublicando(true);
    const r = await editor.acao({
      rota: "/publicar",
      metodo: "POST",
      corpo: confirmar.length ? { confirmar } : {},
      aplicar: (c, antes) => depoisDePublicar(c as RespostaDaPublicacao, antes, confirmar),
    });
    setPublicando(false);
    if (r.tipo === "ok") return setFolha(folhaDaPublicada(r.corpo as RespostaDaPublicacao));
    const faltas = pendenciasDe(r);
    if (faltas) return setFolha(folhaDePendencias(faltas));
    const erro = mensagemDaFalha(r, "Não deu pra publicar a página.");
    // Com a lista do que falta aberta, a frase fica nela.
    if (erro && folha?.tipo === "pendencias") return setFolha({ ...folha, erro });
    setFolha(null);
    setAviso(erro);
  }

  async function mudarSituacao(situacao: "no_ar" | "pausada") {
    setAviso(null);
    const r = await editor.acao({ rota: "/situacao", metodo: "POST", corpo: { situacao }, aplicar: () => ({ pagina: { situacao } }) });
    if (r.tipo !== "ok") return setAviso(mensagemDaFalha(r, "Não deu pra mudar a situação da página."));
    setAviso(situacao === "pausada" ? "Página pausada." : "A página voltou ao ar.");
    if (situacao === "pausada") focarDepois(ID_VOLTAR_AO_AR);
  }

  async function pausar() {
    const ok = await pedirConfirmacao({
      titulo: "Pausar a página?",
      texto: "Quem abrir o link vai ver “Página não encontrada.” Você pode voltar ao ar quando quiser.",
      rotulo: "Pausar",
    });
    if (ok) await mudarSituacao("pausada");
  }

  async function abrirVersoes() {
    setAviso(null);
    setFolha({ tipo: "versoes", dados: null, escolhida: null, erro: null });
    let dados: RespostaDasVersoes | null = null;
    try {
      const r = await authenticatedFetch(`/api/site/paginas/${encodeURIComponent(editor.resposta?.pagina.id ?? "")}/versoes`, {
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      if (r.ok) dados = (await r.json()) as RespostaDasVersoes;
    } catch {
      // Cai na frase abaixo.
    }
    const erro = dados ? null : "Não deu para abrir as versões. Confira a internet.";
    // Fechada enquanto carregava: continua fechada.
    setFolha((f) => (f?.tipo === "versoes" ? { ...f, dados, erro } : f));
  }

  async function voltarVersao(versao: number) {
    const r = await editor.acao({ rota: `/versoes/${versao}`, metodo: "POST", corpo: {}, trocaRascunho: true });
    // Nada foi enviado: a confirmação fica aberta e diz por quê.
    if (r.tipo === "ocupado") {
      const erro = mensagemDaFalha(r, "");
      return setFolha((f) => (f?.tipo === "versoes" ? { ...f, erro } : f));
    }
    const faltas = pendenciasDe(r);
    // Com 422 o rascunho já é o daquela versão; sem resposta, pode ser. Nos dois, só relendo.
    if (r.tipo === "ok" || faltas || r.tipo === "sem_resposta") editor.carregar();
    if (r.tipo === "ok") return setFolha(folhaDaPublicada(r.corpo as RespostaDaPublicacao));
    if (faltas) {
      setAviso(`A versão ${versao} está no editor, mas ainda não foi para o ar.`);
      return setFolha(folhaDePendencias(faltas));
    }
    setFolha(null);
    setAviso(mensagemDaFalha(r, "Não deu pra voltar a essa versão."));
  }

  async function mudarEndereco(caminho: string): Promise<Retorno> {
    const r = await editor.acao({
      rota: "/endereco",
      metodo: "PUT",
      corpo: { caminho },
      aplicar: (c) => {
        const { caminho, dominioDoSite } = c as RespostaDoEndereco;
        return { pagina: { caminho }, dominioDoSite };
      },
    });
    if (r.tipo === "ok") {
      const { url } = r.corpo as RespostaDoEndereco;
      return { ok: true, mensagem: url ? `Endereço mudado: ${url}` : "Endereço mudado." };
    }
    return {
      ok: false,
      mensagem: mensagemDaFalha(r, "Não deu pra mudar o endereço.") ?? "",
      sugestao: r.tipo === "recusa" ? r.corpo.sugestao : null,
    };
  }

  async function salvarBusca(busca: Busca): Promise<Retorno> {
    const r = await editor.acao({
      rota: "/busca",
      metodo: "PUT",
      corpo: busca,
      aplicar: (_, antes) => ({ pagina: { busca: buscaGravada(antes.pagina.busca, busca) } }),
    });
    if (r.tipo === "ok") return { ok: true, mensagem: "Salvo." };
    return { ok: false, mensagem: mensagemDaFalha(r, "Não deu pra salvar.") ?? "" };
  }

  async function copiar(url: string) {
    let frase = "Endereço copiado";
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      frase = "Não deu para copiar. Selecione o endereço e copie.";
    }
    setFolha((f) => (f?.tipo === "publicada" ? { ...f, aviso: frase } : f));
  }

  return {
    folha,
    aviso,
    publicando,
    podeAgir,
    podePublicar,
    publicar,
    pausar,
    voltarAoAr: () => mudarSituacao("no_ar"),
    abrirVersoes,
    voltarVersao,
    mudarEndereco,
    salvarBusca,
    copiar,
    fechar: () => {
      const tipo = folha?.tipo;
      setFolha(null);
      // O botão que abriu pode ter ficado desabilitado no meio do caminho. Nas versões, a folha já devolve o foco.
      if (tipo === "pendencias" || tipo === "publicada") focarDepois(ID_PUBLICAR);
    },
    escolher: (versao: number | null) => {
      setFolha((f) => (f?.tipo === "versoes" ? { ...f, escolhida: versao, erro: null } : f));
      // O botão tocado sai da tela junto com o foco.
      focarDepois(versao === null ? ID_LISTA_DE_VERSOES : ID_PERGUNTA_DA_VERSAO);
    },
    marcadas,
    marcar: (chave: string, sim: boolean) => {
      const falta = folha?.tipo === "pendencias" ? folha.faltas.find((f) => f.confirmar === chave) : undefined;
      if (!falta) return;
      setGuardadas((g) => {
        const depois = new Map(g);
        if (sim) depois.set(chave, assinaturaDaConfirmacao(falta, conteudo, loja));
        else depois.delete(chave);
        return depois;
      });
    },
    irPara: ({ parte, campo }: Pick<Falta, "parte" | "campo">) => {
      setFolha(null);
      irParaOCampo(parte, campo);
    },
  };
}

export type Publicacao = ReturnType<typeof usePublicacao>;
