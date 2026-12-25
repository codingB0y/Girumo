# F4 — Atendimento: foto do topo atrás do texto

## Contrato
Campo novo e opcional no conteúdo do Atendimento (`site_pages.draft`), sem migração e sem mudar `versao`:

```json
{ "foto_capa_larga": { "midia": "Zm90by1leGVtcGxv", "alt": "Araras da loja", "foco": { "x": 0.5, "y": 0.3 } } }
```

- "Foto do topo no computador": 11:10, mínimo 1100×1000. `foco` é opcional (sem ele, 50% 30%).
- Preenchida, a foto cobre o topo nas duas telas: ela a partir de 900 px e `foto_capa` abaixo disso (uma só é baixada).
  Vazia, o topo sai como antes.
- A descrição lida pelo leitor de tela é a da `foto_capa`.

## Passagem
Foco que só vale no computador usa a classe `fl-<x>-<y>` (`regrasDoFoco`, `src/lib/modelos/contexto.ts`).
