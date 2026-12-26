import { test } from "node:test";
import assert from "node:assert/strict";

import {
  extractAcquisitionAttribution,
  isOutboundEvent,
  normalizeSourcePath,
  parseOutboundBeacon,
} from "./acquisition";

test("aceita o evento da allowlist e recusa qualquer outro nome", () => {
  const aceitos = [
    "page_view",
    "section_view",
    "whatsapp_click",
    "signup_click",
    "price_click",
    "ad_test_sent",
    "share_click",
    "faq_open",
  ];
  for (const evento of aceitos) assert.equal(isOutboundEvent(evento), true, evento);
  assert.equal(isOutboundEvent("whatsapp_rodape"), false);
  assert.equal(isOutboundEvent("signup"), false);
  assert.equal(isOutboundEvent(""), false);
  assert.equal(isOutboundEvent(null), false);
});

test("normaliza caminho interno e recusa destino externo disfarçado de caminho", () => {
  assert.equal(normalizeSourcePath("/"), "/");
  assert.equal(normalizeSourcePath("/precos"), "/precos");
  assert.equal(normalizeSourcePath("  /precos  "), "/precos");

  // `//evil.com` é lido pelo browser como host externo, não como caminho.
  assert.equal(normalizeSourcePath("//evil.com"), null);
  assert.equal(normalizeSourcePath("https://evil.com"), null);
  assert.equal(normalizeSourcePath("precos"), null);
  assert.equal(normalizeSourcePath(""), null);
  assert.equal(normalizeSourcePath(42), null);
});

test("trunca caminho absurdamente longo em vez de gravar cardinalidade infinita", () => {
  const longo = `/${"a".repeat(500)}`;
  assert.equal(normalizeSourcePath(longo), null);
});

test("extrai atribuição presente e devolve null para campo ausente ou vazio", () => {
  const attribution = extractAcquisitionAttribution({
    utm_source: "google",
    utm_medium: "  organic  ",
    utm_campaign: "",
    referrer: "https://www.google.com/",
    lixo: "ignorado",
  });

  assert.equal(attribution.utm_source, "google");
  assert.equal(attribution.utm_medium, "organic");
  assert.equal(attribution.utm_campaign, null);
  assert.equal(attribution.utm_term, null);
  assert.equal(attribution.referrer, "https://www.google.com/");
});

test("trunca campo de atribuição em 300 caracteres", () => {
  const attribution = extractAcquisitionAttribution({ referrer: "x".repeat(400) });
  assert.equal(attribution.referrer?.length, 300);
});

test("beacon válido devolve evento, caminho de origem e atribuição juntos", () => {
  const parsed = parseOutboundBeacon({
    event: "whatsapp_click",
    source_path: "/",
    utm_source: "google",
    referrer: "https://www.google.com/",
  });

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.event, "whatsapp_click");
  assert.equal(parsed.value.sourcePath, "/");
  assert.equal(parsed.value.attribution.utm_source, "google");
});

test("distingue o motivo da recusa para o erro poder ser logado", () => {
  const semEvento = parseOutboundBeacon({ source_path: "/" });
  assert.equal(semEvento.ok, false);
  if (!semEvento.ok) assert.equal(semEvento.reason, "bad_event");

  const semCaminho = parseOutboundBeacon({ event: "whatsapp_click", source_path: "evil" });
  assert.equal(semCaminho.ok, false);
  if (!semCaminho.ok) assert.equal(semCaminho.reason, "bad_path");
});

function parse(extra: Record<string, unknown>) {
  const parsed = parseOutboundBeacon({ event: "signup_click", source_path: "/", ...extra });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new Error("recusado");
  return parsed.value;
}

test("guarda placement, plano e visita válidos", () => {
  const value = parse({ placement: "planos-p", plan: "m", visit_id: "3f1c9a70-1111-4222-8333-944455556666" });
  assert.equal(value.placement, "planos-p");
  assert.equal(value.plan, "m");
  assert.equal(value.visitId, "3f1c9a70-1111-4222-8333-944455556666");
});

test("valor inválido não derruba o evento, só fica de fora", () => {
  for (const placement of ["Com Espaco", "a".repeat(41), "", "a_b", 7, undefined]) {
    assert.equal(parse({ placement }).placement, null, String(placement));
  }
  for (const plan of ["P", "x", "pm", "", 1]) assert.equal(parse({ plan }).plan, null, String(plan));
  for (const visit_id of ["curto", "a".repeat(65), "com espaco aqui", 12345678]) {
    assert.equal(parse({ visit_id }).visitId, null, String(visit_id));
  }
});

test("a query não vai para o caminho de origem, nem derruba um link de anúncio longo", () => {
  assert.equal(parse({ source_path: "/?email=alguem@exemplo.com.br" }).sourcePath, "/");
  assert.equal(parse({ source_path: `/precos?fbclid=${"x".repeat(400)}#topo` }).sourcePath, "/precos");
});
