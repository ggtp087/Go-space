import compression from 'compression'
import cookieParser from 'cookie-parser'
import express, { type ErrorRequestHandler } from 'express'
import { metaRouter } from './routes/meta.js'
import { createAuthRouter } from './routes/auth.js'
import { dssRouter } from './routes/dss.js'
import { createPasswordResetRouter, type PasswordResetLimits } from './routes/passwordReset.js'
import { layersRouter } from './routes/layers.js'
import { opsRouter } from './routes/ops.js'
import { resultsRouter } from './routes/results.js'
import { createReportsRouter, type ReportLimits } from './routes/reports.js'
import { PlaywrightReportRenderer, type ReportRenderer } from './report/renderer.js'
import { HttpError } from './validate.js'
import { requireApiSession } from './auth.js'

export type AppOptions = {
  passwordResetLimits?: PasswordResetLimits
  /** The PDF renderer (default: headless Chromium); tests pass a stub. */
  reportRenderer?: ReportRenderer
  reportLimits?: ReportLimits
}

/** The Express app. Tests may pass lower rate limits and a stub report renderer. */
export function createApp(options: AppOptions = {}) {
  const app = express()
  app.disable('x-powered-by')
  // GeoJSON compresses ~5–10×; the zoomed-in layers are the main beneficiaries.
  app.use(compression())
  app.use(express.json({ limit: '20kb' }))
  app.use(cookieParser())

  // Every API route needs a session except the few in PUBLIC_API_ROUTES (auth.ts).
  app.use('/api', requireApiSession)
  app.use('/api', metaRouter, resultsRouter, opsRouter, layersRouter, dssRouter, createAuthRouter(), createPasswordResetRouter(options.passwordResetLimits), createReportsRouter(options.reportRenderer ?? new PlaywrightReportRenderer(), options.reportLimits))

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof HttpError) {
      if (error.status >= 500) console.error('[api]', error.message)
      res.status(error.status).json({ error: error.message, code: error.code, fields: error.fields })
      return
    }
    console.error('[api] unexpected error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
  app.use(errorHandler)

  return app
}
