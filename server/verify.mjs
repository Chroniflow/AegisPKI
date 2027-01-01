import { isOpenSslAvailable, verifyWithOpenSsl } from './crypto.mjs'

const DAY_MS = 86_400_000

function parsePemBlocks(text) {
  return String(text).match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? []
}

function dateValue(value) {
  if (!value) return null
  const text = String(value)
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/.test(text)
    ? `${text.slice(0, 10)}T${text.slice(11, 19)}Z`
    : text
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * 面向 UCM 证书的真实校验：日期、OpenSSL 链验证、UCM 信任来源与吊销状态。
 * @param {import('./ucm.mjs').UcmClient} client
 * @param {number} certId
 */
export async function verifyCertificateWithUcm(client, certId) {
  const detail = await client.getCertificateDetail(certId)
  const now = Date.now()
  const checks = []
  const chainStatus = detail.chain_status ?? null

  let blocks = []
  let chainError = ''
  try {
    const chain = await client.exportChain(certId)
    blocks = parsePemBlocks(chain.body.toString('utf8'))
  } catch (error) {
    chainError = error.message
  }

  // 1. 有效期
  const notBefore = dateValue(detail.valid_from || detail.not_valid_before)
  const notAfter = dateValue(detail.valid_to || detail.not_valid_after)
  if (!notBefore || !notAfter) {
    checks.push({ id: 'validity', label: '检查有效期', status: 'warn', detail: 'UCM 未返回该证书的有效期，无法检查。' })
  } else if (detail.revoked) {
    checks.push({ id: 'validity', label: '检查有效期', status: 'pass', detail: `证书处于有效期内（${notBefore.toISOString().slice(0, 10)} 至 ${notAfter.toISOString().slice(0, 10)}）。` })
  } else if (now < notBefore.getTime()) {
    checks.push({ id: 'validity', label: '检查有效期', status: 'fail', detail: `证书尚未生效，生效时间为 ${notBefore.toISOString().slice(0, 10)}。` })
  } else if (now > notAfter.getTime()) {
    checks.push({ id: 'validity', label: '检查有效期', status: 'fail', detail: `证书已于 ${notAfter.toISOString().slice(0, 10)} 过期。` })
  } else {
    const days = Math.ceil((notAfter.getTime() - now) / DAY_MS)
    checks.push({
      id: 'validity',
      label: '检查有效期',
      status: days <= 30 ? 'warn' : 'pass',
      detail: days <= 30 ? `证书将在 ${days} 天后到期。` : `证书处于有效期内，将于 ${notAfter.toISOString().slice(0, 10)} 到期。`,
    })
  }

  // 2. 签名（OpenSSL 实际验证）
  if (!isOpenSslAvailable()) {
    checks.push({ id: 'signature', label: '检查签名', status: 'warn', detail: '服务端未安装 OpenSSL，无法执行密码学签名验证。' })
  } else if (chainError) {
    checks.push({ id: 'signature', label: '检查签名', status: 'warn', detail: `无法从 UCM 获取证书链：${chainError}` })
  } else if (blocks.length < 2) {
    checks.push({ id: 'signature', label: '检查签名', status: 'fail', detail: 'UCM 未返回完整的证书链，无法验证签名。' })
  } else {
    const leafPem = blocks[0]
    const rootPem = blocks[blocks.length - 1]
    const untrustedPem = blocks.slice(1, -1).join('\n')
    const verified = await verifyWithOpenSsl({ leafPem, untrustedPem, rootPem })
    if (verified.ok) {
      checks.push({ id: 'signature', label: '检查签名', status: 'pass', detail: `OpenSSL 验证通过（链长 ${blocks.length} 级）。${verified.detail}` })
    } else if (!verified.available) {
      checks.push({ id: 'signature', label: '检查签名', status: 'warn', detail: verified.detail })
    } else {
      checks.push({ id: 'signature', label: '检查签名', status: 'fail', detail: `OpenSSL 验证失败：${verified.detail}` })
    }
  }

  // 3. 信任锚
  const complete = chainStatus && (chainStatus.status === 'complete' || chainStatus.completeness === 'complete')
  const trustSource = chainStatus?.trust_source
  const anchorName = chainStatus?.trust_anchor || (blocks.length > 0 ? '链尾根证书' : '未知')
  if (complete && (trustSource === 'managed_ca' || trustSource === 'trust_store')) {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'pass',
      detail: `UCM 报告证书链完整，信任锚为「${anchorName}」（来源：${trustSource}）。`,
    })
  } else if (!chainStatus) {
    checks.push({ id: 'anchor', label: '检查信任锚', status: 'warn', detail: 'UCM 未返回链状态，无法确认信任锚。' })
  } else {
    checks.push({ id: 'anchor', label: '检查信任锚', status: 'warn', detail: `UCM 报告的链状态为「${chainStatus.status ?? chainStatus.completeness ?? '未知'}」，信任来源为「${trustSource ?? '未知'}」。` })
  }

  // 4. 吊销状态
  if (detail.revoked) {
    const at = dateValue(detail.revoked_at)
    checks.push({
      id: 'revocation',
      label: '检查吊销状态',
      status: 'fail',
      detail: `证书已于 ${at ? at.toISOString().slice(0, 10) : '未知时间'} 被 UCM 吊销（原因：${detail.revoke_reason ?? 'unspecified'}）。`,
    })
  } else if (chainStatus?.revoked_ca) {
    checks.push({ id: 'revocation', label: '检查吊销状态', status: 'fail', detail: '签发 CA 或其上级 CA 已被吊销。' })
  } else {
    checks.push({
      id: 'revocation',
      label: '检查吊销状态',
      status: 'pass',
      detail: 'UCM 记录该证书未被吊销；吊销状态以 UCM 发布的 CRL / OCSP 为准。',
    })
  }

  const overall = checks.some((item) => item.status === 'fail') ? 'fail' : checks.some((item) => item.status === 'warn') ? 'warn' : 'pass'
  return { certId: `ucm-cert-${certId}`, checkedAt: new Date(now).toISOString(), checks, overall }
}
