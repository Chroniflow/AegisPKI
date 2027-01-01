import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const OPENSSL = process.env.OPENSSL_BIN || 'openssl'
const PUBLIC_KEY_BEGIN = '-----BEGIN PUBLIC KEY-----'

const describeCache = new Map()
let opensslAvailable = true

function cacheKey(pem) {
  return createHash('sha256').update(pem).digest('hex')
}

function isMissingBinary(error) {
  return Boolean(error && (error.code === 'ENOENT' || error.errno === -2))
}

/**
 * 用本机 OpenSSL 生成 ASN.1 文本与公钥 PEM（仅用于展示真实证书）。
 * OpenSSL 不可用时返回空字符串，不阻断同步。
 * @param {string} pem
 * @returns {Promise<{asn1: string, publicKeyPem: string, available: boolean}>}
 */
export async function describeCertificate(pem) {
  if (!pem || !opensslAvailable) return { asn1: '', publicKeyPem: '', available: false }
  const key = cacheKey(pem)
 const cached = describeCache.get(key)
  if (cached) return cached
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-cert-'))
  try {
    const certFile = path.join(dir, 'cert.pem')
    await fs.writeFile(certFile, pem, { mode: 0o600 })
    const { stdout } = await run(OPENSSL, ['x509', '-in', certFile, '-noout', '-text', '-pubkey'], {
      timeout: 8000,
      maxBuffer: 2 * 1024 * 1024,
    })
    const markerIndex = stdout.indexOf(PUBLIC_KEY_BEGIN)
    const asn1 = (markerIndex >= 0 ? stdout.slice(0, markerIndex) : stdout).trim()
    const publicKeyPem = markerIndex >= 0 ? stdout.slice(markerIndex).trim() + '\n' : ''
    const result = { asn1, publicKeyPem, available: true }
    if (describeCache.size > 2000) describeCache.clear()
    describeCache.set(key, result)
    return result
  } catch (error) {
    if (isMissingBinary(error)) {
      opensslAvailable = false
      console.warn('[crypto] 未找到 openssl，ASN.1 文本与公钥展示将不可用。')
    } else {
      console.warn('[crypto] OpenSSL 解析证书失败：', String(error.message).split('\n')[0])
    }
    return { asn1: '', publicKeyPem: '', available: false }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

export function isOpenSslAvailable() {
  return opensslAvailable
}

/**
 * 使用 OpenSSL 验证证书链。
 * @param {{leafPem: string, untrustedPem?: string, rootPem: string}} input
 * @returns {Promise<{ok: boolean, detail: string, available: boolean}>}
 */
export async function verifyWithOpenSsl(input) {
  if (!opensslAvailable) return { ok: false, detail: '服务端未安装 OpenSSL，无法执行密码学验证。', available: false }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aegis-verify-'))
  try {
    const leafFile = path.join(dir, 'leaf.pem')
    const rootFile = path.join(dir, 'root.pem')
    const chainFile = path.join(dir, 'chain.pem')
    await fs.writeFile(leafFile, input.leafPem, { mode: 0o600 })
    await fs.writeFile(rootFile, input.rootPem, { mode: 0o600 })
    const args = ['verify', '-no-CApath', '-no-CAstore', '-CAfile', rootFile]
    const hasChain = Boolean(input.untrustedPem && input.untrustedPem.trim())
    if (hasChain) {
      await fs.writeFile(chainFile, input.untrustedPem, { mode: 0o600 })
      args.push('-untrusted', chainFile)
    }
    args.push(leafFile)
    const { stdout, stderr } = await run(OPENSSL, args, { timeout: 10000, maxBuffer: 1024 * 1024 })
    return { ok: true, detail: `${stdout}${stderr}`.trim(), available: true }
  } catch (error) {
    if (isMissingBinary(error)) {
      opensslAvailable = false
      return { ok: false, detail: '服务端未安装 OpenSSL，无法执行密码学验证。', available: false }
    }
    const output = `${error.stdout ?? ''}${error.stderr ?? error.message}`.trim()
    return { ok: false, detail: output.split('\n').slice(0, 4).join(' '), available: true }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
