/**
 * Nenhum teste de cobrança sai para a internet: na sessão da nuvem o proxy põe a chave de verdade em quem fala com o Stripe.
 * Só passa o que é desta máquina. Importar antes do módulo testado.
 */
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

export const tentativas: string[] = [];

https.request = ((...args: unknown[]) => {
  const alvo = args.find((a) => typeof a === "object" && a !== null && "host" in a) as { host?: string } | undefined;
  tentativas.push(String(alvo?.host ?? args[0]));
  throw new Error(`o teste tentou sair para a rede: ${tentativas.at(-1)}`);
}) as typeof https.request;
syncBuiltinESMExports();
