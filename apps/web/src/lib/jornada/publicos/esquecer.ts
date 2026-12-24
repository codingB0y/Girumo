import "server-only";

import { contatoParaSair, sairComContato } from "@/lib/stores/jornada-publicos";

import { selarContato } from "./contato-selado";
import { FORMA, type Forma } from "./meta-forma";

export const DEPS = { contato: contatoParaSair, selar: selarContato, sair: sairComContato, forma: FORMA as Forma };

/**
 * Em `hash`, não faz nada: a fila de saídas já guarda o que a Meta precisa. Em `texto`, a saída precisa do telefone, e a pessoa
 * vai ser apagada: ele entra na fila selado, antes. Falhou aqui, nada foi apagado, e quem pediu tenta de novo.
 */
export async function tirarDaMetaComContato(tenantId: string, pessoaId: string, deps: typeof DEPS = DEPS): Promise<void> {
  if (deps.forma !== "texto") return;
  const telefones = await deps.contato(tenantId, pessoaId);
  if (telefones.length > 0) await deps.sair(tenantId, pessoaId, telefones, deps.selar(tenantId, telefones));
}
