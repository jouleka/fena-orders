import express, { type ErrorRequestHandler } from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { DomainError } from './domain-error.js'
import { pool } from './db.js'
import {
  attemptPayment,
  createOrder,
  getCatalog,
  getCustomer,
  getOrder,
  listOrders,
  quoteOrder,
  refundOrder
} from './domain.js'
import { readEmail, readOutcome, requireFullRefund } from './input.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  const api = express.Router()
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.use((req, res, next) => {
    if (req.method === 'POST' && req.get('Sec-Fetch-Site') === 'cross-site') {
      res.status(403).json({ error: 'Cross-site requests are not accepted.' })
      return
    }
    const hasBody = Boolean(req.headers['transfer-encoding']) || Number(req.headers['content-length']) > 0
    if (req.method === 'POST' && hasBody && !req.is('application/json')) {
      res.status(415).json({ error: 'Send the request as application/json.' })
      return
    }
    next()
  })
  api.use(express.json({ limit: '32kb' }))

  api.get('/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ status: 'ok' })
  })
  api.get('/catalog', async (_req, res) => {
    res.json(await getCatalog())
  })
  api.get('/customer', async (req, res) => {
    res.json(await getCustomer(readEmail(req.query.email)))
  })
  api.post('/quote', async (req, res) => {
    res.json(await quoteOrder(req.body))
  })
  api.post('/orders', async (req, res) => {
    const order = await createOrder(req.body, req.get('Idempotency-Key'))
    res.location(`/api/orders/${order.id}`).status(201).json(order)
  })
  api.get('/orders', async (req, res) => {
    const before = req.query.before
    if (before !== undefined && typeof before !== 'string')
      throw new DomainError(400, 'Invalid history cursor.')
    res.json(await listOrders(readEmail(req.query.email), before))
  })
  api.get('/orders/:id', async (req, res) => {
    res.json(await getOrder(req.params.id))
  })
  api.post('/orders/:id/payments', async (req, res) => {
    res.json(await attemptPayment(req.params.id, readOutcome(req.body)))
  })
  api.post('/orders/:id/refund', async (req, res) => {
    requireFullRefund(req.body)
    res.json(await refundOrder(req.params.id))
  })
  api.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' })
  })
  app.use('/api', api)

  const webRoot = resolve('dist/web')
  if (existsSync(resolve(webRoot, 'index.html'))) {
    // Built assets carry a content hash in their name, so browsers may keep them for good.
    app.use('/assets', express.static(resolve(webRoot, 'assets'), { immutable: true, maxAge: '1y' }))
    app.use(express.static(webRoot))
    app.get('/{*path}', (req, res) => {
      if (req.accepts('html') && !req.path.split('/').pop()?.includes('.')) {
        res.sendFile(resolve(webRoot, 'index.html'))
      } else {
        res.sendStatus(404)
      }
    })
  }
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof DomainError) {
      res.status(err.status).json({ error: err.message })
    } else if (err.status >= 400 && err.status < 500) {
      res
        .status(err.status)
        .json({ error: err.status === 413 ? 'Request body is too large.' : 'Invalid request body or URL.' })
    } else {
      console.error('Request failed', err instanceof Error ? err.message : 'Unknown error')
      res.status(500).json({ error: 'The request could not be completed. Please try again.' })
    }
  }
  app.use(errors)
  return app
}
