// Servidor mínimo que imita el reveal de un secreto de una sola lectura. Sin dependencias.
// node server.mjs           → http://localhost:4555, se comporta bien
// node server.mjs --broken  → entrega el secreto dos veces y devuelve un 500 (lo que el test tiene que atrapar)
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'

const secrets = new Map() // id → lecturas restantes
const audit = new Map()   // id → reveals exitosos (lo cuenta el servidor)
const broken = process.argv.includes('--broken')
const calls = new Map()   // id → reveals intentados (solo para --broken)

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

createServer((req, res) => {
  const m = req.url.match(/^\/secrets(?:\/([\w-]+)(\/reveal)?)?$/) || req.url.match(/^\/audit\/([\w-]+)$/)
  if (req.method === 'POST' && req.url === '/secrets') {
    const id = randomUUID()
    secrets.set(id, 1)
    return send(res, 201, { id })
  }
  if (req.method === 'POST' && m && m[2] === '/reveal') {
    if (broken) {
      const n = (calls.get(m[1]) || 0) + 1
      calls.set(m[1], n)
      if (n === 2) { audit.set(m[1], (audit.get(m[1]) || 0) + 1); return send(res, 200, { ciphertext: 'opaco' }) } // segunda entrega: bug
      if (n === 3) return send(res, 500, { error: 'boom' })
    }
    const left = secrets.get(m[1])
    if (!left) return send(res, 410, { error: 'gone' })
    secrets.delete(m[1]) // una sola lectura
    audit.set(m[1], (audit.get(m[1]) || 0) + 1)
    return send(res, 200, { ciphertext: 'opaco' })
  }
  if (req.method === 'GET' && req.url.startsWith('/audit/')) {
    if (!m) return send(res, 400, { error: 'secret_id vacío', url: req.url })
    return send(res, 200, { reveals: audit.get(m[1]) || 0, row_exists: secrets.has(m[1]) })
  }
  send(res, 404, { error: 'not found' })
}).listen(4555, () => console.log('http://localhost:4555' + (broken ? ' (--broken)' : '')))
