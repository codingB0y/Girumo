# Jornada C2b: os emissores de antes passam para a fila

Nenhuma loja trocada. Migrações `20261225160000_jornada_conversoes_troca.sql` e `20261225180000_jornada_conversoes_volume.sql` (vale o corpo
desta). Sem rota nova.

## Contrato

- **A chave é só `journey_sites.conversions`** (com a Jornada ligada). Vazia, tudo sai como antes. Lida sem cache a cada evento, por
  `caminhoDaLoja` (`lib/jornada/conversoes/troca.ts`); cada evento segue um caminho só.
- **`yampi_ja_avisa: { meta, google }`.** O booleano antigo ainda se lê, e vale para as duas. Grava-se só o novo.

| Emissor | Caminho antigo | Caminho novo | O que a fila pula |
|---|---|---|---|
| Lead do chat (Meta) | `chat/lead-meta.ts` | `contato`, chave = `event_id` da conversa, pixel da campanha do chat | sem permissão, descadastro, esquecida, código ou pixel que sumiu |
| Conversão do chat (Google) | `chat/lead-google.ts` | `contato`, a mesma chave, conta e ação do chat | o mesmo |
| Lead da página pronta | `mandarLead` em `modelos/cadastro.ts` | `contato`, chave = `event_id` do cadastro, pixel da campanha da página | o mesmo |
| InitiateCheckout do Bling | `bling/processar-meta.ts` | `pedido`, `bling-ic-<id>` | o mesmo, mais `velho`, `cancelada`, `ja_avisado_pela_yampi` |
| Purchase do Bling | `bling/processar-meta.ts` | `venda`, `bling-<id>` | o mesmo |
| Lead do link (`/r/`, `/c/`) | não passa pela fila | `conversoes/link.ts`, direto, em `after()` | não se aplica: pergunta a `podeSair` antes |

- **O aviso de cookies vale nos dois caminhos.** Loja com aviso ligado, mesmo sem `conversions`: `podeMandar` antes de cada envio. Loja sem
  aviso e sem `conversions`: só o descadastro e o esquecimento barram, e o "só medir" continua como era.
- **Trocar no meio do dia.** O evento que já é da fila nunca sai pelo caminho antigo (`eventosDoPedidoNaFila`), nem depois de desligar:
  a rodada termina o que ficou (`desligada`), com a última escolha da loja, que fica 7 dias em `journey_sources.state.ultima`. O que o emissor antigo mandou
  entra na fila como `enviado`, a cada rodada (`conversion_collect`).
- **O pedido do Bling entra na fila sem a venda**, e espera a Jornada gravá-la como paga (até a rodada seguinte): só com ela se sabe se é
  o mesmo pedido que já saiu pela Yampi. Se a Yampi já avisa a plataforma, espera também o número da loja, por até 6 h. Loja que desligou
  a fila há menos de 7 dias, e mandou compra só da Yampi, ainda põe nela a Purchase do Bling. Por isso a Purchase sai uns 5 a 10 min depois do que saía; a hora do evento é a da venda, como antes.
- **Purchase da Meta colhida pelo banco:** a venda da Yampi em loja sem Bling e, com Bling, a que tem par. Só da Yampi, em loja com Bling,
  espera o pedido chegar lá.
- **O link** confere o cookie de novo em `after()`, porque a rota tem 150 ms para saber do aviso. `?cid=` só diz quem clicou por 24 h.
- **Recusa que não chegou ao banco** (a identificação falhou): o Lead do chat e o da página não saem.
- **Banco fora na leitura do caminho:** três tentativas, e depois o último caminho que a instância leu da loja. Nunca lido: nada sai. No
  Bling, o pedido volta à fila dele.
- **`conversion_mirror`** escreve o resultado no pedido do Bling e na conversa do chat:

| Fila | Cartão do Bling |
|---|---|
| `enviado` | `enviado` |
| pendente | vazio ("Aguardando"); com erro, `erro` |
| `velho` | `fora_da_janela` |
| `sem_conta` | `sem_pixel` |
| `sem_dado`, `sem_permissao`, `descadastro` | `sem_dados` ("sem contato ou sem permissão") |
| `desligado`, `ja_avisado_pela_yampi`, `cancelada` | `desligado` |

## O que muda no corpo, pela fila

Os testes comparam campo a campo (`corpos-de-hoje.json`, `troca.integration.test.ts`). Diferença só esta:

- Lead da página: leva também o telefone em hash, para a nova tentativa, que já não tem o IP;
- numa nova tentativa, sem IP nem navegador; na página, o endereço é o do cadastro;
- pedido e venda do Bling: sem cadastro com `fbc`/`fbp`, valem os da última visita dela; contato com o telefone da própria loja não vai;
- venda de valor zero não sai: a Jornada não a grava;
- código de teste no Bling: vale o da campanha de `meta_campaign_id`.

## Passagem

- **Desligar a Jornada (`journey_enabled`) com algo na fila** para a rodada: desligue `conversions` antes e espere a fila esvaziar.
- **Aviso trocado de texto:** "pode" ao texto antigo não vale em nenhum emissor, nem no `podeIrAoMeta` das duas portas de cadastro.
- **Tirar o caminho antigo**, quando todas as lojas trocarem: os quatro primeiros da tabela, `eventosDoPedidoNaFila` e `eraDoEmissorAntigo`.
- **`conversion_collect` compara listas em memória e busca por subconsulta, e não por junção**, de propósito: com 4.000 pedidos e a
  fila sem estatística, a junção levava 15 s, e o PostgREST corta em 8. O bloco 8 de `jornada-conversoes-check.sql` mede.
- `decidir.test.ts` reprova arquivo novo que fale com a Meta ou o Google sem perguntar.
- **C5:** `sem_permissao` tem palavra própria só na fila; o cartão do Bling junta com `sem_dados`.

## Trocar uma loja (é do Igor)

1. **Perguntar à loja** se a Yampi dela já tem o pixel da Meta, e se já tem o Google configurado. É a resposta de cada lado de
   `yampi_ja_avisa`. Errar aqui conta a venda em dobro: com `meta: false`, a venda da Yampi que tem par no Bling sai para a Meta
   mesmo com o canal dela fora do envio no cartão do Bling.
2. **`meta_campaign_id`:** a mesma campanha escolhida no cartão do Bling. Outra muda o pixel das vendas.
3. Colar o código `TEST…` da Meta (Gerenciador de Eventos, "Eventos de teste") nessa campanha. Enquanto ele estiver lá, os eventos de
   verdade dela também vão para o teste: faça num horário calmo.
4. `PATCH /api/jornada/ajustes { conversoes: { yampi_ja_avisa: { meta, google }, meta_campaign_id, google: { account_id, contato_bom, venda } | null } }`.
5. Terminar o chat do site como cliente: o `Lead` aparece em "Eventos de teste" em segundos, **uma vez**, com navegador e servidor juntos.
   Marcar uma venda de teste como atendida no Bling: `InitiateCheckout` e `Purchase` em até 10 min, uma vez, com o valor certo.
6. No Google Ads, em Metas, Conversões, a ação escolhida: "Registrando conversões" em até 1 dia. 30 min depois do envio, `request_id` nulo e
   a linha ainda `enviado` quer dizer aceita.
7. Tirar o código de teste. No dia seguinte, comparar o total de Purchase da Meta com o do dia anterior.
8. **Voltar atrás:** `PATCH { conversoes: null }`. O que estava na fila termina por ela; o que vier depois sai como antes.
