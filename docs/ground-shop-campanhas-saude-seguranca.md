# Coleção Ground Shop: saúde e segurança

Conteúdo editorial em `src/content/ground-shop-health-safety.json`. Os oito PNGs
fornecidos pela loja foram preservados em `assets/commerce/ground-shop-health-safety`.
Eles não são incluídos no JavaScript da loja nem expostos em `public/`.

## Organização

| Categoria / subcategoria | Campanhas | Artes |
| --- | --- | --- |
| Conscientização / Saúde | Janeiro Branco; Saúde mental | Cuidar da mente; Janeiro Branco |
| Segurança do trabalho / CIPA e SIPAT | CIPA e SIPAT | CIPA Segurança |
| Segurança do trabalho / Brigadas e emergências | Brigadas, bombeiro civil e emergências | Bombeiro profissional civil; Brigada de emergência; Brigada de incêndio |
| Segurança do trabalho / Primeiros socorros | Primeiros socorros | Primeiros socorros, em rascunho para revisão do emblema |
| Segurança do trabalho / Treinamento de equipes | Em treinamento | Em treinamento |

Cada arte tem título descritivo, texto próprio e palavras-chave para a busca interna.
As campanhas possuem URLs legíveis e descrições para as páginas e metadados já
existentes da loja. Tags não são tratadas como promessa de posicionamento no Google.
As campanhas publicadas e com artes/produtos disponíveis entram no sitemap existente.

## Conferência local

```sh
NODE_OPTIONS=--max-old-space-size=192 node scripts/import-ground-shop-campaigns.mjs --check
```

Não consulta banco nem Storage. Valida e prepara as imagens em memória, uma por vez.
Os originais não são alterados. A normalização usa o mesmo serviço de upload da loja.

## Plano Sem Alterações

```sh
NODE_OPTIONS=--max-old-space-size=192 node --env-file=.env --env-file=.env.local scripts/import-ground-shop-campaigns.mjs
```

Consulta somente o tenant Ground Shop, exigindo o ID
`462734f0-548c-4ea4-bc57-03ccff0f936e`, lista novos registros e identifica artes
existentes por conteúdo ou nome de arquivo. Não imprime credenciais nem consulta clientes.

## Importação

Com `DATABASE_URL`, `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` configurados,
e somente após confirmar autorização de uso comercial:

```sh
NODE_OPTIONS=--max-old-space-size=192 node --env-file=.env --env-file=.env.local scripts/import-ground-shop-campaigns.mjs --apply --rights-confirmed
```

Por padrão, cria rascunhos. Para publicar as novas artes liberadas e suas novas campanhas,
acrescente `--publish`. A arte de primeiros socorros e sua campanha ficam em rascunho
independentemente dessa opção, pois apresentam cruz vermelha sobre fundo branco.
Consulte a [orientação do CICV sobre emblemas](https://www.icrc.org/pt/direito-e-politicas/uso-de-emblemas)
e confira a autorização de uso ou substitua a composição antes de publicar.

Não é necessária migration. Categorias e campanhas existentes não são reescritas,
inclusive descrições, programação, capas e estado de publicação. Categorias existentes
inativas ou com hierarquia divergente impedem a importação para conferência manual.
Artes existentes não são atualizadas nem republicadas. Confira o relatório ao repetir.

As artes são vinculadas somente aos modelos circulares personalizados conhecidos e
ativos da Ground Shop. O vínculo não aprova enquadramento: o cliente ainda precisa
conferir o produto e aprovar cada arte. Originais preparados e miniaturas ficam no
bucket privado `artwork-production`; capas reduzidas usam `commerce-media`.

A importação registra auditoria como operação administrativa local, sem atribuir a ação
a uma pessoa que não a executou. Nenhum pedido, preço, frete ou pagamento é alterado.
Se houver falha incerta ao confirmar a transação, os arquivos são preservados; execute
novamente o plano de leitura antes de repetir a importação.
