import { createServer } from '../_shared/server.ts'
import { conta } from './handler.ts'

const server = createServer(name => Deno.env.get(name))
Deno.serve(req => conta(req, server))
