"use client";

import { useEffect } from "react";

import type { OutboundEvent } from "@/lib/analytics/acquisition";
import { isSectionSeen, sendAcquisitionEvent } from "@/lib/analytics/send-event";

/**
 * Mede as páginas públicas a partir de atributos no HTML, sem tornar client os componentes
 * que desenham a página:
 *
 * - `data-outbound="<evento>"` (+ `data-onde`, `data-plano`) num link ou botão: o toque;
 * - `data-secao="<nome>"` numa seção: `section_view` quando ela fica 1 segundo à vista;
 * - `<details data-duvida="<nome>">`: `faq_open` na primeira vez que a pessoa abre;
 * - `page_view` uma vez por carregamento.
 *
 * As seções são lidas na montagem: precisam vir no HTML do servidor.
 */

const SEEN_KEY = "girumo.seen";
const SECTION_DELAY_MS = 1000;

/** O que já foi mandado neste carregamento; o do `sessionStorage` vale pela visita inteira. */
const sent = new Set<string>();

function once(key: string, send: () => void): void {
  if (sent.has(key)) return;
  sent.add(key);
  send();
}

function oncePerVisit(key: string, send: () => void): void {
  once(key, () => {
    try {
      const seen: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]");
      const list = Array.isArray(seen) ? seen : [];
      if (list.includes(key)) return;
      sessionStorage.setItem(SEEN_KEY, JSON.stringify([...list, key]));
    } catch {
      // Sem armazenamento, vale uma vez por carregamento.
    }
    send();
  });
}

function onClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const path = window.location.pathname;

  // Só quando a PESSOA abre: o `toggle` dispara sozinho no <details> que já nasce aberto.
  const question = event.target.closest("summary")?.parentElement;
  if (question instanceof HTMLDetailsElement && question.dataset.duvida && !question.open) {
    const placement = question.dataset.duvida;
    oncePerVisit(`faq:${path}:${placement}`, () => sendAcquisitionEvent("faq_open", { placement }));
  }

  const element = event.target.closest<HTMLElement>("[data-outbound]");
  if (!element?.dataset.outbound) return;
  // O servidor recusa nome de fora da lista.
  sendAcquisitionEvent(element.dataset.outbound as OutboundEvent, {
    placement: element.dataset.onde,
    plan: element.dataset.plano,
  });
}

/** `section_view` das seções marcadas. Devolve a limpeza. */
function watchSections(): () => void {
  const sections = document.querySelectorAll<HTMLElement>("[data-secao]");
  if (!sections.length || typeof IntersectionObserver !== "function") return () => {};

  const path = window.location.pathname;
  const timers = new Map<Element, number>();
  const stop = (element: Element) => {
    window.clearTimeout(timers.get(element));
    timers.delete(element);
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        const viewport = entry.rootBounds?.height ?? window.innerHeight;
        if (!isSectionSeen(entry.intersectionRect.height, entry.boundingClientRect.height, viewport)) {
          stop(element);
          continue;
        }
        if (timers.has(element)) continue;
        timers.set(
          element,
          window.setTimeout(() => {
            timers.delete(element);
            // Aba em segundo plano não é seção vista.
            if (document.visibilityState !== "visible") return;
            observer.unobserve(element);
            const placement = element.dataset.secao;
            oncePerVisit(`section:${path}:${placement}`, () => sendAcquisitionEvent("section_view", { placement }));
          }, SECTION_DELAY_MS),
        );
      }
    },
    // Passos finos: numa seção alta, meia tela é uma fração pequena dela.
    { threshold: Array.from({ length: 101 }, (_, i) => i / 100) },
  );
  const observe = () => sections.forEach((section) => observer.observe(section));
  observe();

  // Voltar para a aba não mexe na rolagem: observar de novo refaz a conta.
  const onVisibility = () => {
    if (document.visibilityState !== "visible") return;
    observer.disconnect();
    timers.forEach((_, element) => stop(element));
    observe();
  };
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    observer.disconnect();
    timers.forEach((_, element) => stop(element));
  };
}

export function OutboundTracker() {
  useEffect(() => {
    once(`page:${window.location.pathname}`, () => sendAcquisitionEvent("page_view"));

    // Fase de captura: um handler que chame stopPropagation em algum ancestral
    // (o magnético/GSAP da landing mexe nesses mesmos links) engoliria o evento
    // antes de ele chegar ao document na fase de bubbling. Sem preventDefault: o link
    // abre igual com ou sem a medição.
    document.addEventListener("click", onClick, { capture: true });
    const unwatch = watchSections();
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      unwatch();
    };
  }, []);

  return null;
}
