import React from "react";
import Link from "next/link";

import { donoDoCampo, idDoCampo, mudarCampo } from "@/lib/modelos/editor";
import { apontarResposta, respostasAnteriores } from "@/lib/modelos/respostas";
import type { Campo, Conteudo, ItemDeLista, ValorDeCampo, ValorDeFoto, ValorDeLink, BlocoRico } from "@/lib/modelos/tipos";

import { AreaMarcada } from "./area-marcada";
import { CampoArtigo } from "./campo-artigo";
import { CampoFoto } from "./campo-foto";
import { CampoLink } from "./campo-link";
import { CampoLista } from "./campo-lista";
import { CampoProdutos } from "./campo-produtos";
import { CampoRico } from "./campo-rico";
import { CampoVideo } from "./campo-video";
import { ENTRADA, type Formulario } from "./formulario";
import { Erro, Moldura, Nome } from "./moldura-do-campo";

type CampoDe<T extends Campo["tipo"]> = Extract<Campo, { tipo: T }>;
type Props<T extends Campo["tipo"]> = { campo: CampoDe<T>; caminho: string; valor: ValorDeCampo | undefined; form: Formulario };

/** Acima disto o texto não cabe numa linha da coluna de campos. */
const LINHA_CURTA = 50;

const descrito = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

function CampoTexto({ campo, caminho, valor, form }: Props<"texto">) {
  const id = idDoCampo(caminho);
  const texto = typeof valor === "string" ? valor : "";
  const erro = form.erros.get(caminho);
  const controle = {
    id,
    value: texto,
    maxLength: campo.max,
    className: ENTRADA,
    "aria-invalid": erro ? true : undefined,
    "aria-describedby": descrito(`${id}-contador`, Boolean(erro) && `${id}-erro`),
    onChange: (e: { target: { value: string } }) => form.aplicar((c) => mudarCampo(c, caminho, e.target.value), caminho),
  };
  return (
    <Moldura
      campo={campo}
      caminho={caminho}
      erro={erro}
      direita={<span id={`${id}-contador`} className="flex-none text-13 text-slate-600">{`${texto.length} de ${campo.max}`}</span>}
    >
      {/* Texto longo de uma linha também usa caixa alta: num input ele some pela direita. A quebra vira espaço ao salvar. */}
      {campo.marcas ? (
        <AreaMarcada
          id={id}
          rotulo={campo.nome}
          semRotulo
          valor={texto}
          max={campo.max}
          linhas={campo.linhas}
          invalido={Boolean(erro)}
          descritoPor={controle["aria-describedby"]}
          aoMudar={(v, digitando) => form.aplicar((c) => mudarCampo(c, caminho, v), digitando ? caminho : null)}
        />
      ) : campo.linhas || campo.max > LINHA_CURTA ? <textarea rows={campo.linhas ?? 2} {...controle} /> : <input type="text" {...controle} />}
      {campo.promessa && <p className="text-13 text-slate-600">Vai pedir sua confirmação ao publicar.</p>}
    </Moldura>
  );
}

function CampoLiga({ campo, caminho, valor, form }: Props<"liga">) {
  const id = idDoCampo(caminho);
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-15 text-volt-950">
        <input
          id={id}
          type="checkbox"
          className="h-5 w-5 flex-none accent-volt-950"
          checked={valor === true}
          onChange={(e) => form.aplicar((c) => mudarCampo(c, caminho, e.target.checked), null)}
        />
        <span><Nome campo={campo} /></span>
      </label>
      {campo.ajuda && <p className="text-13 text-slate-600">{campo.ajuda}</p>}
      <Erro caminho={caminho} erro={form.erros.get(caminho)} />
    </div>
  );
}

/** O aviso do campo preenchido sem o par dele (`junto`): sozinho, não vale. */
function avisoDoPar(campo: Campo, caminho: string, valor: ValorDeCampo | undefined, form: Formulario): string | null {
  if (!campo.junto || !valor || donoDoCampo(form.conteudo, caminho)?.[campo.junto]) return null;
  return `Falta escolher ${campo.semPar}`;
}

/** A base de `escolha`, `campanha` e `chat`. `vazia` = o rótulo da opção sem valor; `null` = não oferecer. */
function Selecao({
  campo, caminho, valor, form, opcoes, vazia,
}: {
  campo: Campo;
  caminho: string;
  valor: ValorDeCampo | undefined;
  form: Formulario;
  opcoes: readonly { valor: string; nome: string }[];
  vazia: string | null;
}) {
  const id = idDoCampo(caminho);
  const atual = typeof valor === "string" ? valor : "";
  const erro = form.erros.get(caminho);
  return (
    <Moldura campo={campo} caminho={caminho} erro={erro} aviso={avisoDoPar(campo, caminho, valor, form)}>
      <select
        id={id}
        className={ENTRADA}
        value={atual}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descrito(Boolean(erro) && `${id}-erro`)}
        onChange={(e) => form.aplicar((c) => mudarCampo(c, caminho, e.target.value || null), null)}
      >
        {vazia !== null && <option value="">{vazia}</option>}
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>{o.nome}</option>
        ))}
        {atual && !opcoes.some((o) => o.valor === atual) && <option value={atual}>Não existe mais</option>}
      </select>
    </Moldura>
  );
}

function SemOpcoes({ campo, texto, href, link }: { campo: Campo; texto: string; href: string; link: string }) {
  return (
    <div className="grid gap-1">
      <span className="text-13 font-semibold text-volt-950"><Nome campo={campo} /></span>
      <p className="text-13 text-slate-600">
        {texto}{" "}
        <Link href={href} className="font-semibold text-volt-950 underline">{link}</Link>
      </p>
    </div>
  );
}

function CampoEscolha({ campo, ...resto }: Props<"escolha">) {
  return <Selecao campo={campo} {...resto} opcoes={campo.opcoes} vazia={!campo.padrao && (campo.opcional || !resto.valor) ? "Nenhuma" : null} />;
}

function CampoCampanha({ campo, ...resto }: Props<"campanha">) {
  const { campanhas } = resto.form;
  if (campanhas.length === 0 && !resto.valor) {
    return <SemOpcoes campo={campo} texto="A loja ainda não tem campanha." href="/painel/campanhas" link="Criar em Campanhas" />;
  }
  const opcoes = campanhas.map((c) => ({ valor: c.id, nome: c.nome }));
  return <Selecao campo={campo} {...resto} opcoes={opcoes} vazia={campo.opcional || !resto.valor ? "Nenhuma" : null} />;
}

function CampoChat({ campo, ...resto }: Props<"chat">) {
  const { chats } = resto.form;
  if (chats.length === 0 && !resto.valor) {
    return <SemOpcoes campo={campo} texto="A loja ainda não tem chat." href="/painel/chat-do-site" link="Criar em Chat do site" />;
  }
  const opcoes = chats.map((c) => ({ valor: c.id, nome: c.nome }));
  return <Selecao campo={campo} {...resto} opcoes={opcoes} vazia={campo.opcional || !resto.valor ? "Nenhum" : null} />;
}

/** Um componente por tipo de campo. O `switch` é exaustivo: tipo novo sem componente não compila. */
/** A escolha de uma resposta de um item anterior. Guarda o nome estável dela, criado aqui se ainda não houver. */
function CampoResposta({ campo, caminho, valor, form }: Props<"texto">) {
  const id = idDoCampo(caminho);
  const atual = typeof valor === "string" ? valor : "";
  const respostas = respostasAnteriores(form.conteudo, caminho);
  const escolhida = respostas.find((r) => r.chave && r.chave === atual);
  const perdida = Boolean(atual) && !escolhida;
  return (
    <Moldura campo={campo} caminho={caminho} erro={form.erros.get(caminho)} aviso={avisoDoPar(campo, caminho, valor, form)}>
      <select
        id={id}
        className={ENTRADA}
        value={atual && escolhida ? escolhida.caminho : atual}
        aria-describedby={perdida ? `${id}-perdida` : undefined}
        onChange={(e) => form.aplicar((c) => apontarResposta(c, caminho, e.target.value), null)}
      >
        <option value="">{campo.vazio ?? "Todo mundo"}</option>
        {respostas.map((r) => (
          <option key={r.caminho} value={r.caminho}>{r.nome}</option>
        ))}
        {perdida && <option value={atual}>Resposta que não vale mais</option>}
      </select>
      {perdida && (
        <p id={`${id}-perdida`} role="status" className="text-13 font-medium text-danger-700">
          {campo.perdida ?? "A resposta escolhida foi apagada ou agora vem depois desta. Por isso esta aparece para todos."}
        </p>
      )}
    </Moldura>
  );
}

export function CampoDoTipo({ campo, caminho, valor, form }: { campo: Campo; caminho: string; valor: ValorDeCampo | undefined; form: Formulario }): React.ReactElement {
  const comum = { caminho, form };
  if (campo.oculto) return <></>;
  switch (campo.tipo) {
    case "texto":
      return campo.resposta ? <CampoResposta campo={campo} valor={valor} {...comum} /> : <CampoTexto campo={campo} valor={valor} {...comum} />;
    case "liga":
      return <CampoLiga campo={campo} valor={valor} {...comum} />;
    case "escolha":
      return <CampoEscolha campo={campo} valor={valor} {...comum} />;
    case "campanha":
      return <CampoCampanha campo={campo} valor={valor} {...comum} />;
    case "chat":
      return <CampoChat campo={campo} valor={valor} {...comum} />;
    case "link":
      return campo.so === "artigo"
        ? <CampoArtigo campo={campo} valor={valor as ValorDeLink | null | undefined} {...comum} />
        : <CampoLink campo={campo} valor={valor as ValorDeLink | null | undefined} {...comum} />;
    case "foto":
      return <CampoFoto campo={campo} valor={valor as ValorDeFoto | null | undefined} {...comum} />;
    case "video":
      return <CampoVideo campo={campo} valor={typeof valor === "string" ? valor : ""} {...comum} />;
    case "produtos":
      return <CampoProdutos campo={campo} valor={Array.isArray(valor) ? (valor as string[]) : []} {...comum} />;
    case "rico":
      return <CampoRico campo={campo} valor={Array.isArray(valor) ? (valor as BlocoRico[]) : []} {...comum} />;
    case "lista":
      return <CampoLista campo={campo} valor={Array.isArray(valor) ? (valor as ItemDeLista[]) : []} Campo={CampoDoTipo} {...comum} />;
  }
}

/** O que `trocarLojaEMes` troca em todo texto. */
const MARCAS = [["{loja}", "o nome da loja"], ["{mes}", "o mês de hoje"]] as const;
const usa = (v: unknown, marca: string): boolean =>
  typeof v === "string" ? v.includes(marca) : typeof v === "object" && v !== null && Object.values(v).some((i) => usa(i, marca));

/** Os campos de uma parte, na ordem do modelo. A dica de cada marca aparece uma vez só, e não repete a do próprio campo. */
export function CamposDaParte({ campos, conteudo, form }: { campos: readonly Campo[]; conteudo: Conteudo; form: Formulario }) {
  const dicas = MARCAS.filter(([marca]) => campos.some((c) => !c.ajuda?.includes(marca) && usa(conteudo[c.id], marca)));
  return (
    <div className="grid gap-5">
      {campos.map((c) => (
        <CampoDoTipo key={c.id} campo={c} caminho={c.id} valor={conteudo[c.id]} form={form} />
      ))}
      {dicas.length > 0 && <p className="text-13 text-slate-600">{dicas.map(([marca, oque]) => `${marca} vira ${oque}.`).join(" ")}</p>}
    </div>
  );
}
