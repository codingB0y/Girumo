# F29: a imagem do link de cada produto e os dados da loja no Google

Sem migração, sem campo novo, e a `versao` dos modelos não muda.

## Contrato

- A imagem do link de uma página de produto é a foto que abre a página: a capa que a loja enviou para ele e, sem ela, a
  primeira foto do produto. Com várias variações, vale a capa da primeira que tem uma.
- Numa página de produto, lista em que cada item fala de um produto só (`papel: "dados"`) não empresta foto para a página. A
  capa de um produto nunca aparece no link de outro.
- Na página inicial, o dado estruturado da loja leva também a razão social, a descrição da página, o link do mapa e o endereço
  separado em rua, cidade, estado e CEP. Loja que diz "atacado" no nome ou na descrição sai como `WholesaleStore`.
- `dadosDaBusca(contexto, descricao)`: a descrição é a mesma do `<meta name="description">`.

## Passagem

- `enderecoPostal` só separa o endereço dos Dados da loja que termina em cidade e estado: "Cidade (UF)", "Cidade - UF",
  "Cidade/UF" ou "Cidade, UF". Qualquer outro vai inteiro na rua, como antes.
- O CEP pode estar no endereço ou no campo "Depois do bairro" da página inicial.
- `hasMap` é o mesmo link que a pessoa toca no mapa. Link para uma página da loja não vira mapa.
