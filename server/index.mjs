import http from 'node:http'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { ConfigError, PROJECT_ROOT, loadConfig, publicConfig, saveConfig, validateConfig } from './config.mjs'
import { UcmClient, UcmError } from './ucm.mjs'
import { buildSnapshot } from './normalize.mjs'
import { verifyCertificateWithUcm } from './verify.mjs'

const PORT = Number(process.env.AEGIS_PORT || 8787)
const HOST = process.env.AEGIS_HOST || '127.0.0.1'
const STATIC_DIR = process.env.AEGIS_STATIC_DIR
  ? path.resolve(process.env.AEGIS_STATIC_DIR)
  : path.join(PROJECT_ROOT, 'dist')
const MAX_BODY_BYTES = 512 * 1024
const SERVICE = 'aegis-pki-gateway'
const VERSION = '0.2.0'

class GatewayError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'GatewayError'
    this.status = status
    this.code = code
    this.details = details
  }
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload))
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

function sendError(res, status, message, code = 'error', details) {
  if (res.headersSent) {
    res.end()
    return
  }
  sendJson(res, status, { error: { code, message, ...(details === undefined ? {} : { details }) } })
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new GatewayError(413, 'payload_too_large', '请求体过大。')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new GatewayError(400, 'invalid_json', '请求体必须是 JSON 对象。')
    }
    return parsed
  } catch (error) {
    if (error instanceof GatewayError) throw error
    throw new GatewayError(400, 'invalid_json', '请求体不是有效的 JSON。')
  }
}

function stripEmptySecrets(body) {
  const copy = { ...body }
  if (copy.apiKey === '') delete copy.apiKey
  if (copy.password === '') delete copy.password
  return copy
}

async function currentUcmClient() {
  const config = await loadConfig()
  if (config.type !== 'ucm' || !publicConfig(config).configured) {
    throw new GatewayError(409, 'not_configured', '尚未配置可用的 UCM 后端。请先在“后端连接”中填写地址与凭据并保存。')
  }
  return new UcmClient(config)
}

function localCertificateId(ucmId) {
  return `ucm-cert-${ucmId}`
}

function localCAId(ucmId) {
  return `ucm-ca-${ucmId}`
}

function toErrorResponse(error) {
  if (error instanceof ConfigError) return { status: 400, code: error.code ?? 'invalid_config', message: error.message }
  if (error instanceof GatewayError) return { status: error.status, code: error.code, message: error.message, details: error.details }
  if (error instanceof UcmError) {
    let status = 502
    if (error.code === 'invalid_input') status = 400
    else if (error.code === 'upstream_not_found') status = 404
    else if (error.code === 'upstream_conflict') status = 409
    else if (error.code === 'timeout') status = 504
    else if (error.code === 'password_change_required') status = 409
    else if (error.code === 'not_configured') status = 409
    else if (error.status === 400) status = 400
    return { status, code: error.code, message: error.message, details: error.details }
  }
  return { status: 500, code: 'internal_error', message: '服务端内部错误，请查看网关日志。' }
}

function approvalCheck(data, actionLabel) {
  if (data && (data.approval_required || data.pending_approval)) {
    throw new UcmError(`${actionLabel}已被 UCM 策略置为待审批，本工作台暂不支持审批流程。请在 UCM 控制台完成审批后重新同步。`, {
      code: 'upstream_conflict',
      status: 409,
    })
  }
  return data
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET'
  const pathname = url.pathname

  if (method === 'GET' && pathname === '/api/health') {
    const config = await loadConfig()
    sendJson(res, 200, {
      ok: true,
      service: SERVICE,
      version: VERSION,
      time: new Date().toISOString(),
      backend: { type: config.type, configured: publicConfig(config).configured },
    })
    return
  }

  if (pathname === '/api/backend/config' && method === 'GET') {
    const config = await loadConfig()
    sendJson(res, 200, { config: publicConfig(config) })
    return
  }

  if (pathname === '/api/backend/config' && method === 'PUT') {
    const body = stripEmptySecrets(await readJson(req))
    const current = await loadConfig()
    const next = validateConfig(body, current)
    const saved = await saveConfig(next)
    sendJson(res, 200, { config: publicConfig(saved) })
    return
  }

  if (pathname === '/api/backend/test' && method === 'POST') {
    const body = stripEmptySecrets(await readJson(req))
    const current = await loadConfig()
    const candidate = validateConfig(body, current)
    if (candidate.type !== 'ucm') {
      sendJson(res, 200, { ok: true, result: { ok: true, backendType: 'demo', message: '本地演示模式无需连接后端。' } })
      return
    }
    const result = await new UcmClient(candidate).testConnection()
    sendJson(res, 200, { ok: true, result })
    return
  }

  if (pathname === '/api/backend/snapshot' && method === 'GET') {
    const client = await currentUcmClient()
    const snapshot = await buildSnapshot(client)
    sendJson(res, 200, snapshot)
    return
  }

  if (pathname === '/api/backend/certificates' && method === 'POST') {
    const body = await readJson(req)
    const client = await currentUcmClient()
    const issued = approvalCheck(await client.issueCertificate(body), '签发证书')
    sendJson(res, 201, {
      data: {
        id: localCertificateId(issued.id),
        ucmId: issued.id,
        serial: issued.serial_number,
        notAfter: issued.valid_to,
        hasPrivateKey: Boolean(issued.has_private_key),
      },
    })
    return
  }

  let match = pathname.match(/^\/api\/backend\/certificates\/(\d+)\/(renew|revoke|verify)$/)
  if (match && method === 'POST') {
    const id = Number(match[1])
    const action = match[2]
    const client = await currentUcmClient()
    if (action === 'renew') {
      const body = await readJson(req)
      const renewed = approvalCheck(await client.renewCertificate(id, { validityDays: body.validityDays }), '续期证书')
      sendJson(res, 200, {
        data: {
          id: localCertificateId(renewed?.id ?? id),
          ucmId: renewed?.id ?? id,
          serial: renewed?.serial_number,
          notAfter: renewed?.valid_to,
        },
      })
      return
    }
    if (action === 'revoke') {
      const body = await readJson(req)
      const revoked = approvalCheck(await client.revokeCertificate(id, { reason: body.reason }), '吊销证书')
      sendJson(res, 200, { data: { id: localCertificateId(revoked?.id ?? id), ucmId: revoked?.id ?? id, revoked: true } })
      return
    }
    const verification = await verifyCertificateWithUcm(client, id)
    sendJson(res, 200, { data: verification })
    return
  }

  match = pathname.match(/^\/api\/backend\/certificates\/(\d+)\/export$/)
  if (match && method === 'GET') {
    const id = Number(match[1])
    const format = url.searchParams.get('format') || 'pem'
    const includeChain = ['1', 'true'].includes(String(url.searchParams.get('include_chain') || '').toLowerCase())
    const client = await currentUcmClient()
    const exported = await client.exportCertificate(id, { format, includeChain })
    const ext = format === 'der' ? 'der' : format === 'p7b' || format === 'pkcs7' ? 'p7b' : 'pem'
    const contentType =
      format === 'der'
        ? 'application/pkix-cert'
        : format === 'p7b' || format === 'pkcs7'
          ? 'application/x-pkcs7-certificates'
          : 'application/x-pem-file'
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': exported.body.length,
      'Content-Disposition': `attachment; filename="aegis-ucm-${id}.${ext}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(exported.body)
    return
  }

  if (pathname === '/api/backend/cas' && method === 'POST') {
    const body = await readJson(req)
    const client = await currentUcmClient()
    const created = approvalCheck(await client.createCA(body), '创建 CA')
    sendJson(res, 201, {
      data: {
        id: localCAId(created.id),
        ucmId: created.id,
        name: created.name ?? created.common_name,
        notAfter: created.valid_to,
        certId: `ucm-ca-cert-${created.id}`,
      },
    })
    return
  }

  match = pathname.match(/^\/api\/backend\/cas\/(\d+)\/crl\/regenerate$/)
  if (match && method === 'POST') {
    const id = Number(match[1])
    await readJson(req)
    const client = await currentUcmClient()
    const crl = await client.regenerateCRL(id)
    sendJson(res, 200, {
      data: {
        caId: localCAId(id),
        number: Number(crl.crl_number_text ?? crl.crl_number ?? 0) || 0,
        entries: Number(crl.revoked_count ?? 0),
        nextUpdateAt: crl.next_update,
        generatedAt: crl.this_update,
      },
    })
    return
  }

  throw new GatewayError(404, 'not_found', '未找到请求的 API 路由。')
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

function safeStaticPath(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const target = path.resolve(STATIC_DIR, relative)
  const root = path.resolve(STATIC_DIR)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null
  return target
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: { code: 'method_not_allowed', message: '不支持的请求方法。' } })
    return
  }
  const target = safeStaticPath(url.pathname)
  if (!target) {
    sendJson(res, 400, { error: { code: 'invalid_path', message: '无效的请求路径。' } })
    return
  }
  let file = target
  let stat = null
  try {
    stat = await fs.stat(file)
    if (stat.isDirectory()) {
      file = path.join(file, 'index.html')
      stat = await fs.stat(file)
    }
  } catch {
    stat = null
  }
  if (!stat) {
    const fallback = path.join(STATIC_DIR, 'index.html')
    try {
      stat = await fs.stat(fallback)
      file = fallback
    } catch {
      sendJson(res, 404, {
        error: {
          code: 'frontend_not_built',
          message: '前端尚未构建。开发时请访问 Vite（pnpm dev）；生产部署请先运行 pnpm run build 再启动网关。',
        },
      })
      return
    }
  }
  const ext = path.extname(file).toLowerCase()
  const headers = {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': stat.size,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const content = await fs.readFile(file)
  res.end(content)
}

const server = http.createServer(async (req, res) => {
  const started = Date.now()
  let url
  try {
    url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  } catch {
    sendJson(res, 400, { error: { code: 'invalid_url', message: '请求 URL 无效。' } })
    return
  }
  const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/')
  try {
    if (isApi) {
      await handleApi(req, res, url)
    } else {
      await serveStatic(req, res, url)
    }
  } catch (error) {
    const mapped = toErrorResponse(error)
    if (mapped.status >= 500) {
      console.error(`[gateway] ${req.method} ${url.pathname} 失败：${error.stack || error.message}`)
    }
    sendError(res, mapped.status, mapped.message, mapped.code, mapped.details)
  } finally {
    if (isApi) {
      console.log(`[gateway] ${req.method} ${url.pathname} -> ${res.statusCode} ${Date.now() - started}ms`)
    }
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Aegis PKI Gateway ${VERSION} 已启动：http://${HOST}:${PORT}`)
  loadConfig()
    .then((config) => {
      const info = publicConfig(config)
      console.log(
        `后端配置：${info.type === 'ucm' ? `UCM ${info.baseUrl}` : '本地演示模式'} · ${info.configured ? '凭据已保存' : '尚未配置凭据'}`,
      )
    })
    .catch((error) => console.warn('[gateway] 读取配置失败：', error.message))
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。请关闭占用进程，或通过 AEGIS_PORT 指定其他端口。`)
  } else {
    console.error('[gateway] 服务器错误：', error.message)
  }
  process.exitCode = 1
})

function shutdown(signal) {
  console.log(`\n[gateway] 收到 ${signal}，正在关闭…`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
