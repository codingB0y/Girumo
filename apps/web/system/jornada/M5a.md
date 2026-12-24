# Jornada M5a: fotos, vídeo por link e dados da loja — 24/12/2026

## Contrato

Painel, com as mesmas portas do M4 (dono, admin e operador; vendedora 403; `site_enabled` desligado → 404; loja da
sessão; `no-store`).

- `GET /api/site/loja` → `200 RespostaDaLoja` `{ marca, rastreio, atualizadoEm, sugestoes }`. Não grava. `sugestoes` vem do
  link da bio e do nome da organização, só para campo vazio; o logo sugerido é conferido como mídia da loja.
- `PUT /api/site/loja` `{ atualizadoEm, form }` (estrito, `FormDaLoja`) → `200 { marca, rastreio, atualizadoEm, naoSalvos }`.
  Campo inválido fica como estava e sai em `naoSalvos`; o resto salva. `409 { motivo: "rev" }` se outra pessoa salvou antes
  (`atualizadoEm` é a trava); `400 { campo: "logo" }` para logo que não é da loja; `413` acima de 64 KB; `429` acima de
  30/min por loja. Loja sem linha em `site_settings` ganha o endereço (`garantirEnderecoDaLoja`) no primeiro salvar.
- `GET /api/site` passou a trazer `marca`.
- `PATCH /api/site/paginas/[id]`: foto que **entrou agora** no rascunho precisa ser mídia pública da loja, senão
  `400 { error, campo }`. A que já estava gravada não é conferida de novo (foto apagada não trava o resto).

Foto: mesma biblioteca e limites do link da bio (`lp-media`, `lp-logo`). Vídeo: só link (`lerVideo`).

## Passagem

- Tela `/painel/pages/site/dados` (`dados-da-loja.tsx`); regras puras em `lib/modelos/dados-da-loja.ts`. O editor aberto
  relê marca e endereço quando a tela salva (`BroadcastChannel`) ou a janela volta ao foco (`use-marca-ao-vivo.ts`).
- **Campo `foto`**: `proporcao` é o quadro do ajuste de foco (o arquivo não é cortado; a página usa `object-position`) e
  `minimo` avisa antes do envio, sem proibir. Print de conversa leva `semCorte: true` (altura livre, só a largura mínima
  vale); hoje, os três do quiz. Modelo novo com print marca o campo.
- O `foco` só aparece na página se o CSS do modelo usa `object-fit: cover` naquela foto.
- Foto trocada começa sem descrição; `pendencias` cobra (`sem_descricao`).
- **Id de mídia** tem ~111 caracteres (`ID_DE_MIDIA_RE` aceita 200). Teste com `encodeMediaId(buildMediaStoragePath(…))`.
- **Marca** (`lerMarca`): vale para todas as páginas. Quem grava chama `invalidarSiteDaLoja`. Cor vazia = a do modelo;
  o motor só ajusta a cor do texto (4,5:1), nunca o fundo.
- O `img-src` do painel ganhou `i.ytimg.com` (capa do vídeo do YouTube).
- M5b: publicar não reconfere o dono das fotos (o PATCH já barrou na entrada).
