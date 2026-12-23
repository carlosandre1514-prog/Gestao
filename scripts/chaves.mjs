// Cria as chaves do servidor de assinaturas e o arquivo supabase/.env. Uso: node scripts/chaves.mjs
// O arquivo fica só no seu computador (o git ignora). Guarde uma cópia num gerenciador de senhas.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes, webcrypto } from 'node:crypto'

const FILE = 'supabase/.env'
if (existsSync(FILE)) {
  console.error(`${FILE} já existe, e trocar a chave desliga a assinatura de todo mundo até o app ser atualizado.\nSe é isso mesmo que você quer, renomeie o arquivo antigo e rode de novo.`)
  process.exit(1)
}
const { name } = JSON.parse(readFileSync('src/brand.json', 'utf8'))
const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const secret = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')
const open = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')

writeFileSync(FILE, `# Segredos do servidor. NUNCA publique este arquivo nem cole o conteúdo em conversa.
# Preencha o que está vazio e envie com: npx supabase secrets set --env-file supabase/.env

# Endereço do app, com a barra no fim (exemplo: https://app.seudominio.com.br/)
APP_URL=
APP_NAME="${name}"

# Testes: https://api-sandbox.asaas.com   Vendas de verdade: https://api.asaas.com
ASAAS_URL=https://api-sandbox.asaas.com
# Asaas > Integrações > Chave de API. Deixe entre aspas simples: ela começa com $
ASAAS_API_KEY=''

# Senha combinada com o Asaas: cole igual no cadastro do webhook
ASAAS_WEBHOOK_TOKEN=${randomBytes(32).toString('base64url')}

# Assina o comprovante da assinatura. Se vazar ou se perder, é preciso gerar outra e atualizar o app
LICENSE_PRIVATE_KEY=${secret}
`, { mode: 0o600 })
console.log(`Criei ${FILE}. Agora preencha APP_URL e ASAAS_API_KEY nele.

Na hospedagem do site, use esta chave pública (pode aparecer para qualquer um):
VITE_LICENSE_KEY=${open}`)
