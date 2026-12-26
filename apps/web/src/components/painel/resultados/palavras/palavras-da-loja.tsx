"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";

import { MotivoDoModelo } from "@/components/painel/modelos/motivo-do-modelo";
import type { Prontas } from "@/components/painel/modelos/prontas";
import { usePaginasProntas } from "@/components/painel/modelos/use-paginas-prontas";
import { useRole } from "@/components/painel/role-provider";
import { consultaDasPalavras, ehRespostaDasPalavras, type FiltroDeTipo } from "@/lib/jornada/palavras";
import { enderecoDosFiltros, lerFiltros } from "@/lib/jornada/tela-funil";
import { hasPermission } from "@/lib/permissions";

import { BOTAO } from "../funil/alternar";
import { SemVisita } from "../funil/avisos";
import { useConsulta } from "../funil/funil-da-loja";
import { AbaPalavras } from "./aba";

/** Só monta quando há o que criar: `GET /api/site` responde 404 para quem não tem as páginas, e o botão não aparece. */
function BotaoDoBlog() {
  const prontas = usePaginasProntas();
  const { role } = useRole();
  return prontas?.tipo === "ok" ? <CriarComOBlog prontas={prontas} podePedir={role !== null && hasPermission(role, "billing:view")} /> : null;
}

/** Plano sem o modelo: diz em que tamanho vem, em vez de um botão que só falha. */
export function CriarComOBlog({ prontas, podePedir }: { prontas: Extract<Prontas, { tipo: "ok" }>; podePedir: boolean }) {
  const modelo = prontas.paginas.some((p) => p.modelo === "blog") ? "artigo" : "blog";
  if (prontas.modelos.some((m) => m.id === modelo && m.foraDoPlano)) return <MotivoDoModelo podePedir={podePedir} />;
  return (
    <>
      <button type="button" disabled={prontas.criando !== null} onClick={() => prontas.aoUsar(modelo)} className={BOTAO}>
        Criar com o modelo de blog
      </button>
      {prontas.erro && <p role="alert" className="mt-1 text-13 text-danger-700">{prontas.erro}</p>}
    </>
  );
}

/** Período e crédito moram na URL, como na aba Funil; o tipo de busca é só um filtro do que já chegou. */
export function PalavrasDaLoja({ temVisita }: { temVisita: boolean }) {
  const filtros = lerFiltros(useSearchParams());
  const [tipo, setTipo] = useState<FiltroDeTipo>("todas");
  const consulta = consultaDasPalavras(filtros.atalho, filtros.credito, new Date());
  const { dados, carga, erro, carregar } = useConsulta(`/api/jornada/palavras?${consulta}`, ehRespostaDasPalavras);

  return (
    <AbaPalavras
      atalho={filtros.atalho}
      credito={filtros.credito}
      tipo={tipo}
      aoFiltrar={setTipo}
      aoMudar={(muda) => {
        const endereco = enderecoDosFiltros({ ...lerFiltros(new URLSearchParams(window.location.search)), ...muda });
        window.history.pushState(null, "", endereco.replace("/painel/resultados", "/painel/resultados/palavras"));
      }}
      carga={carga}
      resposta={dados?.corpo ?? null}
      erro={erro}
      aoTentarDeNovo={carregar}
      planilha={`/api/jornada/palavras/planilha?${consulta}`}
      aviso={temVisita ? undefined : <SemVisita />}
      botaoDoBlog={<BotaoDoBlog />}
    />
  );
}
