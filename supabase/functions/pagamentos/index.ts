import { createServer } from '../_shared/server.ts'
import { pagamentos } from './handler.ts'

const server = createServer(name => Deno.env.get(name))
Deno.serve(req => pagamentos(req, server))
