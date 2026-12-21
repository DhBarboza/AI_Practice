Siga o passo a passo abaixo para executar o projeto localmente:

1. **Acesse a pasta do projeto:**

   ```bash
   cd /home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto
   ```

2. **Instale as dependências** _(caso ainda não tenha instalado)_:

   ```bash
   npm install
   ```

3. **Inicie o servidor de desenvolvimento:**

   ```bash
   npm start
   ```

   _(Esse script executa `ng serve` definido no [package.json](file:///home/atom/projects/AI_Practice/05-AI-Tools-for-UI-UX/02-Projeto/package.json#L6).)_

4. **Acesse no navegador:**
   - Aplicação (redireciona para `/pix`): `http://localhost:4200/`
   - Tela de Transferência Pix: `http://localhost:4200/pix`
   - Tela de Extrato Pix: `http://localhost:4200/extrato` (ou clique em **Extrato** na barra lateral)
   - Tela de Comprovante Pix: `http://localhost:4200/comprovante`

5. **Comandos opcionais de verificação:**
   - **Executar os testes unitários:**
     ```bash
     npm test -- --watch=false
     ```
   - **Gerar o build:**
     ```bash
     npm run build
     ```
