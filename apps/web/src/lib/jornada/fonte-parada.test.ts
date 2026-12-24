import assert from "node:assert/strict";
import { test } from "node:test";

import { avisoDaFonte, avaliarBling, avaliarEtiqueta, avaliarYampi, HREF_DA_FONTE } from "./fonte-parada";

const H = 3_600_000;
const D = 24 * H;
const AGORA = new Date("2026-12-23T15:00:00Z"); // quarta, 12h em São Paulo
const ha = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();
const semana = [true, true, true, true, true, true, true];

test("etiqueta com visita nas últimas 24h: voltou", () => {
  assert.deepEqual(avaliarEtiqueta({ ultima: ha(23 * H), diasComVisita: semana, mesmoDia: true }, AGORA), { estado: "voltou" });
});

test("etiqueta muda há 30h numa loja com visita todo dia: parou, desde a última visita", () => {
  const desde = ha(30 * H);
  assert.deepEqual(avaliarEtiqueta({ ultima: desde, diasComVisita: semana, mesmoDia: true }, AGORA), { estado: "parou", desde });
});

test("loja que nunca teve visita não recebe aviso", () => {
  assert.deepEqual(avaliarEtiqueta({ ultima: null, diasComVisita: [], mesmoDia: false }, AGORA), { estado: "sem_alarme" });
});

test("loja nova (3 dias de visita) não recebe aviso", () => {
  const dias = [true, true, true, false, false, false, false];
  assert.deepEqual(avaliarEtiqueta({ ultima: ha(30 * H), diasComVisita: dias, mesmoDia: true }, AGORA), { estado: "sem_alarme" });
});

test("o mesmo dia da semana passada sem visita (domingo parado) não vira alarme", () => {
  const dias = [true, true, true, true, true, true, false];
  assert.deepEqual(avaliarEtiqueta({ ultima: ha(30 * H), diasComVisita: dias, mesmoDia: false }, AGORA), { estado: "sem_alarme" });
});

test("loja fechada no fim de semana, com visita nos 5 dias úteis, avisa quando o dia útil fica mudo", () => {
  const dias = [true, true, false, false, true, true, true];
  assert.equal(avaliarEtiqueta({ ultima: ha(30 * H), diasComVisita: dias, mesmoDia: true }, AGORA).estado, "parou");
});

test("Bling sem varredura há 24h com venda no período: parou", () => {
  const desde = ha(25 * H);
  assert.deepEqual(avaliarBling({ conexao: "ativa", lidoEm: desde, temVenda: true }, AGORA), { estado: "parou", desde });
  assert.equal(avaliarBling({ conexao: "reconectar", lidoEm: ha(2 * D), temVenda: true }, AGORA).estado, "parou");
});

test("Bling: varredura recente voltou; sem venda, nunca ligado ou nunca lido não avisa", () => {
  assert.deepEqual(avaliarBling({ conexao: "ativa", lidoEm: ha(5 * 60_000), temVenda: true }, AGORA), { estado: "voltou" });
  assert.equal(avaliarBling({ conexao: "ativa", lidoEm: ha(2 * D), temVenda: false }, AGORA).estado, "sem_alarme");
  assert.equal(avaliarBling({ conexao: null, lidoEm: null, temVenda: true }, AGORA).estado, "voltou");
  assert.equal(avaliarBling({ conexao: "ativa", lidoEm: null, temVenda: true }, AGORA).estado, "sem_alarme");
  assert.equal(avaliarBling({ conexao: "desconectada", lidoEm: ha(2 * D), temVenda: true }, AGORA).estado, "voltou");
});

const yampi = { conexao: "ativa", ultima: ha(30 * H), diasComAviso: semana, mesmoDia: true, temVenda: true };

test("Yampi ativa e muda há 24h numa loja com aviso todo dia e venda: parou", () => {
  assert.deepEqual(avaliarYampi(yampi, AGORA), { estado: "parou", desde: yampi.ultima });
});

test("Yampi de pouca venda ou domingo parado não vira alarme", () => {
  assert.equal(avaliarYampi({ ...yampi, mesmoDia: false }, AGORA).estado, "sem_alarme");
  assert.equal(avaliarYampi({ ...yampi, diasComAviso: [true, true, false, false, false, false, false] }, AGORA).estado, "sem_alarme");
  assert.equal(avaliarYampi({ ...yampi, temVenda: false }, AGORA).estado, "sem_alarme");
});

test("Yampi que desligou o aviso é queda, mesmo sem movimento de todo dia", () => {
  assert.equal(avaliarYampi({ ...yampi, conexao: "aviso_desativado", diasComAviso: [], mesmoDia: false }, AGORA).estado, "parou");
});

test("Yampi: aviso recente ou conexão desfeita voltou; credencial recusada já tem aviso próprio", () => {
  assert.equal(avaliarYampi({ ...yampi, ultima: ha(H) }, AGORA).estado, "voltou");
  assert.equal(avaliarYampi({ ...yampi, conexao: "desconectada" }, AGORA).estado, "voltou");
  assert.equal(avaliarYampi({ ...yampi, conexao: "credencial_invalida" }, AGORA).estado, "sem_alarme");
});

test("o texto diz o que parou e desde quando, no horário de São Paulo, e leva à linha da fonte", () => {
  const a = avisoDaFonte("bling", "2026-12-22T17:05:00Z");
  assert.equal(a.title, "O Bling parou de ser lido");
  assert.match(a.body, /desde 22\/12 às 14:05/);
  assert.equal(a.href, "/painel/resultados/rastreamento#fonte-bling");
  assert.equal(avisoDaFonte("site", "2026-12-22T17:05:00Z").href, HREF_DA_FONTE.site);
});
