import { GRACE_DAYS, PLANS, REFUND_DAYS, TRIAL_DAYS } from '../supabase/functions/_shared/plans.ts'
import brand from '../src/brand.json' with { type: 'json' }
import { maskCnpj } from '../src/lib/cnpj.ts'
import type { Company } from './company.ts'

export interface Site {
  /** Caminho do app: "/" no domínio próprio. */
  base: string
  /** Endereço completo do app (https://.../), para o Google e para a prévia no WhatsApp. Vazio = sem essas marcas. */
  url: string
  company: Company
  /** Vendas ligadas. Sem isso as páginas saem como prévia: escondidas do Google e com lacunas marcadas. */
  live: boolean
  /** Endereço final de um arquivo da pasta site/. */
  asset: (name: string) => string
}

/** Data dos termos e da política. Mudou o texto, mude aqui e avise os assinantes por e-mail. */
const UPDATED = '23 de dezembro de 2026'
const NAME = brand.name, { mensal, anual } = PLANS
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, '&nbsp;')
const perMonth = money(anual.price / anual.months), free = Math.round(anual.months - anual.price / mensal.price)

/** Dados da empresa; o que ainda não existe aparece entre colchetes. */
const companyText = ({ company: c }: Site) => ({
  name: c.razao_social ? esc(c.razao_social) : '[razão social]', cnpj: c.cnpj ? esc(maskCnpj(c.cnpj)) : '[CNPJ]', address: c.endereco ? esc(c.endereco) : '[endereço]',
  mail: c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '[e-mail de atendimento]',
})

function layout(s: Site, page: { path: string; title: string; description: string; kind: 'sell' | 'text'; body: string; head?: string }) {
  const c = companyText(s), home = `${s.base}conheca/`, at = (h: string) => (page.kind === 'sell' ? h : `${home}${h}`)
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${brand.color}">
<title>${page.title}</title>
<meta name="description" content="${esc(page.description)}">
${s.live ? '' : '<meta name="robots" content="noindex">\n'}<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="${esc(NAME)}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${esc(page.description)}">
${s.url ? `<link rel="canonical" href="${s.url}${page.path}">\n<meta property="og:url" content="${s.url}${page.path}">\n<meta property="og:image" content="${new URL(s.asset('img/cartaz.jpg'), s.url).href}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}<link rel="icon" type="image/png" sizes="64x64" href="${s.base}favicon-64.png">
<link rel="apple-touch-icon" href="${s.base}apple-touch-icon.png">
<link rel="stylesheet" href="${s.asset('style.css')}">
${page.head ?? ''}</head>
<body class="${page.kind}">
${s.live ? '' : `<p class="draft">Prévia. O que está entre colchetes entra quando a empresa estiver aberta. Um advogado deve revisar os termos e a privacidade antes da venda.</p>\n`}<header class="top"><div class="wrap">
<a class="logo" href="${home}"><img src="${s.base}icon-192.png" alt="" width="36" height="36">${esc(NAME)}</a>
<nav aria-label="Nesta página"><a href="${at('#como')}">Como funciona</a><a href="${at('#preco')}">Preço</a><a href="${at('#duvidas')}">Dúvidas</a></nav>
<a class="btn small" href="${s.base}">Abrir o app</a>
</div></header>
<main>
${page.body}
</main>
<footer><div class="wrap">
<div><strong>${esc(NAME)}</strong><p>${c.name}<br>CNPJ ${c.cnpj}<br>${c.address}</p></div>
<div><strong>Atendimento</strong><p>${c.mail}<br>Resposta em até 5 dias</p></div>
<nav aria-label="Rodapé"><a href="${s.base}">Abrir o app</a><a href="${s.base}termos/">Termos de uso</a><a href="${s.base}privacidade/">Privacidade</a></nav>
</div></footer>
</body>
</html>
`
}

const img = (s: Site, name: string, alt: string, w: number, h: number, extra = 'loading="lazy"') => `<img src="${s.asset(`img/${name}`)}" alt="${esc(alt)}" width="${w}" height="${h}" ${extra}>`

function sell(s: Site) {
  const start = (cls = 'btn') => `<a class="${cls}" href="${s.base}">Testar ${TRIAL_DAYS} dias grátis</a>`
  const included = ['Lançamentos, fotos e perfis sem limite', 'Leitura de comprovante no aparelho', 'Cartões, faturas, parcelas e contas fixas', 'Limites, metas, relatório e planilha', 'Cópia automática e criptografada na nuvem', 'Os mesmos dados no celular e no computador']
  const faq: [string, string][] = [
    ['Preciso cadastrar cartão para testar?', `Não. Você abre o app e usa. Os ${TRIAL_DAYS} dias contam do seu primeiro lançamento e nada é cobrado quando eles acabam.`],
    ['O que acontece com meus dados se eu não assinar?', 'Eles continuam no seu aparelho. Dá para ver tudo, exportar a planilha e fazer backup. Só não dá para lançar coisas novas.'],
    [`O ${NAME} entra na minha conta do banco?`, 'Não. Ele nunca pede senha de banco e não movimenta dinheiro. Você fotografa, digita ou importa o arquivo de extrato que o próprio banco deixa baixar.'],
    ['Preciso baixar em uma loja de aplicativos?', 'Não. Ele abre no navegador do celular ou do computador. Se quiser, coloque o ícone na tela inicial: ele passa a abrir como um aplicativo, até sem internet.'],
    ['E se a foto sair ruim?', 'O app mostra o que conseguiu ler e você corrige antes de salvar. Também dá para tirar outra foto ou digitar à mão.'],
    ['Troquei ou perdi o celular. E agora?', 'Com a cópia na nuvem ligada, você entra com o seu e-mail e o seu código no aparelho novo e tudo volta. Sem ela, use o backup em arquivo que você guardou.'],
    ['Posso pagar com Pix?', `No plano anual, sim: ${money(anual.price)} de uma vez, sem renovação automática. O mensal é no cartão.`],
    ['Como cancelo?', `No próprio app, em Assinatura, sem falar com ninguém. Nos primeiros ${REFUND_DAYS} dias você pode receber tudo de volta. Depois, a cobrança para e o uso segue até o fim do período pago.`],
  ]
  const data = { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: NAME, applicationCategory: 'FinanceApplication', operatingSystem: 'Web', inLanguage: 'pt-BR', description: brand.description, offers: [mensal, anual].map(p => ({ '@type': 'Offer', name: p.name, price: p.price.toFixed(2), priceCurrency: 'BRL' })) }
  return layout(s, {
    path: 'conheca/', kind: 'sell', title: `${NAME}: controle de gastos pela foto do comprovante`,
    description: `Fotografe o cupom e veja para onde vai o seu dinheiro. Cartões, contas fixas e metas no mesmo app, até sem internet. ${TRIAL_DAYS} dias grátis, sem cartão.`,
    head: s.live ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n` : '',
    body: `<section class="hero"><div class="wrap">
<div class="say"><h1>Seu dinheiro anotado com uma foto</h1>
<p class="lead">Fotografe o cupom da compra. O ${NAME} lê a loja, o valor, a data e cada item, e mostra para onde foi o seu dinheiro no mês.</p>
<div class="cta">${start()}<a class="btn ghost" href="${s.base}?demo">Ver com dados de exemplo</a></div>
<p class="note">Sem cadastro e sem cartão. Depois do teste, ${money(mensal.price)} por mês.</p></div>
<div class="stage">${img(s, 'cupom.webp', 'Foto de um cupom de padaria sobre a mesa', 600, 700, 'class="photo"')}<div class="phone">${img(s, 'comprovante.webp', `O mesmo cupom dentro do ${NAME}, com itens, desconto e total organizados`, 780, 1600, 'fetchpriority="high"')}</div></div>
</div></section>

<section id="como"><div class="wrap">
<h2>Da compra ao resumo do mês</h2>
<ol class="steps">
<li><h3>Fotografe</h3><p>Cupom, nota fiscal, recibo da maquininha ou a tela do Pix. A imagem também pode vir da galeria.</p></li>
<li><h3>Confira</h3><p>A foto vira um comprovante digital com itens, desconto e forma de pagamento. Saiu algo errado? Corrija ali mesmo.</p></li>
<li><h3>Acompanhe</h3><p>O gasto entra no dia e na categoria, e o resumo do mês se atualiza: quanto entrou, quanto saiu e quanto sobra.</p></li>
</ol>
<div class="screen"><picture><source media="(max-width:700px)" srcset="${s.asset('img/resumo.webp')}" width="780" height="1600">${img(s, 'computador.webp', 'Resumo do mês: saldo em conta, receitas, despesas, análises e limites por categoria', 1920, 1200)}</picture></div>
</div></section>

<section><div class="wrap">
<h2>Também cuida do que não vem com cupom</h2>
<div class="cards">
<article><h3>Fatura do cartão</h3><p>Cada compra cai na fatura certa, e as parcelas dos próximos meses já aparecem contadas.</p>${img(s, 'cartao.webp', 'Cartão com a fatura de janeiro, limite livre, fechamento e vencimento', 780, 700)}</article>
<article><h3>Contas que vencem</h3><p>Aluguel, internet e salário se repetem sozinhos. Você vê os próximos 30 dias e marca quando pagar.</p>${img(s, 'contas.webp', 'Lista de contas a vencer: fatura do cartão, aluguel e conta de luz', 780, 700)}</article>
<article><h3>Limites e metas</h3><p>Diga quanto aceita gastar com mercado ou lazer. A barra mostra quanto ainda falta para chegar lá.</p>${img(s, 'limites.webp', 'Limites por categoria com barra de quanto já foi gasto', 780, 700)}</article>
<article><h3>Extrato do banco</h3><p>Importe o arquivo do banco (OFX ou CSV) e revise antes de salvar. O app reconhece o que você já lançou, para não somar duas vezes, e dá baixa na fatura que foi paga.</p>${img(s, 'extrato.webp', 'Revisão de um extrato importado, com os lançamentos repetidos separados', 780, 700)}</article>
</div></div></section>

<section class="private"><div class="wrap">
<h2>Os seus gastos ficam com você</h2>
<dl>
<div><dt>No seu aparelho</dt><dd>Lançamentos e fotos ficam guardados no celular ou no computador. A leitura da foto também acontece nele.</dd></div>
<div><dt>Sem senha de banco</dt><dd>O ${NAME} não se conecta à sua conta, não mostra anúncio e não vende dado de ninguém.</dd></div>
<div><dt>Até sem internet</dt><dd>Dá para lançar e consultar em qualquer lugar. Depois da primeira foto, até a leitura funciona desconectada.</dd></div>
<div><dt>Cópia na nuvem, se você quiser</dt><dd>Os dados são trancados no aparelho antes de subir, com um código que só você tem. Nem a nossa equipe abre.</dd></div>
</dl></div></section>

<section id="preco" class="price"><div class="paper">
<h2>Um plano, tudo incluso</h2>
<p class="center">Teste por ${TRIAL_DAYS} dias antes de decidir</p>
<hr>
<ol class="items">${included.map(t => `<li><span>${t}</span><b>incluso</b></li>`).join('')}</ol>
<hr>
<p class="total"><span>Por mês</span><b>${money(mensal.price)}</b></p>
<p class="fine">No cartão. Renova todo mês, cancele quando quiser.</p>
<p class="total"><span>Por ano</span><b>${money(anual.price)}</b></p>
<p class="fine">Cartão ou Pix. Sai por ${perMonth} por mês${free > 0 ? `: ${free === 1 ? 'um mês grátis' : `${free} meses grátis`}` : ''}.</p>
<hr>
${start('btn wide')}
<p class="fine center">${REFUND_DAYS} dias para desistir e receber tudo de volta. O pagamento é na página segura do Asaas.</p>
</div></section>

<section id="duvidas"><div class="wrap narrow">
<h2>Dúvidas comuns</h2>
${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('\n')}
</div></section>

<section class="last"><div class="wrap narrow">
<h2>Comece pela próxima compra</h2>
<p>Abra o app, tire uma foto do cupom e veja o que acontece.</p>
${start()}
</div></section>`,
  })
}

/** Texto corrido com títulos numerados (termos e privacidade). */
const article = (title: string, intro: string, parts: [string, string][]) => `<article class="wrap narrow text">
<h1>${title}</h1>
<p class="when">Última atualização: ${UPDATED}</p>
${intro}
${parts.map(([h, body], i) => `<h2>${i + 1}. ${h}</h2>\n${body}`).join('\n')}
</article>`
const p = (...t: string[]) => t.map(x => `<p>${x}</p>`).join('\n')
const ul = (...t: string[]) => `<ul>${t.map(x => `<li>${x}</li>`).join('')}</ul>`

function terms(s: Site) {
  const c = companyText(s)
  return layout(s, {
    path: 'termos/', kind: 'text', title: `Termos de uso | ${NAME}`, description: `Regras de uso do ${NAME}: teste grátis, planos, cancelamento e devolução.`,
    body: article('Termos de uso', p(`Estas são as regras para usar o ${NAME}. Ao usar o app ou assinar um plano, você concorda com elas.`), [
      [`Quem oferece o ${NAME}`, p(`${c.name}, CNPJ ${c.cnpj}, com sede em ${c.address}. O atendimento é pelo e-mail ${c.mail}.`)],
      ['O que o app faz', p(`O ${NAME} organiza os seus gastos: você lança, fotografa comprovantes ou importa o extrato, e o app soma, separa e mostra.`,
        'Ele não é banco, não guarda nem movimenta dinheiro, não se conecta à sua conta e não dá conselho financeiro, contábil ou de investimento.',
        'O comprovante digital é uma reprodução feita a partir da sua foto, para o seu controle. Ele não substitui a nota fiscal nem o recibo original.')],
      ['Confira o que foi lido', p('A leitura de fotos e de arquivos do banco é automática e pode errar, principalmente com papel apagado ou foto tremida. Confira valores e datas antes de salvar.')],
      ['Teste grátis', p(`São ${TRIAL_DAYS} dias, contados do seu primeiro lançamento, sem cadastro e sem cartão. Nada é cobrado quando o teste termina.`,
        'Se você não assinar, o app fica só para consulta: dá para ver tudo, exportar e fazer backup, mas não para lançar.')],
      ['Planos, preços e renovação', ul(
        `<b>Mensal:</b> ${money(mensal.price)} por mês, no cartão. Renova todo mês até você cancelar.`,
        `<b>Anual:</b> ${money(anual.price)} por ano. No cartão, renova a cada 12 meses até você cancelar, e o app avisa nos 7 dias anteriores. No Pix, é um pagamento único que vale por 12 meses e não renova sozinho.`)
        + p('O pagamento é feito na página do Asaas, a empresa que processa a cobrança. O app não recebe nem guarda o número do seu cartão.',
          `Se a renovação não passar, o app continua liberado por ${GRACE_DAYS} dias para você resolver.`,
          'Se o preço mudar, avisamos por e-mail com pelo menos 30 dias de antecedência. O preço novo só vale na renovação seguinte, e você pode cancelar antes dela.')],
      ['Cancelar e receber de volta', p('Você cancela quando quiser, dentro do app, em Assinatura. A cobrança para e o uso continua liberado até o fim do período já pago.',
        `Nos primeiros ${REFUND_DAYS} dias depois da compra você pode desistir e receber tudo de volta, como garante o artigo 49 do Código de Defesa do Consumidor. É só escolher essa opção ao cancelar. O acesso pago termina na hora. No Pix, o valor volta para a conta de onde saiu. No cartão, aparece em uma das próximas faturas, conforme o banco.`,
        'Depois desse prazo não há devolução do período já pago, a não ser quando a lei mandar ou quando o problema for nosso.')],
      ['Seus lançamentos e as cópias', p('O que você lança é seu e fica guardado no seu aparelho. Se você apagar o app, limpar os dados do navegador ou perder o aparelho sem ter uma cópia, não temos como recuperar. Por isso existem o backup em arquivo e, para assinantes, a cópia automática na nuvem.',
        'A cópia na nuvem é trancada com um código que só você tem. Se perder o código, ninguém consegue abri-la, nem nós. Ela aceita até 2 GB por conta e recebe dados novos enquanto o plano estiver em dia. Depois que o plano termina, você ainda pode baixar ou apagar o que já estava guardado.',
        'Podemos apagar a cópia de uma conta que ficar mais de 12 meses sem plano, com aviso por e-mail pelo menos 30 dias antes.',
        `O uso dos seus dados pessoais está explicado na <a href="${s.base}privacidade/">política de privacidade</a>.`)],
      ['Uso correto', p('A assinatura é pessoal: use em todos os seus aparelhos, mas não revenda o acesso. Também não é permitido copiar o app para vender, burlar a cobrança ou usar o serviço para algo ilegal. O app é para maiores de 18 anos.')],
      ['Falhas e responsabilidade', p('Trabalhamos para o app funcionar bem, mas pode haver falhas e paradas para manutenção. Se algo der errado, escreva para o atendimento e vamos corrigir.',
        'As decisões que você toma com base nos números do app são suas. Nada nestes termos diminui os direitos que o Código de Defesa do Consumidor garante a você.')],
      ['Se o serviço terminar', p('Se um dia encerrarmos o serviço, avisamos por e-mail com pelo menos 60 dias de antecedência, devolvemos o valor do período pago que você não vai usar e deixamos tempo para exportar tudo.')],
      ['Mudanças nestes termos', p('Mudança importante é avisada por e-mail com pelo menos 30 dias de antecedência. A versão em vigor fica sempre nesta página.')],
      ['Atendimento e lei aplicável', p(`Escreva para ${c.mail}. Respondemos em até 5 dias. Vale a lei brasileira e, se não chegarmos a um acordo, o foro da cidade onde você mora.`)],
    ]),
  })
}

function privacy(s: Site) {
  const c = companyText(s)
  return layout(s, {
    path: 'privacidade/', kind: 'text', title: `Política de privacidade | ${NAME}`, description: `O que o ${NAME} guarda, o que fica só no seu aparelho e como apagar.`,
    body: article('Política de privacidade', `<p class="box">Seus lançamentos e fotos ficam no seu aparelho. Se você criar uma conta, nós guardamos o e-mail, o plano, os pagamentos e a data de cada acesso. Não vendemos dados, não mostramos anúncios e não usamos rastreadores.</p>`, [
      ['Quem cuida dos seus dados', p(`${c.name}, CNPJ ${c.cnpj}, é a responsável pelos dados tratados no ${NAME} (a "controladora", na Lei Geral de Proteção de Dados, a LGPD). Para falar sobre os seus dados, escreva para ${c.mail}.`)],
      ['O que fica só no seu aparelho', p('Lançamentos, valores, categorias, cartões, metas, fotos e comprovantes. A leitura da foto é feita no próprio aparelho: a imagem não é enviada para lugar nenhum. Durante o teste grátis você não precisa de conta, e nós não recebemos nada do que você lança.',
        'A câmera só abre quando você toca para fotografar.')],
      ['O que guardamos quando você cria uma conta', `<div class="scroll" tabindex="0" role="region" aria-label="Dados que guardamos"><table><thead><tr><th>Dado</th><th>Para quê</th><th>Base na LGPD (art. 7º)</th></tr></thead><tbody>
<tr><td>E-mail</td><td>Entrar na conta e receber avisos da assinatura</td><td>Contrato (inciso V)</td></tr>
<tr><td>Plano, datas e valores dos pagamentos</td><td>Liberar o app, cobrar e devolver</td><td>Contrato (inciso V)</td></tr>
<tr><td>Data, hora e IP de cada acesso à conta</td><td>Cumprir o Marco Civil da Internet (art. 15)</td><td>Obrigação legal (inciso II)</td></tr>
<tr><td>Cópia criptografada dos seus dados, só se você ligar</td><td>Devolver tudo em outro aparelho</td><td>Contrato (inciso V)</td></tr>
</tbody></table></div>`],
      ['Pagamento', p('Nome, CPF, contato e cartão são digitados na página do Asaas, a instituição de pagamento que processa a cobrança, e tratados também conforme a política dela. Nós temos acesso ao nome, ao CPF e ao contato para emitir nota fiscal, atender e devolver valores. O número do cartão nós nunca vemos.')],
      ['Cópia na nuvem', p('É opcional e só existe se você ligar, na tela Backup. Antes de sair do aparelho, os dados são criptografados com um código que só você tem. No servidor ficam arquivos que ninguém consegue abrir sem ele, nem a nossa equipe. O que dá para ver é o tamanho e a data de cada arquivo.')],
      ['Com quem compartilhamos', ul('<b>Supabase:</b> servidor, banco de dados da conta e arquivos da cópia criptografada.', '<b>Asaas:</b> cobrança, devolução e nota fiscal.', '<b>Serviço de envio de e-mail:</b> o código de entrada e os avisos.', '<b>Hospedagem do site:</b> entrega o app ao seu navegador e registra dados técnicos, como o IP.', '<b>Autoridades:</b> só quando a lei ou uma ordem judicial obrigar.')
        + p('Cada empresa recebe só o que precisa para a função dela. Algumas podem processar dados fora do Brasil, com as garantias que a LGPD exige (art. 33).')],
      ['Por quanto tempo', ul('<b>Conta, plano e cópia na nuvem:</b> enquanto a conta existir. Você apaga tudo em Assinatura, Excluir conta.', '<b>Registros de acesso:</b> 6 meses, como manda o Marco Civil da Internet, e depois são apagados sozinhos. Se você excluir a conta antes, eles ficam sem o seu e-mail.', '<b>Pagamentos e notas fiscais:</b> pelo prazo que a lei fiscal exige, no Asaas e na contabilidade.')],
      ['Seus direitos', p('Você pode saber quais dados temos, corrigir, levar embora, apagar, perguntar com quem foram compartilhados e reclamar à Autoridade Nacional de Proteção de Dados (ANPD).',
        `Boa parte já está no app: exportar planilha e backup, desligar e apagar a cópia na nuvem e excluir a conta. Para o resto, escreva para ${c.mail}. Respondemos em até 15 dias.`)],
      ['Cookies e rastreadores', p('Não usamos cookies de anúncio nem ferramentas que acompanham o que você faz. O app guarda no navegador apenas o que precisa para funcionar, como os seus lançamentos e a sua sessão.')],
      ['Segurança', p('A conexão é criptografada, a entrada é por um código de uso único enviado ao seu e-mail e a cópia na nuvem é trancada no aparelho. Se houver um incidente que possa prejudicar você, avisamos você e a ANPD.',
        'O app não tem senha própria. Quem estiver com o seu aparelho desbloqueado consegue abri-lo, então use o bloqueio de tela.')],
      ['Menores de idade', p('O app é para maiores de 18 anos. Se soubermos que um menor criou uma conta, ela será excluída.')],
      ['Mudanças', p('Mudança importante é avisada por e-mail antes de valer. A versão em vigor fica sempre nesta página.')],
    ]),
  })
}

/** Caminho de cada página e o HTML dela. */
export const sitePages = (s: Site): Record<string, string> => ({ 'conheca/index.html': sell(s), 'termos/index.html': terms(s), 'privacidade/index.html': privacy(s) })
