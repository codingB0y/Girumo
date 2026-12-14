import { test } from "node:test";
import assert from "node:assert/strict";

import { avisarContato, avisarLead, avisarParada, type JanelaDoPixel } from "./pixel";

const LEAD = { evento: "7f1c2d3e-0000-4000-8000-000000000001", etiqueta: "quente", codigo: "AT-Q", pixel: true };

function janela(extra: Partial<JanelaDoPixel> = {}): { w: JanelaDoPixel; eventos: unknown[] } {
  const eventos: unknown[] = [];
  const w: JanelaDoPixel = {
    CustomEvent,
    document: {
      dispatchEvent(e: unknown) {
        eventos.push(e);
        return true;
      },
    },
    ...extra,
  };
  return { w, eventos };
}

test("Lead com eventID quando pixel está ligado e o fbq existe", () => {
  const chamadas: unknown[][] = [];
  const { w, eventos } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a) });
  assert.equal(avisarLead(w, LEAD), true);
  assert.deepEqual(chamadas, [["track", "Lead", { content_name: "quente" }, { eventID: LEAD.evento }]]);
  assert.equal(eventos.length, 1);
  const e = eventos[0] as CustomEvent;
  assert.equal(e.type, "girumo:lead");
  assert.deepEqual(e.detail, { evento: LEAD.evento, etiqueta: "quente", codigo: "AT-Q" });
});

test("sem etiqueta, Lead vai sem content_name", () => {
  const chamadas: unknown[][] = [];
  const { w } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a) });
  avisarLead(w, { ...LEAD, etiqueta: null });
  assert.deepEqual(chamadas[0][2], {});
});

test("pixel desligado: nada de fbq, mas evento e dataLayer saem", () => {
  const chamadas: unknown[][] = [];
  const dataLayer: unknown[] = [];
  const { w, eventos } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a), dataLayer });
  assert.equal(avisarLead(w, { ...LEAD, pixel: false }), false);
  assert.equal(chamadas.length, 0);
  assert.equal(eventos.length, 1);
  assert.deepEqual(dataLayer, [
    { event: "girumo_lead", girumo_evento: LEAD.evento, girumo_etiqueta: "quente", girumo_codigo: "AT-Q" },
  ]);
});

test("fbq ausente, quebrado ou de outro tipo nunca lança", () => {
  assert.equal(avisarLead(janela().w, LEAD), false);
  assert.equal(avisarLead(janela({ fbq: { queue: [] } }).w, LEAD), false);
  const quebrado = janela({
    fbq: () => {
      throw new Error("bloqueado");
    },
    dataLayer: { push: () => { throw new Error("gtm"); } },
  });
  quebrado.w.document.dispatchEvent = () => {
    throw new Error("ouvinte");
  };
  assert.equal(avisarLead(quebrado.w, LEAD), false);
  assert.doesNotThrow(() => avisarContato(quebrado.w));
});

test("fbq em fila (snippet antes do fbevents.js) recebe a chamada", () => {
  const fila: unknown[][] = [];
  const fbq = Object.assign((...a: unknown[]) => void fila.push(a), { queue: fila });
  assert.equal(avisarLead(janela({ fbq }).w, LEAD), true);
  assert.equal(fila.length, 1);
});

test("Contact no WhatsApp", () => {
  const chamadas: unknown[][] = [];
  avisarContato(janela({ fbq: (...a: unknown[]) => void chamadas.push(a) }).w);
  assert.deepEqual(chamadas, [["track", "Contact"]]);
  assert.doesNotThrow(() => avisarContato(janela().w));
});

test("getter hostil em fbq, dataLayer ou CustomEvent não lança", () => {
  const { w } = janela();
  for (const k of ["fbq", "dataLayer", "CustomEvent"]) {
    Object.defineProperty(w, k, {
      get() {
        throw new Error("hostil");
      },
    });
  }
  assert.equal(avisarLead(w, LEAD), false);
  assert.doesNotThrow(() => avisarContato(w));
});

test("avisarParada: CustomEvent no document e dataLayer, só com o id do fim", () => {
  const dataLayer: unknown[] = [];
  const { w, eventos } = janela({ dataLayer });
  avisarParada(w, "fim_sem_perfil");
  assert.equal(eventos.length, 1);
  const e = eventos[0] as CustomEvent;
  assert.equal(e.type, "girumo:parou");
  assert.deepEqual(e.detail, { fim: "fim_sem_perfil" });
  assert.deepEqual(dataLayer, [{ event: "girumo_parou", girumo_fim: "fim_sem_perfil" }]);
});

test("avisarParada: nunca chama o fbq, e sem dataLayer ou CustomEvent não lança", () => {
  const chamadas: unknown[][] = [];
  const { w, eventos } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a) });
  avisarParada(w, "fim_sem_perfil");
  assert.equal(chamadas.length, 0);
  assert.equal(eventos.length, 1);
  assert.doesNotThrow(() => avisarParada(janela({ CustomEvent: undefined }).w, "fim_sem_perfil"));
  const hostil = janela().w;
  for (const k of ["fbq", "dataLayer", "CustomEvent"]) {
    Object.defineProperty(hostil, k, { get() { throw new Error("hostil"); } });
  }
  assert.doesNotThrow(() => avisarParada(hostil, "fim_sem_perfil"));
  const lanca = janela({ dataLayer: { push() { throw new Error("gtm"); } } });
  lanca.w.document.dispatchEvent = () => { throw new Error("ouvinte"); };
  assert.doesNotThrow(() => avisarParada(lanca.w, "fim_sem_perfil"));
});
