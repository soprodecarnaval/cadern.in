# 016 — Proposta para a tela de curadoria

A partir da seção de caderninhos na página inicial, só a conta cadern.in
vê o link **Editar destaques**. Ele abre `/curadoria`, uma rota reservada
que não pertence a nenhum projeto. O acesso direto por outras contas
mostra a página de não encontrado.

```text
Caderninhos em destaque
Escolha quais caderninhos aparecem na página inicial e em que ordem.

Em destaque (2 de 12)
1. [Alça] Carnaval 2026 · Na Tora         [Lixeira]
2. [Alça] Festa Junina 2024 · Carnaval BH [Lixeira]

Adicionar caderninhos publicados
[Buscar por caderninho ou projeto               ]
Carnaval 2025 · Garota                                 [+]

[Voltar à página inicial]                    [Salvar destaques]
```

Em telas estreitas, as ações podem quebrar de linha sem reduzir a área
clicável. A alça permite arrastar com mouse ou toque. No teclado, Espaço
inicia e confirma, as setas movem o item e Escape cancela. A tela sinaliza
quando a lista mudou, quando está salvando e se salvou ou falhou.
Uma falha mantém o rascunho para nova tentativa. A lixeira remove um item
da seleção, não do catálogo; o ícone de mais adiciona. Ambos têm nomes
acessíveis. Um ID salvo que deixou de estar público aparece como item
indisponível e removível; o público não vê esse item.

## Proposta técnica

- Uma configuração com IDs ordenados, separada dos documentos de
  caderninho. Sem configuração, usar a seleção atual como ponto de partida;
  uma lista explicitamente vazia não ativa o fallback.
- Permitir leitura pública apenas dessa lista de IDs e negar escritas
  diretas. Usar uma função callable para validar a sessão (e-mail
  verificado e UID cadern.in configurado no servidor), o limite, a ausência
  de duplicatas e a publicação dos caderninhos antes de salvar.
  A leitura de `_meta/site.caderninUid` no site controla apenas a apresentação;
  a função consulta o documento independentemente, conforme a [024](../024-database-cadernin-uid/TASK.md).
- Na página inicial, carregar os IDs escolhidos pelas regras de leitura de
  caderninhos, omitir os que perderam publicação ou foram excluídos e
  restaurar a ordem persistida. Não depender da visibilidade adicional
  de quem está autenticado. `/biblioteca` continua sem filtro de curadoria.

## Decisões de implementação

O acesso é pelo link **Editar destaques**, com limite inicial de 12 e
uso do carrossel atual até a primeira gravação. Para a implantação
023, a seleção inicial será salva só depois de montar o catálogo publicado.
