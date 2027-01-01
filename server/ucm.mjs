import net from 'node:net'
import { TransportError, request } from './http.mjs'

export class UcmError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'UcmError'
    this.status = options.status ?? 0
    this.code = options.code ?? 'ucm_error'
    this.details = options.details
  }
}

export const REQUIRED_SCOPES = [
  'read:cas',
  'write:cas',
  'read:certificates',
  'write:certificates',
  'read:templates',
  'write:crl',
  'read:audit',
]

const REVOKE_REASONS = new Set([
  'unspecified',
  'keyCompromise',
  'cACompromise',
  'affiliationChanged',
  'superseded',
  'cessationOfOperation',
  'certificateHold',
  'privilegeWithdrawn',
  'aACompromise',
])

const EXPORT_FORMATS = new Map([
  ['pem', 'pem'],
  ['der', 'der'],
  ['p7b', 'pkcs7'],
  ['pkcs7', 'pkcs7'],
])

function hasScope(permissions, scope) {
  if (!Array.isArray(permissions)) return false
  if (permissions.includes('*') || permissions.includes(scope)) return true
  const [kind] = scope.split(':')
  return permissions.includes(`${kind}:*`)
}

function requiredScopeWarnings(permissions) {
  const missing = REQUIRED_SCOPES.filter((scope) => !hasScope(permissions, scope))
  if (missing.length === 0) return []
  return [
    `当前凭据缺少以下 UCM 权限：${missing.join('、')}。连接可读取部分数据，但签发、吊销、创建 CA 或 CRL 可能失败；请为 API Key 或账号授予这些权限。`,
  ]
}

function errorMessageFromBody(text, fallback) {
  try {
    const json = JSON.parse(text)
    return json?.message || json?.detail || json?.title || fallback
  } catch {
    return fallback
  }
}

function safeId(value, label) {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new UcmError(`${label}无效。`, { code: 'invalid_input', status: 400 })
  return id
}

function optionalText(value, label, maxLength) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new UcmError(`${label}必须是文本。`, { code: 'invalid_input', status: 400 })
  const text = value.trim()
  if (text.length > maxLength) throw new UcmError(`${label}不能超过 ${maxLength} 个字符。`, { code: 'invalid_input', status: 400 })
  return text
}

function normalizeSan(input) {
  const result = { dns: [], ip: [], email: [], uri: [], upn: [] }
  const values = Array.isArray(input) ? input : []
  for (const raw of values) {
    if (typeof raw !== 'string') continue
    let value = raw.trim()
    if (!value) continue
    let kind = ''
    const prefixed = value.match(/^(dns|ip|email|uri|upn):(.+)$/i)
    if (prefixed) {
      kind = prefixed[1].toLowerCase()
      value = prefixed[2].trim()
    }
    if (!kind) {
      if (value.includes('@') && !value.includes('://')) kind = 'email'
      else if (net.isIP(value)) kind = 'ip'
      else if (value.includes('://')) kind = 'uri'
      else kind = 'dns'
    }
    if (!value) continue
    result[kind].push(value)
  }
  return result
}

function keyChoiceForAlgorithm(algorithm, keySize) {
  if (algorithm === 'RSA') {
    const size = Number(keySize)
    return { key_type: 'rsa', key_size: [2048, 3072, 4096].includes(size) ? size : 2048 }
  }
  if (algorithm === 'ECDSA') {
    const size = Number(keySize)
    return { key_type: 'ec', key_size: [256, 384, 521].includes(size) ? size : 256 }
  }
  return null
}

export function buildIssueRequest(input) {
  const cn = optionalText(input.commonName, 'Common Name', 80)
  if (!cn) throw new UcmError('Common Name（CN）不能为空。', { code: 'invalid_input', status: 400 })
  const caId = safeId(input.caId, '签发 CA')
  const payload = { cn, ca_id: caId }
  const templateId = input.templateId === undefined || input.templateId === null || input.templateId === '' ? null : safeId(input.templateId, '证书模板')
  if (templateId) payload.template_id = templateId
  const validityDays = Number(input.validityDays)
  if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 3650) {
    throw new UcmError('有效期应为 1–3650 天的整数。', { code: 'invalid_input', status: 400 })
  }
  payload.validity_days = validityDays

  const organization = optionalText(input.organization, '组织', 120)
  const organizationalUnit = optionalText(input.organizationalUnit, '部门', 120)
  const country = optionalText(input.country, '国家/地区', 2)
  const state = optionalText(input.state, '省/州', 80)
  const locality = optionalText(input.locality, '城市', 80)
  if (organization) payload.organization = organization
  if (organizationalUnit) payload.organizational_unit = organizationalUnit
  if (country) payload.country = country
  if (state) payload.state = state
  if (locality) payload.locality = locality

  const san = normalizeSan(input.san)
  if (san.dns.length) payload.san_dns = san.dns
  if (san.ip.length) payload.san_ip = san.ip
  if (san.email.length) payload.san_email = san.email
  if (san.uri.length) payload.san_uri = san.uri
  if (san.upn.length) payload.san_upn = san.upn

  if (!templateId) {
    const key = keyChoiceForAlgorithm(input.keyAlgorithm, input.keySize)
    if (key) Object.assign(payload, key)
  }
  return payload
}

export function buildCreateCARequest(input) {
  const type = input.kind === 'intermediate' ? 'intermediate' : input.kind === 'root' ? 'root' : null
  if (!type) throw new UcmError('CA 类型必须是 root 或 intermediate。', { code: 'invalid_input', status: 400 })
  const commonName = optionalText(input.name, 'CA 名称', 80)
  if (!commonName) throw new UcmError('CA 名称不能为空。', { code: 'invalid_input', status: 400 })
  const organization = optionalText(input.organization, '组织', 120)
  const country = optionalText(input.country, '国家/地区', 2)
  const validityYears = Number(input.validityYears)
  if (!Number.isInteger(validityYears) || validityYears < 1 || validityYears > 30) {
    throw new UcmError('CA 有效期应为 1–30 年的整数。', { code: 'invalid_input', status: 400 })
  }
  const payload = { commonName, type, validityYears }
  if (organization) payload.organization = organization
  if (country) payload.country = country
  if (type === 'intermediate') payload.parentCAId = safeId(input.parentId, '父 CA')

  const algorithm = input.keyAlgorithm
  if (algorithm === 'RSA') {
    const size = Number(input.keySize)
    payload.keyAlgo = 'RSA'
    payload.keySize = [2048, 3072, 4096].includes(size) ? size : 2048
  } else if (algorithm === 'ECDSA') {
    const size = Number(input.keySize)
    payload.keyAlgo = 'ECDSA'
    payload.keySize = size === 384 ? 'secp384r1' : size === 521 ? 'secp521r1' : 'prime256v1'
  } else if (algorithm === 'Ed25519') {
    payload.keyAlgo = 'EdDSA'
    payload.keySize = 'Ed25519'
  } else {
    throw new UcmError('UCM 不支持的 CA 密钥算法。', { code: 'invalid_input', status: 400 })
  }
  return payload
}

export class UcmClient {
  /**
   * @param {Record<string, any>} config
   */
  constructor(config) {
    this.config = config
    this.baseUrl = String(config.baseUrl ?? '').replace(/\/$/, '')
    this.apiBase = `${this.baseUrl}/api/v2`
    this.timeoutMs = config.timeoutMs ?? 15000
    this.verifyTls = Boolean(config.verifyTls)
    this.authMode = config.authMode === 'password' ? 'password' : 'apiKey'
    this.cookieHeader = ''
    this.csrfToken = ''
    this.authenticating = null
  }

  buildUrl(base, pathname, query) {
    const url = new URL(`${base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`)
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue
        if (Array.isArray(value)) {
          for (const item of value) url.searchParams.append(key, String(item))
        } else {
          url.searchParams.set(key, String(value))
        }
      }
    }
    return url.toString()
  }

  async rawRequest(method, pathname, { query, body, base = this.apiBase, headers = {}, auth = true } = {}) {
    const url = this.buildUrl(base, pathname, query)
    const requestHeaders = { ...headers }
    if (auth) {
      if (this.authMode === 'apiKey') {
        requestHeaders['X-API-Key'] = String(this.config.apiKey ?? '')
      } else {
        await this.ensureSession()
        if (this.cookieHeader) requestHeaders.Cookie = this.cookieHeader
        if (this.csrfToken && method !== 'GET' && method !== 'HEAD') {
          requestHeaders['X-CSRF-Token'] = this.csrfToken
        }
      }
    }
    let payload
    if (body !== undefined) {
      payload = JSON.stringify(body)
      requestHeaders['Content-Type'] = 'application/json'
    }
    try {
      return await request(url, {
        method,
        headers: requestHeaders,
        body: payload,
        timeoutMs: this.timeoutMs,
        verifyTls: this.verifyTls,
      })
    } catch (error) {
      if (error instanceof TransportError) {
        throw new UcmError(error.message, { code: error.code, status: 0 })
      }
      throw error
    }
  }

  storeCookies(setCookie) {
    if (!setCookie) return
    const list = Array.isArray(setCookie) ? setCookie : [setCookie]
    const jar = new Map()
    for (const pair of this.cookieHeader.split(';')) {
      const trimmed = pair.trim()
      if (!trimmed) continue
      const index = trimmed.indexOf('=')
      if (index > 0) jar.set(trimmed.slice(0, index), trimmed.slice(index + 1))
    }
    for (const item of list) {
      const first = item.split(';')[0]
      const index = first.indexOf('=')
      if (index > 0) jar.set(first.slice(0, index).trim(), first.slice(index + 1).trim())
    }
    this.cookieHeader = Array.from(jar.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join('; ')
  }

  invalidateSession() {
    this.cookieHeader = ''
    this.csrfToken = ''
  }

  async ensureSession() {
    if (this.cookieHeader) return
    if (!this.authenticating) {
      this.authenticating = this.login().finally(() => {
        this.authenticating = null
      })
    }
    await this.authenticating
  }

  async login() {
    const username = String(this.config.username ?? '')
    const password = String(this.config.password ?? '')
    const response = await this.rawRequest('POST', '/auth/login/password', {
      body: { username, password },
      auth: false,
    })
    const text = response.body.toString('utf8')
    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    if (response.status < 200 || response.status >= 300) {
      let message = errorMessageFromBody(text, `UCM 登录失败（HTTP ${response.status}）。`)
      if (response.status === 401) message = 'UCM 用户名或密码错误，或账号已被临时锁定。'
      if (response.status === 403) message = 'UCM 拒绝了登录，请检查账号是否被禁用或是否需要双因素认证。'
      if (response.status === 429) message = 'UCM 登录尝试过于频繁，请稍后重试。'
      throw new UcmError(message, { code: 'upstream_auth', status: response.status })
    }
    const data = json?.data ?? json ?? {}
    if (data.force_password_change) {
      throw new UcmError(
        '该 UCM 账号必须先修改初始密码。请先登录 UCM 控制台完成修改，或改用 API Key 认证。',
        { code: 'password_change_required', status: 403 },
      )
    }
    if (data.requires_2fa) {
      throw new UcmError(
        '该 UCM 账号启用了双因素认证，网关当前不支持交互式 2FA。请改用具有所需权限的 API Key 认证。',
        { code: 'upstream_auth', status: 403 },
      )
    }
    this.storeCookies(response.headers['set-cookie'])
    this.csrfToken = data.csrf_token ?? ''
    if (!this.csrfToken) await this.refreshCsrf()
  }

  async refreshCsrf() {
    if (!this.cookieHeader) return
    const response = await this.rawRequest('GET', '/auth/verify', { auth: false, headers: { Cookie: this.cookieHeader } })
    if (response.status < 200 || response.status >= 300) return
    try {
      const json = JSON.parse(response.body.toString('utf8'))
      this.csrfToken = json?.data?.csrf_token ?? this.csrfToken
    } catch {
      // 保持现有 CSRF token。
    }
  }

  async api(method, pathname, options = {}) {
    const attempt = async (retry) => {
      const response = await this.rawRequest(method, pathname, options)
      const text = response.body.toString('utf8')
      let json = null
      try {
        json = text ? JSON.parse(text) : null
      } catch {
        json = null
      }
      if (response.status >= 200 && response.status < 300) {
        if (options.raw) return { status: response.status, headers: response.headers, body: response.body }
        if (json === null && text) {
          throw new UcmError('UCM 返回了无法解析的响应。', { code: 'invalid_response', status: response.status })
        }
        return json ?? {}
      }

      const csrfProblem =
        response.status === 403 &&
        (json?.type?.includes('csrf') || String(json?.message ?? '').toLowerCase().includes('csrf'))
      if (csrfProblem && this.authMode === 'password' && !retry) {
        this.csrfToken = ''
        await this.refreshCsrf()
        return attempt(true)
      }
      if (response.status === 401 && this.authMode === 'password' && !retry) {
        this.invalidateSession()
        await this.ensureSession()
        return attempt(true)
      }

      let message = json?.message || json?.detail || json?.title || `UCM 返回 HTTP ${response.status}`
      let code = 'upstream_error'
      if (response.status === 401) {
        code = 'upstream_auth'
        message = this.authMode === 'apiKey' ? 'UCM API Key 无效或已过期，请在后端连接中更新。' : 'UCM 会话已失效，请检查用户名和密码。'
      } else if (response.status === 403) {
        code = 'upstream_forbidden'
        message = `UCM 拒绝了该操作：${message}。请检查凭据的权限范围与 CA 授权。`
      } else if (response.status === 404) {
        code = 'upstream_not_found'
      } else if (response.status === 409) {
        code = 'upstream_conflict'
      } else if (response.status === 400 || response.status === 422) {
        code = 'invalid_input'
      } else if (response.status === 429) {
        code = 'upstream_rate_limited'
        message = 'UCM 请求过于频繁，请稍后重试。'
      } else if (response.status >= 500) {
        code = 'upstream_error'
        message = `UCM 内部错误：${message}`
      }
      throw new UcmError(message, { code, status: response.status, details: json?.details })
    }
    return attempt(false)
  }

  async health() {
    const candidates = [
      { base: this.apiBase, path: '/health' },
      { base: this.baseUrl, path: '/api/health' },
      { base: this.baseUrl, path: '/health' },
    ]
    let lastError = null
    for (const candidate of candidates) {
      try {
        const response = await this.rawRequest('GET', candidate.path, { base: candidate.base, auth: false })
        if (response.status >= 200 && response.status < 300) {
          const data = JSON.parse(response.body.toString('utf8'))
          if (data?.status === 'ok' || data?.service === 'ucm') return data
        }
      } catch (error) {
        lastError = error
        if (error instanceof UcmError && ['tls', 'unreachable', 'timeout', 'network', 'invalid_url'].includes(error.code)) {
          throw error
        }
      }
    }
    if (lastError instanceof Error) throw lastError
    throw new UcmError('无法访问 UCM 健康检查接口，请确认地址和端口指向 UCM 的 HTTPS 服务。', { code: 'unreachable' })
  }

  async verify() {
    const response = await this.api('GET', '/auth/verify')
    return response.data ?? response
  }

  async testConnection() {
    if (!this.baseUrl) throw new UcmError('尚未配置 UCM 地址。', { code: 'not_configured', status: 400 })
    const health = await this.health()
    const verify = await this.verify()
    if (verify.authenticated === false) {
      throw new UcmError('UCM 认证失败，请检查凭据。', { code: 'upstream_auth', status: 401 })
    }
    const permissions = Array.isArray(verify.permissions) ? verify.permissions : []
    const warnings = requiredScopeWarnings(permissions)
    if (!this.verifyTls) {
      warnings.push('当前已关闭 TLS 证书校验。仅建议用于本机自签名 UCM 或受控测试环境；生产环境应配置受信任证书并开启校验。')
    }
    if (this.authMode === 'password') {
      warnings.push('当前使用用户名/密码认证。密码仅保存在服务端配置文件中，建议改用权限最小化的 UCM API Key。')
    }
    if (health.safe_mode) warnings.push(`UCM 当前处于安全模式：${health.safe_mode_reason ?? '未知原因'}。`)
    return {
      ok: true,
      version: String(health.version ?? 'unknown'),
      service: health.service ?? 'ucm',
      fipsActive: Boolean(health.fips_active),
      baseUrl: this.baseUrl,
      authMode: this.authMode,
      user: verify.user ?? null,
      role: verify.role ?? null,
      authMethod: verify.auth_method ?? this.authMode,
      permissions,
      apiKey: verify.api_key ?? null,
      warnings,
    }
  }

  async listAll(pathname, { query = {}, maxItems = 5000, perPage = 100 } = {}) {
    const items = []
    let total = null
    let page = 1
    let truncated = false
    while (page <= 100) {
      const response = await this.api('GET', pathname, { query: { ...query, page, per_page: perPage } })
      const data = Array.isArray(response.data) ? response.data : []
      items.push(...data)
      if (typeof response.meta?.total === 'number') total = response.meta.total
      if (items.length >= maxItems) {
        truncated = total === null || total > maxItems
        break
      }
      if (data.length === 0) break
      if (total !== null && items.length >= total) break
      if (total === null && data.length < perPage) break
      page += 1
    }
    return { items: items.slice(0, maxItems), total: total ?? items.length, truncated }
  }

  async listCAs() {
    return (await this.listAll('/cas')).items
  }

  async getCADetail(id) {
    return (await this.api('GET', `/cas/${safeId(id, 'CA')}`)).data
  }

  async listCertificates() {
    return (await this.listAll('/certificates')).items
  }

  async getCertificateDetail(id) {
    return (await this.api('GET', `/certificates/${safeId(id, '证书')}`)).data
  }

  async listTemplates() {
    return (await this.listAll('/templates')).items
  }

  async getCRLs() {
    return (await this.api('GET', '/crl')).data ?? []
  }

  async listAudit(limit = 200) {
    return (await this.listAll('/audit/logs', { maxItems: limit })).items
  }

  async getOCSPStatus() {
    return (await this.api('GET', '/ocsp/status')).data ?? {}
  }

  async issueCertificate(input) {
    const payload = buildIssueRequest(input)
    return (await this.api('POST', '/certificates', { body: payload })).data
  }

  async renewCertificate(id, { validityDays } = {}) {
    const payload = {}
    if (validityDays !== undefined && validityDays !== null) {
      const days = Number(validityDays)
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        throw new UcmError('有效期应为 1–3650 天的整数。', { code: 'invalid_input', status: 400 })
      }
      payload.validity_days = days
    }
    payload.old_certificate = 'keep'
    return (await this.api('POST', `/certificates/${safeId(id, '证书')}/renew`, { body: payload })).data
  }

  async revokeCertificate(id, { reason } = {}) {
    if (!REVOKE_REASONS.has(reason)) {
      throw new UcmError('无效的吊销原因。', { code: 'invalid_input', status: 400 })
    }
    const payload = { reason, revoke_previous: false }
    return (await this.api('POST', `/certificates/${safeId(id, '证书')}/revoke`, { body: payload })).data
  }

  async exportCertificate(id, { format = 'pem', includeChain = false } = {}) {
    const ucmFormat = EXPORT_FORMATS.get(String(format))
    if (!ucmFormat) {
      throw new UcmError('UCM 模式仅支持导出 PEM、DER 与 PKCS#7；不支持从浏览器导出包含私钥的 PKCS#12。', {
        code: 'invalid_input',
        status: 400,
      })
    }
    const query = { format: ucmFormat }
    if (includeChain && (ucmFormat === 'pem' || ucmFormat === 'pkcs7')) query.include_chain = 'true'
    return this.api('GET', `/certificates/${safeId(id, '证书')}/export`, { query, raw: true })
  }

  /** 仅用于服务端内部验证时获取完整公开证书链（不导出私钥）。 */
  async exportChain(id) {
    return this.api('GET', `/certificates/${safeId(id, '证书')}/export`, {
      query: { format: 'pem', include_chain: 'true', include_root: 'true' },
      raw: true,
    })
  }

  async createCA(input) {
    const payload = buildCreateCARequest(input)
    return (await this.api('POST', '/cas', { body: payload })).data
  }

  async regenerateCRL(caId) {
    return (await this.api('POST', `/crl/${safeId(caId, 'CA')}/regenerate`, { body: {} })).data
  }
}

export { hasScope, requiredScopeWarnings }
