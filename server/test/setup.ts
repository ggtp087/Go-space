import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The same server/.env the API uses (DATABASE_URL, JWT_SECRET).
const envFile = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)
// Never print or send real mail from tests: the tests capture it.
process.env.NODE_ENV = 'test'
for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM']) delete process.env[key]
process.env.APP_BASE_URL = 'http://app.test'
