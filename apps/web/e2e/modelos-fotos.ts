/**
 * Fotos "da loja" para os e2e que publicam: publicar trava enquanto a foto é a de exemplo.
 *
 * Ids inventados e curtos, gravados direto no rascunho com a service role: publicar não confere se o arquivo existe
 * (só o id), e o id de um envio de verdade (~112 caracteres) ainda não passa pelo teto de 64 de `ID_DE_MIDIA_RE`
 * (`lib/modelos/campos.ts`). As duas fotos opcionais saem do rascunho.
 */
export function comFotosDaLoja(rascunho: Record<string, unknown>): Record<string, unknown> {
  const novo: Record<string, unknown> = { ...rascunho };
  for (const n of [1, 2, 3]) novo[`peca_${n}`] = { midia: `e2e-peca-${n}`, alt: `Peça de exemplo ${n}` };
  delete novo.foto_loja;
  delete novo.foto_fundo;
  return novo;
}
