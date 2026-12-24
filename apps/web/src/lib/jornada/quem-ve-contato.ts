/**
 * Quem vê nome e telefone das pessoas da Jornada. A regra fica só aqui, e quem aplica é o servidor (lista e ficha):
 * hoje é a mesma da tela de Contatos (`GET /api/leads`). Dono, administração e operação veem; a vendedora, não.
 *
 * O nome que veio do Bling conta como os outros, então a operação também o vê. O dono ainda vai decidir isso. O banco
 * (`journey_person_contact`) manda o nome sem dizer de onde veio: para esconder só o do Bling, a origem precisa vir de
 * lá, e a escolha é feita nesta função.
 */
import { podeAcessar, type Acesso } from "@/lib/auth/modulos";

export const veContato = (acesso: Acesso): boolean => podeAcessar(acesso, "/api/leads", "GET");

type ComContato = { nome: string | null; telefone: string | null };

export const contatoPara = <T extends ComContato>(pessoa: T, ve: boolean): T =>
  ve ? pessoa : { ...pessoa, nome: null, telefone: null };
