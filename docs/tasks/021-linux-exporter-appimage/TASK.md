---
title: Corrigir o AppImage do Exportador no Linux
status: open
type: bug
milestone: export-app
priority: P2
---

# 021 — Exportador AppImage no Linux

## Objetivo

Fazer o AppImage publicado funcionar no Linux para entrar com Google, abrir um
envio a partir do site e usar o MuseScore instalado para exportar uma partitura.

Marco: [Exportador desktop](../../milestones/export-app/PLAN.md).
Fora do escopo da [primeira implantação em produção (023)](../023-production-deployment-plan/TASK.md).

## Estado atual

- Sintomas relatados: o navegador do OAuth não abre e o link para o
  Exportador não é recebido. Há um terceiro relato sobre usar uma instância do
  MuseScore, mas a descrição ficou incompleta.
- `electron/main.ts` permite um popup para Google/Firebase, registra
  `cadernin-export://` e tenta ler a URL dos argumentos da primeira ou segunda
  instância. São caminhos diferentes: um resultado de OAuth não demonstra que
  o link de envio funciona.
- `electron/ipc.ts` valida e persiste o executável do MuseScore; o
  [plano de empacotamento](../../milestones/export-app/008-packaging.md)
  não o inclui no AppImage. O [fallback por colagem](../011-export-deep-link-fallback/TASK.md)
  já existe para o link de envio.

## Plano proposto

1. Reproduzir com o AppImage da release. Registrar versão, distribuição,
   ambiente gráfico, navegador padrão, forma de integração do AppImage e como
   o MuseScore foi instalado. Isolar os três sintomas antes de escolher uma
   correção ou mudar a forma de distribuição.
2. Verificar separadamente a abertura e conclusão do OAuth e a associação do
   protocolo de envio ao executável instalado. Se o popup não for suportado,
   definir um fluxo de login compatível com as políticas do provedor; não
   afrouxar a segurança do Electron nem a verificação de destino do envio.
3. Reproduzir e delimitar a falha do MuseScore antes de alterar a detecção ou
   o processo de exportação. Documentar as formas de instalação suportadas,
   como configurar o caminho e as mensagens quando não for possível exportar.

## Validação

- Em Linux com interface gráfica, usar o AppImage empacotado: iniciar e
  concluir login com Google, cancelar e tentar novamente, e confirmar que
  login por senha continua funcionando.
- Abrir pelo site com o app fechado e aberto; manter o contexto correto
  através do login, usar uma única janela e confirmar que colar o link ainda
  funciona. Fazer regressão dos fluxos correspondentes em macOS e Windows.
- Validar detecção ou escolha do MuseScore no cenário relatado, persistência
  após reiniciar, exportação real de um `.mscz` e envio para um projeto de
  teste. Documentar a matriz testada; build e testes de parser não substituem
  o teste do pacote.

## A confirmar

Completar o relato sobre o MuseScore: como foi instalado ou iniciado, qual
versão foi usada e o que acontece ao localizar ou exportar? Confirmar também
a distribuição e o ambiente gráfico em que o OAuth e o link falharam.
