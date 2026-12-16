import { randomBytes } from "node:crypto";

const ALFABETO = "abcdefghijklmnopqrstuvwxyz0123456789";
/** 252 = 7 × 36: byte de 252 a 255 é descartado, para as 36 letras saírem com a mesma chance. */
const TETO = 252;

/** `gw_` + 16 de `[a-z0-9]` (o CHECK de `chat_flows.public_id` e o `ID_PUBLICO_RE`). Só o servidor gera. */
export function gerarIdPublico(): string {
  let id = "";
  while (id.length < 16) {
    for (const b of randomBytes(24)) {
      if (b < TETO && id.length < 16) id += ALFABETO[b % 36];
    }
  }
  return `gw_${id}`;
}
