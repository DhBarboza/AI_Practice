---
applyTo: "web/**"
---

# Diretrizes de design da War Room

## Hierarquia visual

- Priorize a tarefa principal da tela: entender o estado, conversar com o OpsPilot e decidir ações pendentes.
- Use títulos descritivos, agrupamento consistente e ordem visual que corresponda à ordem de leitura.
- Destaque uma ação primária por contexto; mantenha ações secundárias e metadados visualmente subordinados.
- Use HTML semântico e hierarquia de títulos sem saltar níveis apenas para obter um tamanho visual.
- Reserve cor, peso e tamanho fortes para informação realmente prioritária; não dependa de decoração para explicar uma ação.

## Escala de espaçamento

- Use uma escala baseada em incrementos de 4 px: `4`, `8`, `12`, `16`, `24`, `32` e `48` px.
- Prefira tokens compartilhados de espaçamento em vez de valores arbitrários ou ajustes locais repetidos.
- Use espaçamento menor dentro de controles relacionados e maior entre grupos ou seções distintas.
- Mantenha alinhamento e espaçamento consistentes entre mensagens, cartões, formulários e painéis.

## Estados vazios, carregamento e erro

- Diferencie explicitamente estado vazio inicial, ausência de resultados e falha de carregamento.
- Em estados vazios, explique o que está ausente e ofereça uma próxima ação útil quando houver uma.
- Em carregamento, comunique que a ação está em andamento e impeça submissões duplicadas quando necessário.
- Em erros, use linguagem direta, preserve a entrada do usuário e ofereça tentar novamente apenas quando a operação puder ser repetida com segurança.
- Não apresente falhas como sucesso nem use um estado vazio para ocultar uma falha.
- Mostre identificadores de request ou incidente quando forem úteis para suporte; nunca exponha stack traces, segredos ou detalhes brutos do provedor.
- Distinga visual e textualmente respostas que exigem aprovação de respostas concluídas; aprovação e negação devem permanecer ações explícitas.

## Modo escuro e cores

- Defina cores por tokens semânticos para fundo, superfície, texto, borda, foco e estados; evite cores fixas espalhadas pelos componentes.
- Suporte tema claro e escuro com contraste legível e estados equivalentes. Respeite a preferência do sistema e, se existir uma escolha manual, mantenha-a entre visitas.
- Verifique contraste em ambos os temas, inclusive em texto secundário, controles desabilitados, foco e mensagens de estado.
- Não use cor como único meio para indicar sucesso, alerta, erro, seleção ou aprovação; combine cor com rótulo, ícone ou forma.
- Evite preto e branco absolutos para grandes superfícies quando reduzirem o conforto visual.

## Acessibilidade

- Use elementos nativos apropriados (`button`, `label`, `input`, `form`, `nav`, `main`) e associe rótulos programaticamente aos controles.
- Garanta operação completa por teclado, ordem de foco previsível e indicador de foco visível, sem removê-lo.
- Forneça nomes acessíveis e descritivos para ícones e controles; ícones decorativos devem ser ignorados por tecnologias assistivas.
- Mantenha contraste compatível com WCAG 2.2 AA e não comunique informação somente por cor, posição, som ou animação.
- Respeite `prefers-reduced-motion`; animações devem ser breves, não essenciais e não bloquear interação.
- Para diálogos e painéis modais, gerencie foco, ofereça um nome acessível e permita fechar e retornar ao elemento que os abriu.
- Mantenha alvos interativos confortáveis para toque; prefira pelo menos 44 × 44 CSS px quando o layout permitir.
- Verifique zoom e layout estreito sem perda de conteúdo ou rolagem horizontal desnecessária.
