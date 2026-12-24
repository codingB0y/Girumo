"use client";

import { useEffect } from "react";

import { semGv } from "@/lib/jornada/medidor/links";
import { ga4TagId } from "@/lib/tracking-ids";

/**
 * Tracking client-side da LP pública:
 * 1. Captura UTMs/fbclid/gclid/ttclid + referrer da URL → sessionStorage
 *    (o lead-form anexa isso no POST /api/p/lead).
 * 2. Beacon PageView pro nosso /api/p/track (fonte da verdade das métricas).
 * 3. Injeta Meta Pixel e GA4 SÓ se o lojista configurou os IDs.
 * Total ~1KB próprio; pixels são carregados async pelos vendors.
 */

export const LP_ATTRIB_KEY = "hf_lp_attrib";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

export function collectAttribution(): Record<string, string> {
  try {
    const stored = sessionStorage.getItem(LP_ATTRIB_KEY);
    if (stored) return JSON.parse(stored) as Record<string, string>;
  } catch {
    /* sessionStorage indisponível (modo privado antigo) — segue sem */
  }
  return {};
}

/**
 * Id da VISITA (não da pessoa): nasce a cada carregamento e morre com a aba.
 * É o que deixa o servidor dedupar o funil — o mesmo evento da mesma visita conta
 * uma vez, por mais que o efeito rode em dobro ou o beacon seja reenviado (§5).
 * Não identifica ninguém e não persiste entre visitas.
 */
let viewId: string | null = null;

function currentViewId(): string {
  if (!viewId) {
    viewId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return viewId;
}

/** Eventos do funil que o client pode emitir. `lead_created` é só do servidor. */
export type LpBeaconEvent = "page_view" | "form_start" | "lead_submit_attempt" | "group_click";

export function trackBeacon(
  slug: string,
  renderContext: string | undefined,
  event: LpBeaconEvent,
): void {
  if (!renderContext) return;
  const payload = JSON.stringify({
    slug,
    event,
    render_context: renderContext,
    view_id: currentViewId(),
    ...collectAttribution(),
  });
  try {
    if (!navigator.sendBeacon?.("/api/p/track", new Blob([payload], { type: "application/json" }))) {
      void fetch("/api/p/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      });
    }
  } catch {
    /* tracking nunca quebra a página */
  }
}

const ATTRIB_PARAMS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "fbclid", "gclid", "ttclid",
] as const;

/** A etiqueta da Jornada, só em loja ligada. Uma por página: o efeito pode rodar de novo na mesma página. */
export function porEtiqueta(doc: Document, chave: string | undefined, nonce: string | null): HTMLScriptElement | null {
  if (!chave) return null;
  const posta = doc.querySelector<HTMLScriptElement>("script[data-girumo]");
  if (posta) return posta;
  const script = doc.createElement("script");
  if (nonce) script.nonce = nonce;
  script.async = true;
  script.src = "/j/t.js";
  script.dataset.girumo = chave;
  doc.head.appendChild(script);
  return script;
}

/** Etiqueta que não chegou neste tempo: o Pixel não espera mais. */
const ESPERA_DA_ETIQUETA_MS = 1000;

/**
 * Tira o `?gv=` da Jornada do endereço e segue: o Pixel e o GA4 mandam a URL, e nele vai a chave do visitante. A etiqueta
 * o lê ao executar, então ele só sai depois disso. Sem `gv`, segue na hora.
 */
export function semGvNaUrl(w: Window, etiqueta: HTMLScriptElement | null, seguir: () => void): void {
  if (!semGv(w.location.href)) return seguir();
  let feito = false;
  const tirar = () => {
    if (feito) return;
    feito = true;
    try {
      const limpa = semGv(w.location.href);
      if (limpa) w.history.replaceState(w.history.state, "", limpa.href);
    } catch {
      /* tracking nunca quebra a página */
    }
    seguir();
  };
  if (!etiqueta) return tirar();
  etiqueta.addEventListener("load", tirar);
  etiqueta.addEventListener("error", tirar);
  w.setTimeout(tirar, ESPERA_DA_ETIQUETA_MS);
}

/**
 * Pixel e GA4, só com os IDs que o lojista configurou. `aviso` só existe com o aviso de cookies ligado: sem `pode`, os
 * dois nascem com a permissão negada, e a etiqueta a concede depois.
 */
export function porRastreadores(metaPixelId: string | null, ga4Id: string | null, nonce: string | null, aviso?: { pode: boolean }): void {
  const nega = !!aviso && !aviso.pode;
  // 3. Meta Pixel
  if (metaPixelId && !window.fbq) {
    const script = document.createElement("script");
    // Script criado por JS não herda nonce nenhum: precisa ser marcado ANTES
    // de entrar no documento, senão a CSP o bloqueia.
    if (nonce) script.nonce = nonce;
    script.textContent = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');${nega ? "fbq('consent','revoke');" : ""}fbq('init','${metaPixelId.replace(/[^0-9]/g, "")}');fbq('track','PageView');`;
    document.head.appendChild(script);
  }

  // 4. GA4
  const safeId = ga4TagId(ga4Id);
  if (safeId && !window.gtag) {
    const loader = document.createElement("script");
    if (nonce) loader.nonce = nonce;
    loader.async = true;
    loader.src = `https://www.googletagmanager.com/gtag/js?id=${safeId}`;
    document.head.appendChild(loader);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag(...args: unknown[]) {
      // O gtag.js só lê comando de permissão vindo como `arguments`; um array ele ignora.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(aviso ? arguments : args);
    };
    if (nega) {
      window.gtag("consent", "default", { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    }
    window.gtag("js", new Date());
    window.gtag("config", safeId);
  }
}

export function TrackingScripts({
  slug,
  renderContext,
  metaPixelId,
  ga4Id,
  nonce,
  etiqueta,
  aviso,
}: {
  slug: string;
  renderContext: string;
  metaPixelId: string | null;
  ga4Id: string | null;
  /** Nonce da CSP da request (vem do middleware via a page). */
  nonce: string | null;
  /** Chave `gs_…` da Jornada; ausente em loja desligada. */
  etiqueta?: string;
  /** Só com o aviso de cookies ligado. */
  aviso?: { pode: boolean };
}) {
  useEffect(() => {
    const daJornada = porEtiqueta(document, etiqueta, nonce);

    // 1. atribuição da visita (persistida pro form)
    const params = new URLSearchParams(window.location.search);
    const attrib: Record<string, string> = {};
    for (const key of ATTRIB_PARAMS) {
      const value = params.get(key);
      if (value) attrib[key] = value.slice(0, 300);
    }
    if (document.referrer) attrib.referrer = document.referrer.slice(0, 300);
    try {
      // não sobrescreve: a 1ª origem da sessão é a que vale
      if (!sessionStorage.getItem(LP_ATTRIB_KEY)) {
        sessionStorage.setItem(LP_ATTRIB_KEY, JSON.stringify(attrib));
      }
    } catch {
      /* segue sem persistir */
    }

    // 2. page_view server-side (nosso — fonte da verdade das métricas)
    trackBeacon(slug, renderContext, "page_view");

    // 3 e 4. Meta Pixel e GA4
    semGvNaUrl(window, daJornada, () => porRastreadores(metaPixelId, ga4Id, nonce, aviso));
    // roda 1x por montagem da LP — ids não mudam sem full reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
