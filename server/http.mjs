import http from 'node:http'
import https from 'node:https'

export class TransportError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'TransportError'
    this.code = code
  }
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'ERR_SSL_WRONG_VERSION_NUMBER',
])

/**
 * 最小 HTTP(S) 客户端。使用 node:https 是为了能按配置关闭证书校验，同时不引入任何依赖。
 * @param {string} url
 * @param {{method?: string, headers?: Record<string,string>, body?: string|Buffer, timeoutMs?: number, verifyTls?: boolean}} options
 */
export function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      reject(new TransportError('后端地址无效。', 'invalid_url'))
      return
    }
    const transport = parsed.protocol === 'https:' ? https : parsed.protocol === 'http:' ? http : null
    if (!transport) {
      reject(new TransportError('后端地址必须使用 http:// 或 https://。', 'invalid_url'))
      return
    }
    const body = options.body === undefined ? null : Buffer.isBuffer(options.body) ? options.body : Buffer.from(options.body)
    const headers = { ...(options.headers ?? {}) }
    if (body) {
      headers['Content-Length'] = String(body.length)
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json'
    }
    headers.Accept = headers.Accept ?? 'application/json'
    headers['User-Agent'] = headers['User-Agent'] ?? 'Aegis-PKI-Gateway/0.2'

    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method ?? 'GET',
        headers,
        rejectUnauthorized: options.verifyTls !== false,
        servername: parsed.hostname,
      },
      (res) => {
        const chunks = []
        let size = 0
        res.on('data', (chunk) => {
          size += chunk.length
          if (size > 32 * 1024 * 1024) {
            req.destroy()
            finish(reject, new TransportError('UCM 响应过大，已中止。', 'response_too_large'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          finish(resolve, {
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        })
      },
    )

    req.setTimeout(options.timeoutMs ?? 15000, () => {
      req.destroy()
      finish(reject, new TransportError('连接 UCM 超时，请检查地址、端口和网络。', 'timeout'))
    })
    req.on('error', (error) => {
      if (error instanceof TransportError) {
        finish(reject, error)
        return
      }
      if (TLS_CODES.has(error.code)) {
        finish(
          reject,
          new TransportError(
            `TLS 证书校验失败（${error.code}）。如果 UCM 使用自签名证书，可在后端配置中关闭“校验 TLS 证书”，或在生产环境配置受信任证书。`,
            'tls',
          ),
        )
        return
      }
      if (error.code === 'ECONNREFUSED' || error.code === 'EHOSTUNREACH' || error.code === 'ENOTFOUND') {
        finish(reject, new TransportError(`无法连接 UCM（${error.code}），请检查地址和端口。`, 'unreachable'))
        return
      }
      finish(reject, new TransportError(`连接 UCM 失败：${error.message}`, 'network'))
    })
    if (body) req.write(body)
    req.end()
  })
}
