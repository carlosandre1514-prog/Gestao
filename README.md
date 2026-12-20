# Finora — gestão financeira pessoal (100% no aparelho)

App de controle de gastos que roda no navegador do celular e se instala na tela inicial. **Todos os dados ficam salvos só no aparelho** (banco interno IndexedDB) — lançamentos, metas e fotos dos comprovantes. Não há conta, servidor nem nuvem, e o app funciona sem internet.

## O que ele faz
- **Foto do comprovante → comprovante digital.** Tire a foto da nota fiscal, cupom, comprovante da maquininha ou do Pix, confira a foto e toque em *Analisar*. O app lê tudo — estabelecimento, razão social, CNPJ, endereço, cada item (quantidade, preço unitário e total), subtotal, desconto, total, forma de pagamento, troco, data, hora, número e chave de acesso — e monta um **comprovante digital** com visual de papel, que fica no histórico junto com o gasto e a foto original. Tudo pode ser corrigido antes de salvar. A leitura (OCR) acontece no próprio celular.
- **Importação de extrato e fatura** (CSV ou OFX de qualquer banco), com tela de revisão e edição em massa.
- **Dashboard**: saldo em conta, receitas, despesas (com valor a pagar), lucro, meta do mês e gráficos.
- **Movimentações** em abas (Entradas, Débito/Pix, Crédito), com **fixas** e **variáveis** e marcação de pago.
- **Perfis** (Pessoal, Empresa…), **Metas**, **Relatório / PDF do mês**.
- **Backup e restauração**: gera um arquivo com tudo (inclusive fotos) para guardar onde quiser, e restaura em outro aparelho se trocar de celular.

## Como instalar no celular
1. Abra o endereço do app (GitHub Pages) no navegador do celular.
2. **Android (Chrome):** toque em **Instalar app** no topo, ou ⋮ → *Instalar app*.
   **iPhone (Safari):** Compartilhar → *Adicionar à Tela de Início*.
3. Pronto: ele abre como um aplicativo e funciona offline. Depois de instalado, o sistema protege os dados contra limpeza automática (veja em **Configurações → Seus dados**).

**Importante:** desinstalar o app ou limpar os dados do navegador apaga tudo. Faça um backup de vez em quando (o app lembra a cada 30 dias).

## Desenvolvimento
```bash
npm install
npm run dev      # http://localhost:5173/Gestao/
npm run build    # gera dist/ com o app + service worker offline + leitor de OCR
```
O deploy no GitHub Pages acontece a cada push na `main` (`.github/workflows/deploy.yml`).
