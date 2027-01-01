import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))

export const PROJECT_ROOT = path.resolve(SERVER_DIR, '..')
const DATA_DIR = process.env.AEGIS_DATA_DIR
  ? path.resolve(process.env.AEGIS_DATA_DIR)
  : path.join(SERVER_DIR, '.data')
const CONFIG_FILE = path.join(DATA_DIR, 'backend.json')

const DEFAULTS = {
  type: 'demo',
  displayName: '',
  baseUrl: '',
  httpUrl: '',
  authMode: 'apiKey',
  apiKey: '',
  username: '',
  password: '',
  verifyTls: false,
  timeoutMs: 15000,
}

const AUTH_MODES = new Set(['apiKey', 'password'])
const BACKEND_TYPES = new Set(['demo', 'ucm'])

let cache = null

export class ConfigError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConfigError'
    this.code = 'invalid_config'
  }
}

function normalizeBaseUrl(value, label, { required = false } = {}) {
  const raw = String(value ?? '').trim()
  if (!raw) {
    if (required) throw new ConfigError(`${label}不能为空。`)
    return ''
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new ConfigError(`${label}不是有效的 URL。`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigError(`${label}必须使用 https:// 或 http://。`)
  }
  if (url.username || url.password) {
    throw new ConfigError(`${label}不能包含用户名或密码，请使用认证配置。`)
  }
  url.hash = ''
  url.search = ''
  let pathname = url.pathname.replace(/\/+$/, '')
  pathname = pathname.replace(/\/api\/v2$/i, '')
  url.pathname = pathname || '/'
  return url.toString().replace(/\/$/, '')
}

function normalizeText(value, label, maxLength = 200) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new ConfigError(`${label}必须是文本。`)
  const text = value.trim()
  if (text.length > maxLength) throw new ConfigError(`${label}不能超过 ${maxLength} 个字符。`)
  return text
}

function normalizeSecret(value) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new ConfigError('认证密钥必须是文本。')
  return value
}

export function validateConfig(input, previous = DEFAULTS) {
  const merged = { ...DEFAULTS, ...previous }
  const type = input.type === undefined ? merged.type : input.type
  if (!BACKEND_TYPES.has(type)) throw new ConfigError('不支持的后端类型。')

  const authMode = input.authMode === undefined ? merged.authMode : input.authMode
  if (!AUTH_MODES.has(authMode)) throw new ConfigError('不支持的认证方式。')

  const timeoutMs = input.timeoutMs === undefined ? merged.timeoutMs : Number(input.timeoutMs)
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new ConfigError('请求超时应在 1000–120000 毫秒之间。')
  }

  const verifyTls = input.verifyTls === undefined ? Boolean(merged.verifyTls) : input.verifyTls
  if (typeof verifyTls !== 'boolean') throw new ConfigError('TLS 校验选项必须是布尔值。')

  const apiKey = normalizeSecret(input.apiKey)
  const password = normalizeSecret(input.password)
  const next = {
    type,
    displayName:
      input.displayName === undefined
        ? normalizeText(merged.displayName, '显示名称', 60)
        : normalizeText(input.displayName, '显示名称', 60),
    baseUrl:
      input.baseUrl === undefined
        ? normalizeBaseUrl(merged.baseUrl, 'UCM 地址')
        : normalizeBaseUrl(input.baseUrl, 'UCM 地址', { required: type === 'ucm' }),
    httpUrl:
      input.httpUrl === undefined
        ? normalizeBaseUrl(merged.httpUrl, 'HTTP 协议地址')
        : normalizeBaseUrl(input.httpUrl, 'HTTP 协议地址'),
    authMode,
    apiKey: apiKey === undefined ? merged.apiKey : apiKey,
    username:
      input.username === undefined ? normalizeText(merged.username, '用户名', 120) : normalizeText(input.username, '用户名', 120),
    password: password === undefined ? merged.password : password,
    verifyTls,
    timeoutMs,
  }

  if (next.type === 'ucm') {
    if (!next.baseUrl) throw new ConfigError('UCM 地址不能为空。')
    if (next.authMode === 'apiKey' && !next.apiKey.trim()) {
      throw new ConfigError('请填写 UCM API Key，或在 UCM 控制台创建一个具有签发与吊销权限的 API Key。')
    }
    if (next.authMode === 'password' && (!next.username || !next.password)) {
      throw new ConfigError('用户名和密码认证需要同时填写用户名与密码。')
    }
  }
  return next
}

export async function loadConfig() {
  if (cache) return cache
  let stored = {}
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf8')
    stored = JSON.parse(raw)
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      console.warn('[config] 无法读取后端配置，使用默认值：', error.message)
    }
  }
  cache = { ...DEFAULTS, ...stored }
  return cache
}

export async function saveConfig(next) {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
  const tmp = `${CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
  await fs.rename(tmp, CONFIG_FILE)
  try {
    await fs.chmod(CONFIG_FILE, 0o600)
  } catch {
    // 某些文件系统不支持 chmod；配置仍写入成功。
  }
  cache = next
  return next
}

export function publicConfig(config) {
  return {
    type: config.type,
    displayName: config.displayName ?? '',
    baseUrl: config.baseUrl ?? '',
    httpUrl: config.httpUrl ?? '',
    authMode: config.authMode ?? 'apiKey',
    username: config.username ?? '',
    verifyTls: Boolean(config.verifyTls),
    timeoutMs: config.timeoutMs ?? 15000,
    apiKeyConfigured: Boolean(config.apiKey),
    passwordConfigured: Boolean(config.password),
    configured:
      config.type === 'ucm' &&
      Boolean(config.baseUrl) &&
      (config.authMode === 'password' ? Boolean(config.username && config.password) : Boolean(config.apiKey)),
  }
}

export { CONFIG_FILE, DATA_DIR }
