import { existsSync, readdirSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { companyProblems, type Company } from '../site/company.ts'
import { sitePages, type Site } from '../site/pages.ts'
import { PLANS, REFUND_DAYS, TRIAL_DAYS } from '../supabase/functions/_shared/plans.ts'
import config from '../vite.config.ts'

const company: Company = { razao_social: 'Exemplo & Filhos Ltda', cnpj: '12ABC34501DE35', endereco: 'Rua das Flores, 100, São Paulo, SP', email: 'atendimento@exemplo.com' }
const empty: Company = { razao_social: '', cnpj: '', endereco: '', email: '' }
const make = (over: Partial<Site> = {}) => sitePages({ base: '/', url: 'https://app.exemplo.com/', company, live: true, asset: n => `/site/${n}`, ...over })
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, '&nbsp;')

describe('dados da empresa', () => {
  it('aponta o que falta e o CNPJ digitado errado', () => {
    expect(companyProblems(empty)).toHaveLength(4)
    expect(companyProblems(company)).toEqual([])
    expect(companyProblems({ ...company, cnpj: '12.345.678/0001-90' })).toEqual([expect.stringContaining('não conferem')])
    expect(companyProblems({ ...company, email: 'atendimento' })).toHaveLength(1)
  })
  describe('na compilação', () => {
    afterEach(() => vi.unstubAllEnvs())
    const compile = () => config({ mode: 'production', command: 'build' }) as { define: Record<string, string>; plugins: unknown[] }
    it('vender sem se identificar não compila; com os dados, sim', () => {
      for (const [k, v] of Object.entries({ VITE_API_URL: 'https://banco.test', VITE_API_KEY: 'x', VITE_LICENSE_KEY: 'x' })) vi.stubEnv(k, v)
      expect(compile).toThrow(/src\/empresa\.json: razao_social .*cnpj.*endereco.*email/)
      const file = join(mkdtempSync(join(tmpdir(), 'empresa-')), 'e.json'); writeFileSync(file, JSON.stringify(company)); vi.stubEnv('EMPRESA', file)
      expect(JSON.parse(compile().define.__COMPANY__)).toEqual(company)
    })
    it('sem vendas, nada disso entra no app', () => {
      const c = compile()
      expect([c.define.__SALES__, c.define.__COMPANY__]).toEqual(['false', 'null'])
      expect(c.plugins.flat().filter(Boolean).map(p => (p as { name: string }).name)).not.toContain('finora-site')
    })
  })
})

describe('páginas de venda, termos e privacidade', () => {
  it('as três mostram quem vende e como falar com ela', () => {
    for (const html of Object.values(make())) for (const t of ['Exemplo &amp; Filhos Ltda', '12.ABC.345/01DE-35', 'Rua das Flores, 100', 'mailto:atendimento@exemplo.com']) expect(html).toContain(t)
  })
  it('preços e prazos são os mesmos que o servidor cobra', () => {
    const pages = make()
    for (const p of ['conheca/index.html', 'termos/index.html']) for (const t of [brl(PLANS.mensal.price), brl(PLANS.anual.price), `${TRIAL_DAYS} dias`, `primeiros ${REFUND_DAYS} dias`]) expect(pages[p]).toContain(t)
    const data = JSON.parse(/ld\+json">(.*?)<\/script>/s.exec(pages['conheca/index.html'])![1])
    expect(data.offers.map((o: { price: string }) => Number(o.price))).toEqual([PLANS.mensal.price, PLANS.anual.price])
  })
  it('sem vendas é só prévia: fora do Google e com as lacunas à vista', () => {
    for (const html of Object.values(make({ live: false, company: empty, url: '' }))) { expect(html).toContain('noindex'); expect(html).toContain('[razão social]'); expect(html).toContain('Prévia.') }
    for (const html of Object.values(make())) { expect(html).not.toContain('noindex'); expect(html).not.toMatch(/\[[a-zç]/i); expect(html).not.toContain('Prévia.') }
  })
  it('todo link leva a algum lugar, em qualquer endereço', () => {
    for (const base of ['/', '/Gestao/']) {
      const pages = make({ base, asset: n => `${base}site/${n}` })
      for (const [name, html] of Object.entries(pages)) for (const [, to] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
        if (/^(mailto:|https:\/\/app\.exemplo\.com\/)/.test(to)) continue
        const [path, hash] = to.replace(/^#/, `${base}${name.replace('index.html', '')}#`).split('#'), local = path.split('?')[0].slice(base.length)
        expect(path.startsWith(base), to).toBe(true)
        const page = pages[`${local}index.html`]
        if (local && !page) expect(existsSync(local) || existsSync(join('public', local)), to).toBe(true)
        if (hash) expect(page, to).toContain(`id="${hash}"`)
      }
    }
  })
  it('o tamanho declarado das imagens é o de verdade (a página não pula ao carregar)', () => {
    const html = make()['conheca/index.html']
    for (const f of readdirSync('site/img').filter(f => f.endsWith('.webp'))) {
      const b = readFileSync(`site/img/${f}`), at = b.indexOf('VP8 '), size = [b.readUInt16LE(at + 14) & 0x3fff, b.readUInt16LE(at + 16) & 0x3fff]
      const m = new RegExp(`${f}"[^>]*? width="(\\d+)" height="(\\d+)"`).exec(html)
      expect(m, `${f} não é usada`).not.toBeNull()
      expect(Number(m![1]) / Number(m![2]), f).toBeCloseTo(size[0] / size[1], 2)
    }
  })
  it('sem JavaScript, sem rastreador e sem emoji', () => {
    for (const html of Object.values(make())) {
      expect(html.replace(/<script type="application\/ld\+json">.*?<\/script>/s, '')).not.toMatch(/<script|<iframe|\son\w+=|style="/)
      expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
    }
  })
})
