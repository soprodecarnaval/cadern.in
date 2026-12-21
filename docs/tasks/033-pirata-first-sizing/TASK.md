---
title: Piratas maiores nas partes com dedilhado
status: in-progress
type: feature
---

# 033 — Piratas maiores nas partes com dedilhado

## Objetivo

No ajuste automático (smart formatting), dimensionar as partes com pirata
pelo maior tamanho dos números, e não pela maior pauta. Vem da
[029](../029-position-fingerings/TASK.md): com os piratas por posição, cada
número tem um só caractere e pode crescer.

## Contexto

Até aqui a busca de tamanhos escolhia a maior pauta que cabe em uma página
e, nessa pauta, a maior escala do pirata entre 1,00 e 1,05. A troca de pauta
por pirata maior estava desligada.

Numa amostra de 10 partituras de `carnaval-bh/2026` (34 partes com pirata,
`scripts/smartFormatting/profileConversion.ts`), 27 partes paravam no teto
de 1,05: era o limite da busca, não o da página. Os números tinham de 2,2 a
3,65 mm de altura (mediana de cerca de 2,9 mm).

## Decisões

- Vale para toda parte com dedilhado, no envio e na conversão de caderninho.
- Escala do pirata até 1,5 (números com cerca de 2,2 espaços de pauta de
  altura). O renderizador aceita até 2.
- A pauta pode diminuir até 1,5 mm de espaço, o menor tamanho que a busca
  já escolhia na amostra.
- Ganhar menos de 0,05 mm de número é empate: fica a pauta maior.
- Pauta reduzida deixa de ser motivo para revisar a parte na tela de envio.
- Versão do ajuste: 5.

## Busca

```text
A  maior pauta que cabe com a menor escala          (como antes)
B  nessa pauta, a maior escala até 1,5
C  uma pauta menor por vez, até 1,5 mm: testar a menor escala que supera
   o maior número até aqui; se couber, subir a escala de um em um passo
```

A maior escala que cabe cresce aos saltos quando a pauta diminui (um sistema
a menos libera espaço de uma vez). Por isso um passo que não cabe não encerra
a busca; ela termina quando nem a escala máxima superaria o maior número.

## Resultados (amostra de 10 partituras)

| | antes | depois |
|---|---|---|
| altura dos números | 2,2–3,65 mm (mediana ~2,9) | 3,3–5,2 mm (mediana ~4,2) |
| colisões não resolvidas | 10 de 34 partes | 21 de 34 partes |
| tempo, 2 motores | 15,8 s | 20,1 s |

Problemas vistos nas páginas:

- Em passagens de semicolcheias, os números maiores encostam uns nos
  outros (Palco, trompete). O encaixe na página não olha a distância entre
  os números.
- Mais números batem em marcações, como o número da casa de repetição
  (Descobridos dos Sete Mares, tuba).

## Avaliação das colisões

Com as colisões marcadas na página 1 das 18 partes com colisão não resolvida
(dígitos primeiro), ficou combinado:

| parte | avaliação |
|---|---|
| Haja Amor, pete | colisão aceitável; a casa de repetição poderia subir |
| Andança, pete pirata | ficaria bem melhor com 4 linhas em vez de 3; subir as casas de repetição |
| Andança, tuba | colisão aceitável; 4 linhas ficaria melhor |
| Descobridos dos Sete Mares, pete pirata | números encostados aceitáveis; subir o «C»; talvez 4 linhas |
| Descobridos dos Sete Mares, tuba | números sobre acentos aceitáveis; subir a casa de repetição |
| Maria Maria, trompete | subir a casa de repetição |

Uma tentativa intermediária (espaço mínimo entre números e escalada só da
escala até 1,05) resolvia as colisões diminuindo os números e as pautas, e
foi descartada.

## Regras combinadas

- **Colisões aceitas.** Número sobre acento, acidente ou outro número não
  conta como colisão não resolvida: não gera aviso nem diminui o tamanho.
  A métrica de colisões do corpus continua contando.
- **Marcações sobem.** Casas de repetição, letras de ensaio, segno e coda
  podem subir até 6 espaços de pauta (as outras marcações, 3), passando do
  meio entre os sistemas, até um espaço abaixo da pauta do sistema de cima.
  Os números nunca se movem.
- **Uma linha a mais quando cabe.** Escolhidos os tamanhos, a parte é medida
  com um sistema a mais (compassos distribuídos por igual). Fica com ele se
  ainda couber em uma página, sem cortes, **nos mesmos tamanhos**; uma linha
  a mais nunca custa pauta nem número. A busca de tamanhos mede com o número
  de sistemas que o espaçamento dá, e o ajuste grava `systemsPerPage` na parte
  quando acrescenta a linha (ou quando a parte já tinha um número fixo).
- A escalada (números menores, depois pauta menor) só roda para colisões que
  restam com marcações, pela regra de antes (no máximo 2 tentativas).

## Resultados com as regras (mesma amostra, mesma sessão)

| | dígitos primeiro | com as regras |
|---|---|---|
| altura dos números (mediana) | 4,13 mm | 4,22 mm |
| partes com colisão não resolvida | 18 de 34 | 0 de 34 |
| partes com uma linha a mais | — | 1 (Andança, pete pirata: 3 → 4) |
| tempo, 2 motores | 43,0 s | 41,4 s |

Os tempos desta sessão são mais altos que os da tabela anterior para o mesmo
código (máquina mais carregada); só valem comparados entre si.

Andança (tuba) e Descobridos dos Sete Mares (pete pirata) continuam com 3
linhas: a quarta só caberia com pauta menor.

## Pendente: notas apertadas

Avaliação das páginas com as regras: Descobridos dos Sete Mares e Andança
ficariam melhores com 4 linhas em vez de 3. Na tuba de Descobridos dos Sete
Mares, a segunda linha tem 9 compassos muito apertados e a última só 3.

Por que ficou assim (leitura do código, ainda sem medição):

- A busca escolhe pauta e escala pelo maior número que cabe em uma página.
  O número de linhas é consequência da pauta: nada mede o quanto as notas
  ficam apertadas. Uma linha a mais exige pauta menor, e a regra da linha a
  mais não aceita custo de tamanho.
- O renderizador distribui os compassos por igual entre as linhas
  (`balancedStarts`, pelas larguras estimadas). Quando a versão distribuída
  não cabe em uma página, ele volta às quebras automáticas do Verovio, que
  enchem as primeiras linhas e deixam a última curta: é o caso provável da
  tuba de Descobridos dos Sete Mares.

Próximo passo: combinar uma métrica que privilegie notas menos apertadas
(densidade por linha) e como ela pesa contra o tamanho dos números e da
pauta, antes de mexer na busca.

## Validação

- `VITE_USE_EMULATORS=true npx vitest --run src/lib/smartFormatting`.
- Antes e depois com
  `npx tsx scripts/smartFormatting/profileConversion.ts --songbook carnaval-bh~2026 --out <dir> --pages`.
- Gerar localmente (conversão ou «ajuste automático») e conferir os PDFs.
