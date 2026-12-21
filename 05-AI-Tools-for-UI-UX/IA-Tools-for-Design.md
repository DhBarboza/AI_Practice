# Ferramentas de IA para Design (UI/UX)

## 🎯 Objetivos de Engenharia

- **Rubber Ducking Estruturado:** Utilizar o Google AI Studio para "estressar" requisitos, identificando falhas na lógica de negócio e _edge cases_ (casos de borda) esquecidos.
- **Diagramação Automatizada:** Converter especificações funcionais em fluxos lógicos visuais utilizando **Mermaid.js**.
- **Data Discovery:** Criar **Structured Prompts (JSON)** para sanitizar e analisar grandes volumes de feedback de utilizadores.
- **Engenharia de Prompt:** Dominar o controlo de _Temperature_ e _Safety Settings_ para garantir saídas determinísticas.

---

## 🛠️ Stack Tecnológica

- **Engine:** Google Gemini (1.5 Pro / Flash) via [Google AI Studio](https://aistudio.google.com/)
- **Notação:** [Mermaid.js](https://mermaid.js.org/) para diagramas de fluxo.
- **Padrão de Prompt:** JSON Prompts (Foco em _System Instructions_ e _Few-Shot_).

---

# Projeto - 1

[Pasta do Projeto-1](/05-AI-Tools-for-UI-UX/01-Projeto)

## REFINAMENTO DE REQUISITOS E EDGE CASES

Primeiro passo e desenhar o passo a passo da jornada do usuário.
Aqui, a IA atua como uma camada de **Refinamento Técnico** e **Redução de Variabilidade** antes de qualquer implementação de código.

### 1º Step:

Configurar o System Instructions

[System Instructions](/05-AI-Tools-for-UI-UX/01-Projeto/system-instructions.md)

### 2º Step:

Executar o prompt [briefing](/05-AI-Tools-for-UI-UX/01-Projeto/Briefing.md) no /chat

### 3º Step:

`Output` Salvo em [Refinamento](/05-AI-Tools-for-UI-UX/01-Projeto/Refinamento.md)

## DESIGN DE FLUXOS LÓGICOS E DIAGRAMAÇÃO

Ferramenta: Mermaid é uma ferramenta que permite criar diagramas e fluxogramas utilizando código de texto, sem precisar desenhar manualmente. Com uma sintaxe simples, é possível representar processos, arquiteturas de software, integrações entre sistemas, fluxos de dados, bancos de dados e cronogramas. É muito utilizada na documentação técnica e pode ser integrada ao GitHub, Azure DevOps, VS Code, Notion e arquivos Markdown, facilitando a criação, manutenção e versionamento de diagramas junto ao código dos projetos.

[Mermaid](https://mermaid.js.org/)

### Step:

Executar o prompt estuturado
[Diagram Generator](/05-AI-Tools-for-UI-UX/01-Projeto/Prompts/2-Diagram-Generator.md)

Resultado em `05-AI-Tools-for-UI-UX/01-Projeto/Prompts/2-Diagram/output.md`

O diagrama é focado na jornada do usuário

## REFINAMENTO DE UX WRITING E COMUNICAÇÃO TÉCNICA

### Perfil:

Alterar o System instructions para em perfil de [UX Writer](/01-Projeto/System-Instructions/2-UX-Writer.md)

### Prompt

#### Input

Executar o prompt [UX Writer](/01-Projeto/Prompts/3-UX/Ux-Writer.md)

#### Output

Analisar o retorno em `.json` das messagens de trataivas de acordo com o fluxograma

## PREPARAÇÃO E SANITIZAÇÃO DE DATASETS

[Dataset](/dataset-feedbacks.json)

### Perfil:

[Sanitizador de Dados](/01-Projeto/System-Instructions/3-Sanitizador-de-Dados.md)

### Prompt:

#### Input:

[Dataset](/01-Projeto/Prompts/4-Data-Sanitizer/dataset-feedbacks.json)

#### Output:

[Sanitized-Dataset](/01-Projeto/Prompts/4-Data-Sanitizer/sanitized-feedback.json)

## LABORATÓRIO: STRUCTURED PROMPTS NO AI STUDIO

Utilizar os dados limpos da etapa anterior para transforma-los em tickets ou stories (requisitos)

### Configurar Perfil

Adicionar o system instructions [Product Management](/01-Projeto/System-Instructions/4-Product-Management.md)

### Prompt

- Input: [Prompt](/01-Projeto/Prompts/5-Product-Management/Input.md)
- Output: [backlogs](/01-Projeto/Prompts/5-Product-Management/backlogs.json)

## PROMPT AS CODE & INTEGRAÇÃO

Adicionar tratativas de prompts como código, salvar os prompts e documenta-los para ser utilizado nos projetos, e tudo que é gerado deve ser guardado como código

Armazene todos os prompts utilizados em um repositório [System instructions](/01-Projeto/System-Instructions/)

### Prompt

- Input: [Prompt](/01-Projeto/Prompts/6-Generate-Documentation/generate-readme.md)
- Output: [Readme](/01-Projeto/README.md)

# Projeto - 2

Desenvolvimento AI First (Frontend)

## SETUP ANGULAR E MCP

- Executar no terminal:

```bash
npx @angular/cli new my-app --style css --routing true
```

### Prompt:

Criar um layout base em Angular 21 com menu lateral e a rota `/pix`, contendo o componente standalone `PixTransferComponent` com um formulário de transferência (Chave Pix, Valor, Data de Agendamento e botão Confirmar) gerenciado por Signals, usando apenas HTML puro, sem classes CSS ou estilos inline: [Prompt](/02-Projeto/prompt/1-angular21-layout-pix-form.md)

## CRIAÇÃO DE TOKENS, ESTILIZAÇÃO

### **Design System e Design Tokens**

O desenvolvimento de uma interface consistente começa pela definição de um padrão visual, conhecido como **Design System**.

O Design System é um conjunto de diretrizes que estabelece a identidade visual e os padrões de experiência do usuário (UX) de um produto. Ele pode contemplar desde componentes completos, como formulários, botões e menus, até definições mais básicas, como cores, tipografia, espaçamentos e estilos.

Dentro desse contexto, temos os **Design Tokens**, que representam as menores unidades do sistema de design. Eles permitem centralizar e padronizar propriedades visuais, como:

- **Cores:** primária, secundária, destaque, textos e estados de erro.
- **Tipografia:** famílias de fontes, tamanhos e pesos.
- **Espaçamentos:** margens, preenchimentos e distâncias entre elementos.
- **Elementos visuais:** bordas, sombras, raios e outros atributos.

> **Atenção:** não confunda Design Tokens com tokens utilizados em LLMs (Large Language Models). Apesar de compartilharem o mesmo termo, são conceitos diferentes. Neste contexto, Design Tokens estão relacionados à padronização visual e à experiência do usuário.

### **Definição do briefing**

Para iniciar a construção do nosso Design System, vamos simular o recebimento de um briefing elaborado pelo Product Owner (PO), stakeholders ou demais responsáveis pelo produto.

Esse briefing servirá como referência para identificar os requisitos visuais e transformá-los em definições concretas de design.

[Briefing](/02-Projeto/briefing/branding-briefing.txt)

### **Implementação com auxílio de agentes de IA**

Com o briefing definido, utilizaremos agentes de IA para auxiliar na interpretação dos requisitos e na construção do Design System.

A proposta é utilizar essas definições como base para estruturar os tokens de design em CSS, centralizando as propriedades visuais e facilitando sua reutilização e manutenção ao longo do desenvolvimento.

Dessa forma, o CSS será utilizado para estabelecer uma identidade visual consistente, contemplando os modos claro e escuro e os padrões de cores e tipografia definidos no briefing.

### Prompt

#### 1

##### Input:

```md
Atuando com base no arquivo @prompt/2-Design-token-generator.md , leia o conteúdo do @briefing/branding-briefing.txt e escreva o código gerado diretamente dentro do seletor :root no arquivo @src/style.css.
```

##### Output:

```md
- 02-Projeto/src/styles.css
```

#### 2

##### Input:

```md
(Use o MCP angular-cli)

Estilize a nossa estrutura de navegação no @app.html e o nosso formulário no @pix-transfer.html. IMPORTANTE: você está PROIBIDO de usar cores hexadecimais absolutas. Você deve OBRIGATORIAMENTE consumir as variáveis que criou no @src/styles.css usando a função var(). Além disso, separe o template do componente pix transfer em seu próprio html e a rota base da aplicação deve ser esse.
```

##### Output:

```md
- 02-Projeto/src/app/app.css
- 02-Projeto/src/app/app.html
- 02-Projeto/src/app/app.routes.ts
- 02-Projeto/src/app/app.spec.ts
- 02-Projeto/src/app/app.ts
- 02-Projeto/src/app/pix-transfer/pix-transfer.html
- 02-Projeto/src/app/pix-transfer/pix-transfer.ts
- 02-Projeto/src/styles.css
- 02-Projeto/briefing/branding-briefing.txt
- 02-Projeto/briefing/figma-specs.txt
- 02-Projeto/briefing/google-stitch.txt
- 02-Projeto/prompt/2-Design-token-generator.md
- 02-Projeto/src/app/pix-transfer/pix-transfer.css
```

## GERAÇÃO DE COMPONENTES ACESSÍVEIS

### 1. Desenvolvimento de componentes acessíveis

Será desenvolvido um componente de modal de erro, aplicando boas práticas de acessibilidade para facilitar a utilização da aplicação por pessoas com necessidades específicas.

Entre as implementações, destacam-se:

- **Propriedades ARIA:** utilização de atributos que permitem aos leitores de tela interpretar e comunicar com maior precisão os elementos da interface.
- **Navegação por teclado:** implementação do fechamento do modal por meio da tecla `ESC`.
- **Experiência inclusiva:** melhoria da navegação e interação para pessoas com deficiência visual ou que dependem de recursos de acessibilidade.

### 2. Engenharia de Prompts (System Prompt)

Será criado um novo **System Prompt** para utilização em um agente de Inteligência Artificial baseado em AutoGPT.

O objetivo é estabelecer instruções que orientem o comportamento do agente, garantindo maior consistência e previsibilidade nas respostas e execuções.

Também será apresentado o conceito de **Prompt Garden**, uma biblioteca colaborativa de prompts utilizados e validados pela equipe.

Essa abordagem permite:

- Compartilhar prompts eficientes entre os integrantes da equipe.
- Reutilizar instruções previamente validadas.
- Padronizar o comportamento dos agentes de IA.
- Aumentar a produtividade e a qualidade das entregas.
- Promover a colaboração e o compartilhamento de conhecimento.

### Prompt:

#### Input:

```md
Atuando com base nas regras do arquivo @prompt/3-a11y-component-generator.md, crie um Standalone Component Angular chamado 'ErrorModal'. Ele deve receber @Input de 'title' e 'message'. O usuário pode fechá-lo clicando no botão ou na tecla ESC. Para o estilo, leia e consuma APENAS as variáveis do nosso arquivo @src/styles.css.
```

#### Output:

```md
- 02-Projeto/src/app/error-modal
```

#### Input:

```md
(Use o MCP angular-cli)

Excelente. Agora, integre o [error-modal.ts](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/error-modal/error-modal.ts) dentro da nossa tela principal [pix-transfer.ts](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/pix-transfer/pix-transfer.ts) Crie uma regra de negócio no botão de confirmar usando Signals: se o usuário tentar transferir um valor MAIOR que R$ 5000, exiba o ErrorModal com o título 'Limite Excedido' e a mensagem 'Para sua segurança, transferências Pix acima de R$ 5.000,00 precisam ser aprovadas pelo gerente.' Use a nova sintaxe de @if do Angular no template para controlar a exibição.
```

#### Output:

```md
- 02-Projeto/src/app/pix-transfer/pix-transfer.html
- 02-Projeto/src/app/pix-transfer/pix-transfer.ts
```

## CRIANDO INTERFACES UTILIZANDO O STITCH

[Google Stitch](https://stitch.google.com/)

O **Google Stitch** é uma ferramenta de inteligência artificial especializada na criação e prototipação de interfaces gráficas (UI) por meio de prompts em linguagem natural.

A ferramenta permite criar, modificar e testar diferentes possibilidades de interfaces, facilitando a exploração de soluções visuais e a construção de protótipos.

### Principais conceitos

- **Geração de interfaces por IA:** criação de interfaces a partir de descrições textuais (prompts).
- **Prototipação rápida:** possibilidade de experimentar diferentes layouts, componentes e estilos visuais.
- **Iteração e refinamento:** permite modificar e aprimorar interfaces conforme as necessidades do projeto.
- **Independência tecnológica:** os conceitos aprendidos podem ser aplicados em outras ferramentas de geração de interfaces, como Lovable e similares.

### Fluxo de desenvolvimento

O processo de criação e integração das interfaces seguirá as seguintes etapas:

1. **Criação da interface:** utilização do Google Stitch para gerar a interface gráfica por meio de prompts.
2. **Refatoração:** utilização do Antigravity para analisar, adaptar e refatorar o código.
3. **Integração:** incorporação da interface à aplicação desenvolvida no módulo.

### Aplicação prática

Desenvolveremos uma interface de **comprovante de pagamento Pix**, utilizando o Google Stitch para gerar a proposta visual e o Antigravity para realizar os ajustes necessários e integrá-la à aplicação.

#### Prompt (No Google Stitch):

##### Input:

```md
Crie uma tela web desktop para um 'Comprovante de Transferência Pix' de sucesso. O design deve ser moderno, clean e minimalista, pensado para monitores largos. O conteúdo deve estar em um card centralizado com sombra suave. Preciso dos seguintes elementos dentro do card: um ícone grande de 'check' de sucesso no topo, o valor R$ 150,00 em destaque, o nome do recebedor 'Douglas', a data e hora, e um botão largo no rodapé escrito 'Voltar ao Início'. Use tons de azul escuro e verde neon para os destaques.
```

##### Output:

- [Modelo-1](./model-ui/1-Google-Stitich.html)

---

##### Input:

```md
Atuando com base no arquivo [4-Stitch-code-refactor.md](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/prompt/4-Stitch-code-refactor.md), refatore o conteúdo dos arquivos [1-Google-Stitich.html](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/model-ui/1-Google-Stitich.html). Crie o novo componente Angular completo, consumindo os tokens do @src/styles.css e importe os ícones do @material-symbols-outlined.
```

##### Output:

- 02-Projeto/src/app/pix-receipt

##### Input:

```md
Integre o [pix-receipt.ts](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/pix-receipt/pix-receipt.ts) na nossa tela principal [pix-transfer.ts](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/pix-transfer/pix-transfer.ts). Siga rigorosamente a documentação oficial do Angular (versão 21) para aplicar as melhores práticas. Atualize a regra no botão de confirmar: se o valor for válido e menor ou igual a 5000, o formulário de transferência deve sumir e o PixReceiptComponent deve ser renderizado, recebendo os dados via @Input. Use a sintaxe moderna de control flow (@if / @else) documentada pelo Angular no template para alternar entre as telas.
```

##### Output:

- 02-Projeto/src/app/pix-transfer/pix-transfer.ts
- 02-Projeto/src/app/pix-transfer/pix-transfer.html
- 02-Projeto/src/app/pix-transfer/pix-transfer.spec.ts
- 02-Projeto/angular.json

## CRIANDO INTERFACES A PARTIR DO FIGMA

Exploramos uma abordagem alternativa para a criação de interfaces e jornadas digitais, utilizando como referência o processo de _handoff_ entre as equipes de UX/UI e desenvolvimento.

Em grandes empresas, é comum que, após a conclusão das etapas de pesquisa, prototipação e validação, a equipe de UX/UI disponibilize as especificações visuais da solução para os desenvolvedores, geralmente por meio do Figma.

### Objetivo

Simular um fluxo de desenvolvimento baseado em um handoff de design, utilizando uma interface criada no Figma como referência para gerar componentes que possam ser incorporados à jornada da aplicação.

Utilizamos o **Antigravity** como ferramenta de apoio, embora outras ferramentas com recursos semelhantes também possam ser utilizadas.

### Abordagem

O processo consiste em utilizar os elementos disponibilizados pela equipe de UX/UI, como:

- Layout e estrutura visual da interface;
- Imagens e elementos gráficos;
- Regras e especificações do Figma;
- Tokens de design;
- Padrões visuais e identidade da aplicação.

A partir dessas referências, transformaremos o design em componentes de interface, buscando preservar a fidelidade visual ao protótipo original e garantir a consistência com o estilo e os padrões já estabelecidos na aplicação.

### Resultado esperado

Ao final, teremos uma interface construída a partir de uma referência visual do Figma, integrada à jornada da aplicação e alinhada ao seu sistema de design, respeitando os tokens, componentes e padrões visuais definidos.

#### Imagem de referência exportado do Figma

![Extrato PIX](./02-Projeto/figma-images/extrato-pix.png)

Spec do figma:

[SPEC](./02-Projeto/figma-images/figma-specs.txt)

#### 1 - Prompt:

##### Input:

```md
Atuando com base no arquivo [5-Figma-to-angular.md](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/prompt/5-Figma-to-angular.md), analise a imagem em anexo [extrato-pix.png](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/figma-images/extrato-pix.png) e leia as regras estruturais do [figma-specs.txt](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/figma-images/figma-specs.txt). Crie o novo componente Angular completo, garantindo a renderização visual idêntica ao Figma, mas consumindo EXCLUSIVAMENTE os nossos tokens do @src/styles.css.
```

##### Output:

- 02-Projeto/src/app/pix-history/pix-history.ts
- 02-Projeto/src/app/pix-history/pix-history.html
- 02-Projeto/src/app/pix-history/pix-history.css
- 02-Projeto/src/app/pix-history/pix-history.spec.ts
- 02-Projeto/src/app/app.routes.ts
- 02-Projeto/src/app/app.html

#### 2 - Prompt:

##### Input:

```md
Agora, configure a rota '/extrato' no arquivo [app.routes.ts](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/app.routes.ts) apontando para o recém-criado PixHistoryComponent. Depois, atualize a nossa barra de navegação lateral no [app.html](file;file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/src/app/app.html), adicionando um novo link para 'Extrato' logo abaixo do link do 'Pix', usando a diretiva routerLink oficial do Angular e mantendo as classes de estilo do nosso menu.
```

##### Output:

- 05-AI-Tools-for-UI-UX/02-Projeto/src/app/app.html
- 05-AI-Tools-for-UI-UX/IA-Tools-for-Design.md

### Para executar o projeto:

- [Instruções](./02-Projeto/Run-instructions.md)
