import { createHash } from "node:crypto";

/**
 * Qual opção este navegador vê: 0 é a publicada. A mesma conta de `public.site_test_option`
 * (`infra/tests/jornada-teste-ab-check.sql` confere as duas com mil chaves): mudar uma é mudar a outra.
 */
export function opcaoDoSorteio(visitorKey: string, testId: string, n: number): number {
  return createHash("sha256").update(`${visitorKey}:${testId}`).digest()[0] % n;
}
