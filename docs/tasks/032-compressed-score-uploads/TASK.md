---
title: Enviar partituras com arquivos de texto comprimidos
status: open
type: feature
---

# 032 — Enviar partituras com arquivos de texto comprimidos

## Objetivo

Comprimir com gzip os arquivos de texto de toda versão de partitura
enviada, como a conversão de caderninho da
[029](../029-position-fingerings/TASK.md) já faz: envios mais rápidos e
menos espaço no Storage.

## Contexto

A conversão de `carnaval-bh/2026` enviava 124 MB em 1506 arquivos. Quase
tudo era texto: 61 MB de páginas SVG (160 KB em média) e 51 MB de
MusicXML (428 KB em média). Numa amostra, o gzip reduziu as páginas 7
vezes, o MusicXML 25 vezes e os arquivos de tempo do playback 5,5 vezes:
o envio inteiro cairia para cerca de 19 MB.

O Storage guarda o arquivo comprimido com `Content-Encoding: gzip`.
Testado no staging e no emulador local:

- navegadores recebem o arquivo comprimido e o descomprimem sozinhos,
  então `fetch`, `<img>` e o botão de baixar o MusicXML continuam iguais;
- clientes que não aceitam gzip recebem o arquivo já descomprimido pelo
  servidor;
- `file.download()` do SDK de administração e o `fetch` do Node devolvem
  o arquivo descomprimido;
- pedidos de intervalo de bytes recebem o arquivo inteiro; nada no app
  usa esse tipo de pedido.

A conversão já usa `gzipText` (`src/lib/storageEncoding.ts`) pela opção
`compressText` de `uploadScore`: SVG, MusicXML e JSON são comprimidos
quando ficam menores; `.mscz` (já é zip) e MIDI vão como estão.

## Escopo proposto

1. Ligar `compressText` em todo envio de versão de partitura pelo
   navegador: envio novo, nova versão, cópia e reformatação.
2. Fazer o mesmo em `scripts/browserScore/rerender.ts`, com o `zlib` do
   Node.
3. Opcional: comprimir os arquivos já gravados, junto com o script do
   acervo da [031](../031-storage-file-reuse/TASK.md).

## Pontos a conferir

- Quem lê os arquivos: leitor, PDF, reprodução, app desktop, Cloud
  Functions e scripts de manutenção.
- `scripts/maintenance/cloneData.ts` já copia a codificação;
  `scripts/maintenance/backupStorage.ts` grava cópias descomprimidas, e a
  restauração funciona, só que sem compressão.
- Tamanho exibido em algum lugar a partir do Storage passa a ser o do
  arquivo comprimido.

## Perguntas em aberto

- Comprimir também o MIDI e o sidecar quando ficarem menores, ou só os
  tipos de texto grandes?
