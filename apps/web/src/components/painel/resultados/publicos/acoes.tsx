"use client";

import { useEffect, useState } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import type { PublicosDaLoja } from "@/lib/jornada/publicos/painel";
import { perguntaAoDesligar, type Plataforma, type PublicoDaTela } from "@/lib/jornada/publicos/tela";

import { gravar, type Recado } from "../rastreamento/comum";

/** A volta da conexão e o aviso do sino chegam com a âncora, e o bloco só existe depois da leitura: rola quando ele monta. */
export function useRolarAteAAncora() {
  useEffect(() => {
    const ancora = window.location.hash.slice(1);
    if (ancora === "publicos-meta" || ancora === "publicos-google") document.getElementById(ancora)?.scrollIntoView();
  }, []);
}

/** Desligar, parar e apagar uma lista: o mesmo na tela inteira e na travada pelo plano. */
export function useAcoesDasListas(dados: PublicosDaLoja, aoMudar: (dados: PublicosDaLoja) => void) {
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();
  const [recado, setRecado] = useState<Recado>(null);

  function feito(novos: PublicosDaLoja, texto: string) {
    aoMudar(novos);
    setRecado({ erro: false, texto });
  }
  async function mudar(url: string, corpo: unknown, metodo: "PATCH" | "DELETE", texto: string) {
    setRecado(null);
    const r = await gravar(url, corpo, metodo);
    if (r.ok) feito(r.corpo as PublicosDaLoja, texto);
    else setRecado({ erro: true, texto: r.erro });
    return r;
  }
  async function desligar(p: PublicoDaTela, plataforma: Plataforma) {
    setRecado(null);
    const ok = await pedirConfirmacao({
      titulo: "Desligar a lista",
      texto: perguntaAoDesligar(p, plataforma, dados.meta.conexao),
      rotulo: "Desligar",
    });
    if (ok) await mudar("/api/jornada/publicos", { id: p.id, plataforma, ligado: false }, "PATCH", "Lista desligada.");
  }
  async function parar(p: PublicoDaTela, ativa: boolean) {
    await mudar(`/api/jornada/publicos/${p.id}`, { ativa }, "PATCH", ativa ? "A lista voltou a atualizar." : "Lista parada: ninguém mais entra.");
  }
  async function apagar(p: PublicoDaTela) {
    if (!(await pedirConfirmacao({ titulo: "Apagar público", texto: `Apagar “${p.nome}”?`, rotulo: "Apagar", destrutivo: true }))) return;
    const r = await mudar(`/api/jornada/publicos/${p.id}`, undefined, "DELETE", "Público apagado.");
    // Lista ligada se desliga na chave; parar é para a que já foi mandada.
    if (r.ok || r.status !== 409 || !p.ativa || p.google?.ligado || p.meta?.ligado) return;
    if (await pedirConfirmacao({ titulo: "Parar a lista", texto: r.erro, rotulo: "Parar a lista" })) await parar(p, false);
  }

  return { recado, setRecado, feito, desligar, parar, apagar, folhaDeConfirmacao };
}
