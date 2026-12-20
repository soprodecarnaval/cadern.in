---
title: Reaproveitar arquivos iguais entre versões de partituras
status: open
type: feature
---

# 031 — Reaproveitar arquivos iguais entre versões de partituras

## Objetivo

Evitar cópias de arquivos que não mudam de uma versão de partitura para
a seguinte e liberar o espaço que as cópias já ocupam no Storage.

## Contexto

O registro de cada versão (`scores/{id}/scoreRevisions/{rev}`) guarda o
caminho e a URL de download de cada arquivo: páginas, MIDI e playback
das partes, MIDI da partitura e grade do arranjo. O leitor, o PDF, a
reprodução e `scripts/maintenance/verifyAssets.ts` leem esses caminhos.
Os nomes de arquivo do sidecar (`score.metajson`) só são lidos no envio
de uma pasta exportada do MuseScore; numa versão gravada, o sidecar dá
apenas a formatação e o nome e instrumento de cada parte.

Por isso uma versão pode apontar para arquivos de outra versão sem mudar
o formato salvo. O pirata antigo da [029](../029-position-fingerings/TASK.md)
já faz isso, e a conversão de caderninho passa a apontar para os
arquivos sem mudança da versão base em vez de copiá-los.

Hoje uma reformatação comum ou uma versão nova que só muda algumas
partes ainda baixa e envia de novo os arquivos iguais. O acervo já tem
muitas cópias idênticas.

## Escopo proposto

1. **Novas versões:** na reformatação e no envio pelo navegador, apontar
   para o arquivo da versão anterior quando o conteúdo for idêntico
   (comparar por hash do conteúdo), em vez de enviar outra cópia.
2. **Acervo:** um script de manutenção, com simulação por padrão, que
   encontra arquivos idênticos entre versões, faz as versões mais novas
   apontarem para a cópia mais antiga e apaga as cópias que ninguém mais
   referencia. Relatório de espaço liberado.
3. **Integridade:** `verifyAssets` confirma que todo caminho referenciado
   existe. Nenhuma limpeza apaga um arquivo ainda referenciado por algum
   registro, incluindo `legacyTrumpet`, capas de caderninho e cópias
   legadas em `revisions`.
4. **Limpeza recorrente:** depois do script inicial, uma limpeza
   periódica apaga arquivos que nenhum registro referencia, como os que
   sobram de envios que falharam antes de gravar a versão. Isso permite
   enviar os arquivos de uma conversão antes de gravar as versões (ver
   [029](../029-position-fingerings/TASK.md), "Desempenho da conversão").
   Só apaga arquivos mais antigos que um prazo, para não pegar um envio
   em andamento.

## Riscos a resolver no planejamento

- Apagar a pasta de uma versão ou de um projeto quebra quem aponta para
  ela. Hoje só scripts de manutenção apagam arquivos (por exemplo,
  `purgeNonCaderninData` apaga um projeto inteiro); eles precisam saber
  das referências entre projetos, porque uma cópia de partitura de outro
  projeto pode apontar para arquivos do projeto de origem.
- A pasta de uma versão deixa de conter todos os seus arquivos. Backups e
  o clone para staging copiam todos os objetos e mantêm os caminhos; uma
  cópia manual de uma só pasta não basta.
- A URL de download passa a ser compartilhada: revogar o token de um
  arquivo afeta todas as versões que o usam.
- As regras do Storage não mudam: nada é escrito na pasta de outra
  versão.

## Perguntas em aberto

- Comparar só arquivos com o mesmo papel (página, MIDI) ou qualquer
  arquivo com o mesmo hash?
- O script do acervo roda por projeto, por caderninho ou no bucket
  inteiro?
- Guardar o hash no registro da versão para evitar baixar os arquivos ao
  comparar?
- A limpeza recorrente roda como Cloud Function agendada ou como script
  manual? Qual prazo mínimo antes de apagar um arquivo sem registro?
- Arquivos de texto podem estar gravados com gzip (`Content-Encoding:
  gzip`; ver a [032](../032-compressed-score-uploads/TASK.md)). Comparar
  pelo hash do conteúdo descomprimido, para que a mesma página comprimida
  e sem compressão conte como igual.
