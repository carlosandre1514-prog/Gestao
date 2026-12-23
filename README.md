# Finora

App de controle de gastos para o celular e o computador. Abre no navegador, instala na tela inicial e funciona sem internet. Os lançamentos, as fotos e os saldos ficam guardados no próprio aparelho.

## O que ele faz

- **Foto do comprovante.** Fotografe o cupom, a nota, o papel da maquininha ou o comprovante do Pix. O app lê loja, CNPJ, endereço, itens, descontos, total, forma de pagamento, data e hora, e monta um comprovante digital com cara de papel. Dá para corrigir tudo antes de salvar. A leitura acontece no aparelho: a foto não é enviada para lugar nenhum.
- **Extrato e fatura do banco** (CSV ou OFX), com conferência antes de entrar. O que já foi importado é reconhecido e não entra duas vezes. Conta em aberto e fatura de cartão que aparecem pagas no extrato são marcadas como pagas.
- **Início:** saldo em conta (com um toque ele se acerta com o do banco), receitas, despesas, quanto sobra no mês, o que vence e comparação com o mês anterior.
- **Lançamentos:** busca, filtros, parcelas e exportação para planilha.
- **Contas:** o que vence nos próximos dias e as contas fixas que se repetem todo mês.
- **Cartões:** fatura pelo dia de fechamento, limite e compras parceladas.
- **Limites e metas:** quanto gastar por categoria e o que você quer juntar.
- **Categorias** com ícone e cor à escolha, **perfis** separados (pessoal, empresa) e **relatório** do período em PDF ou planilha.
- **Backup** em arquivo, com senha se quiser. Ao trazer de volta, o app junta com o que já existe, sem repetir.

## Instalar no celular

- **Android (Chrome):** em **Mais**, toque em **Instalar no celular**. Também dá pelo menu do navegador, em **Instalar app**.
- **iPhone (Safari):** **Compartilhar** e depois **Adicionar à Tela de Início**.

Desinstalar o app ou limpar os dados do navegador apaga os lançamentos. Faça um backup de vez em quando, em **Mais**, **Fazer backup dos dados**.

## Desenvolvimento

```bash
npm install
npm run dev      # http://localhost:5173/Gestao/
npm test         # regras de cálculo, leitura, importação, cobrança e cópia
npm run build    # confere os tipos e gera dist/
npm run smoke    # abre a versão gerada num Chrome de verdade
```

Cada envio ao GitHub passa por essas etapas. Na `main`, se tudo passar, o app é publicado (`.github/workflows/deploy.yml`).

| Pasta | O que tem |
| --- | --- |
| `src/lib` | Regras: cálculos, faturas, repetição de contas, leitura de fotos, importação, backup |
| `src/components` | Telas |
| `tests` | Testes das regras |
| `site` | Página de apresentação, termos de uso e privacidade |
| `supabase` | Conta, assinatura e cópia criptografada na nuvem |

O nome, a frase e a cor do app ficam em `src/brand.json`.

### Conta e assinatura

Vêm desligadas: sem configurar um servidor, o app sai completo, liberado e sem conta. O passo a passo para ligar está em [`supabase/LEIA-ME.md`](supabase/LEIA-ME.md).

## Licença

Todos os direitos reservados. Veja [`LICENSE`](LICENSE). Os componentes de terceiros estão listados no app, em Configurações, Licenças.
