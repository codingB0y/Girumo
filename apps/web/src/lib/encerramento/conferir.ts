import "server-only";
/**
 * Toda manhã, conta de novo o que há das lojas já apagadas. Um envio de arquivo (o endereço dele vale 2 h) ou uma sincronização
 * que já tinha começado pode gravar depois de a loja sair, e quatro tabelas não têm FK que recuse. Sobrou: a exclusão volta para
 * a lista das que estão por terminar. Não apaga: quem tira o resto é o botão de terminar ou, com a chave ligada, a rotina.
 */
import { exclusoesParadas, reabrirExclusao, ultimasExclusoes } from "@/lib/stores/encerramentos";
import { conteudoDasLojas } from "@/lib/stores/exclusao-de-loja";

import { oQueSobra } from "./apagar-loja";

export const DEPS = {
  terminadas: () => ultimasExclusoes(200),
  paradas: exclusoesParadas,
  conteudo: async (ids: string[]) => (await conteudoDasLojas(ids)).lojas,
  reabrir: reabrirExclusao,
};

export async function conferirExclusoes(deps: typeof DEPS = DEPS): Promise<void> {
  const paradas = new Set((await deps.paradas()).map((p) => p.loja));
  const terminadas = new Map((await deps.terminadas()).filter((e) => !paradas.has(e.loja)).map((e) => [e.loja, e.id]));
  if (!terminadas.size) return;
  for (const [loja, conteudo] of await deps.conteudo([...terminadas.keys()])) {
    // Com a linha da loja de volta, alguém a restaurou de propósito, e a exclusão aberta não a deixaria voltar a `active`.
    if (!conteudo.linhas.organizations && oQueSobra(conteudo).length) await deps.reabrir(terminadas.get(loja)!);
  }
}
