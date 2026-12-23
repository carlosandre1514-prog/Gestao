import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { backend } from './backend'

it('os comandos de SQL do LEIA-ME funcionam no banco', async () => {
  const b = await backend(); await b.signUp('pessoa@exemplo.com')
  const blocks = [...readFileSync('supabase/LEIA-ME.md', 'utf8').matchAll(/```sql\n([\s\S]*?)```/g)].map(m => m[1])
  expect(blocks).toHaveLength(5)
  const out: unknown[][] = []; for (const sql of blocks) out.push((await b.pg.query(sql)).rows)
  expect(out[0]).toEqual([{ give_access: 'Pronto: pessoa@exemplo.com tem acesso até 31/12/2099.' }]); expect(out[1]).toEqual([{ plan: 'cortesia', pessoas: 1 }]); expect(out[2]).toEqual([])
})
