import { describeCertificate, isOpenSslAvailable } from './crypto.mjs'

const DAY_MS = 86_400_000
const DEFAULT_TRUST_SETTINGS = {
  ssl: 'system',
  smime: 'system',
  codeSigning: 'system',
  clientAuth: 'system',
  custom: 'system',
}

const KEY_USAGE_LABELS = {
  digitalSignature: '数字签名',
  nonRepudiation: '不可否认',
  contentCommitment: '不可否认',
  keyEncipherment: '密钥加密',
  dataEncipherment: '数据加密',
  keyAgreement: '密钥协商',
  keyCertSign: '证书签名',
  cRLSign: 'CRL 签名',
  encipherOnly: '仅加密',
  decipherOnly: '仅解密',
}

const REVOCATION_LABELS = {
  unspecified: '未指定',
  keyCompromise: '密钥泄露',
  cACompromise: 'CA 泄露',
  affiliationChanged: '归属变更',
  superseded: '证书已被替代',
  cessationOfOperation: '停止使用',
  certificateHold: '暂停使用',
  privilegeWithdrawn: '权限撤销',
  aACompromise: 'AA 泄露',
}

const TEMPLATE_TYPE_LABELS = {
  web_server: 'TLS 服务器',
  vpn_server: 'VPN 服务器',
  vpn_client: 'VPN 客户端',
  client_auth: 'TLS 客户端',
  email: 'S/MIME',
  code_signing: '代码签名',
  smartcard_logon: '智能卡登录',
  ocsp_signing: 'OCSP 响应',
}

const TEMPLATE_CATEGORIES = {
  web_server: 'tls-server',
  vpn_server: 'tls-server',
  vpn_client: 'tls-client',
  client_auth: 'tls-client',
  smartcard_logon: 'tls-client',
  email: 'smime',
  code_signing: 'code-signing',
}

const EXTENSION_META = {
  basic_constraints: { oid: '2.5.29.19', name: 'Basic Constraints' },
  key_usage: { oid: '2.5.29.15', name: 'Key Usage' },
  extended_key_usage: { oid: '2.5.29.37', name: 'Extended Key Usage' },
  subject_alt_names: { oid: '2.5.29.17', name: 'Subject Alternative Name' },
  authority_key_identifier: { oid: '2.5.29.35', name: 'Authority Key Identifier' },
  subject_key_identifier: { oid: '2.5.29.14', name: 'Subject Key Identifier' },
  certificate_policies: { oid: '2.5.29.32', name: 'Certificate Policies' },
  crl_distribution_points: { oid: '2.5.29.31', name: 'CRL Distribution Points' },
  authority_information_access: { oid: '1.3.6.1.5.5.7.1.1', name: 'Authority Information Access' },
  name_constraints: { oid: '2.5.29.30', name: 'Name Constraints' },
  policy_constraints: { oid: '2.5.29.36', name: 'Policy Constraints' },
  inhibit_any_policy: { oid: '2.5.29.54', name: 'Inhibit Any Policy' },
  ct_scts: { oid: '1.3.6.1.4.1.11129.2.4.2', name: 'CT Signed Certificate Timestamps' },
}

const AUDIT_CATEGORY_BY_RESOURCE = {
  certificate: 'certificate',
  csr: 'certificate',
  ca: 'ca',
  crl: 'crl',
  template: 'template',
  key: 'key',
  hsm: 'key',
  acme: 'automation',
  import: 'import',
  trust_store: 'trust',
}

const AUDIT_ACTION_LABELS = {
  certificate_created: '签发证书',
  certificate_renewed: '续期证书',
  certificate_revoked: '吊销证书',
  certificate_deleted: '删除证书',
  certificate_exported: '导出证书',
  certificate_imported: '导入证书',
  certificate_renewed_via_auto: '自动续期',
  ca_created: '创建 CA',
  create_ca: '创建 CA',
  ca_deleted: '删除 CA',
  ca_revoked: '吊销 CA',
  generate_crl: '生成 CRL',
  crl_regenerate: '重新生成 CRL',
  template_created: '创建模板',
  template_updated: '更新模板',
  template_deleted: '删除模板',
  login_success: '登录',
  login_failed: '登录失败',
  logout: '退出登录',
  settings_updated: '更新设置',
  user_created: '创建用户',
  user_updated: '更新用户',
  key_exported: '导出密钥',
}

function toIso(value, fallback = new Date().toISOString()) {
  if (!value) return fallback
  if (typeof value === 'number') {
    const asNumber = new Date(value)
    return Number.isNaN(asNumber.getTime()) ? fallback : asNumber.toISOString()
  }
  const text = String(value)
  const withT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/.test(text) ? `${text.slice(0, 10)}T${text.slice(11, 19)}Z` : text
  const date = new Date(withT)
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString()
}

function numberOr(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function mapKeyAlgorithm(source) {
  const descriptor = String(source.key_type || source.keyType || '').trim()
  const raw = String(source.key_algorithm || source.keyAlgo || source.key_algo || descriptor || '')
  const upper = raw.toUpperCase()
  const descriptorUpper = descriptor.toUpperCase()

  if (upper === 'RSA' || descriptorUpper.startsWith('RSA')) {
    const typeSize = Number((descriptorUpper.match(/RSA[\s-]*(\d+)/) || [])[1])
    const keySize = numberOr(source.key_size || source.keySize || typeSize, 2048)
    return { algorithm: 'RSA', keySize: keySize || 2048 }
  }
  if (upper === 'EC' || upper === 'ECDSA' || /^EC\b|ECDSA/.test(descriptorUpper)) {
    let keySize = 256
    if (/384/.test(descriptorUpper) || /384/.test(upper)) keySize = 384
    if (/521/.test(descriptorUpper) || /521/.test(upper)) keySize = 521
    if (/256/.test(descriptorUpper) || /256/.test(upper)) keySize = 256
    const numeric = numberOr(source.key_size || source.keySize, 0)
    if (numeric >= 256) keySize = numeric
    return { algorithm: 'ECDSA', keySize }
  }
  if (/ED25519/.test(upper) || /ED25519/.test(descriptorUpper)) return { algorithm: 'Ed25519', keySize: 256 }
  if (/ED448/.test(upper) || /ED448/.test(descriptorUpper)) return { algorithm: 'Ed448', keySize: 456 }
  if (/ML-DSA/.test(upper) || /ML-DSA/.test(descriptorUpper)) {
    const size = Number((`${upper} ${descriptorUpper}`.match(/ML-DSA[\s-]*(44|65|87)/) || [])[1] || source.key_size || 65)
    return { algorithm: 'ML-DSA', keySize: [44, 65, 87].includes(size) ? size : 65 }
  }
  return { algorithm: 'Other', keySize: numberOr(source.key_size || source.keySize, 0) }
}

function keyUsageList(detail) {
  const usages = detail?.extensions?.key_usage?.usages
  if (Array.isArray(usages)) return usages.filter((item) => typeof item === 'string')
  if (usages && typeof usages === 'object') return Object.keys(usages).filter((key) => usages[key])
  return []
}

function ekuList(detail) {
  const usages = detail?.extensions?.extended_key_usage?.usages
  if (!Array.isArray(usages)) return []
  return usages.map((item) => (typeof item === 'string' ? item : item?.name)).filter(Boolean)
}

function basicConstraints(detail) {
  const value = detail?.extensions?.basic_constraints
  if (!value || typeof value !== 'object') return { ca: false, critical: false }
  const result = { ca: Boolean(value.ca), critical: Boolean(value.critical) }
  if (value.path_length !== undefined && value.path_length !== null) result.pathLen = Number(value.path_length)
  return result
}

function formatExtensionValue(key, value) {
  if (value === null || value === undefined) return '—'
  switch (key) {
    case 'basic_constraints': {
      const ca = value.ca ? 'CA:TRUE' : 'CA:FALSE'
      const pathLen = value.path_length === null || value.path_length === undefined ? '' : `, pathlen:${value.path_length}`
      return `${ca}${pathLen}`
    }
    case 'key_usage': {
      const usages = Array.isArray(value.usages) ? value.usages : []
      return usages.map((item) => `${item}（${KEY_USAGE_LABELS[item] ?? item}）`).join('、') || '—'
    }
    case 'extended_key_usage': {
      const usages = Array.isArray(value.usages) ? value.usages : []
      if (usages.length === 0) return '—'
      return usages
        .map((item) => {
          if (typeof item === 'string') return item
          return `${item.name ?? item.oid ?? '未知用途'}${item.oid ? ` (${item.oid})` : ''}`
        })
        .join('、')
    }
    case 'subject_alt_names': {
      const entries = Array.isArray(value.entries) ? value.entries : []
      return entries.map((entry) => `${entry.type}:${entry.value}`).join('、') || '—'
    }
    case 'authority_key_identifier': {
      return `${value.key_id ? `keyid:${value.key_id}` : ''}${value.issuer ? ` issuer:${value.issuer}` : ''}${value.serial ? ` serial:${value.serial}` : ''}`.trim() || '—'
    }
    case 'subject_key_identifier':
      return String(value.value ?? '—')
    default:
      return typeof value === 'string' ? value : JSON.stringify(value)
  }
}

function extensionList(detail) {
  const extensions = detail?.extensions
  if (!extensions || typeof extensions !== 'object') return []
  const result = []
  for (const [key, value] of Object.entries(extensions)) {
    if (value === null || value === undefined) continue
    const meta = EXTENSION_META[key]
    result.push({
      oid: value.oid ?? meta?.oid ?? '',
      name: meta?.name ?? key,
      critical: Boolean(value.critical),
      value: formatExtensionValue(key, value),
    })
  }
  return result
}

function asArray(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed
      } catch {
        // UCM 某些版本把 SAN 数组存成类似 JSON 的字符串；解析失败时按单个值处理。
      }
    }
    return [trimmed]
  }
  return []
}

function sanList(detail) {
  const result = []
  for (const value of asArray(detail.san_dns)) if (value) result.push(String(value))
  for (const value of asArray(detail.san_ip)) if (value) result.push(String(value))
  for (const value of asArray(detail.san_email)) if (value) result.push(`email:${value}`)
  for (const value of asArray(detail.san_uri)) if (value) result.push(`uri:${value}`)
  for (const value of asArray(detail.san_upn)) if (value) result.push(`upn:${value}`)
  return Array.from(new Set(result))
}

function trustSettingsFor() {
  return { ...DEFAULT_TRUST_SETTINGS }
}

function remoteTrust(detail) {
  const status = detail?.chain_status
  if (!status) return 'unknown'
  const complete = status.status === 'complete' || status.completeness === 'complete'
  const source = status.trust_source
  if (complete && (source === 'managed_ca' || source === 'trust_store')) return 'trusted'
  return 'unknown'
}

function defaultCAState() {
  return {
    crl: { number: 0, lastGeneratedAt: '', nextUpdateAt: '', distributionPoint: '' },
    ocsp: { enabled: false, url: '', status: 'disabled', requests24h: 0 },
  }
}

function extractSanLabels(detail) {
  return sanList(detail)
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let index = 0
  async function next() {
    while (true) {
      const current = index
      index += 1
      if (current >= items.length) return
      results[current] = await worker(items[current], current)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()))
  return results
}

function auditActionLabel(action) {
  return AUDIT_ACTION_LABELS[action] ?? action
}

/**
 * 拉取 UCM 的公开数据并转换为 Aegis 的 AppData。
 * 该过程不读取、不导出私钥；has_private_key 仅映射为元数据。
 * @param {import('./ucm.mjs').UcmClient} client
 */
export async function buildSnapshot(client) {
  const now = Date.now()
  const warnings = []
  const [connection, caPage, certPage, templatePage, crlResponse, auditPage] = await Promise.all([
    client.testConnection(),
    client.listAll('/cas', { maxItems: 1000 }),
    client.listAll('/certificates', { maxItems: 2000 }),
    client.listAll('/templates', { maxItems: 500 }),
    client.getCRLs(),
    client.listAll('/audit/logs', { maxItems: 200 }),
  ])
  if (caPage.truncated) warnings.push('CA 数量超过 1000，快照已截断。')
  if (certPage.truncated) warnings.push('证书数量超过 2000，快照已截断。')
  if (auditPage.total > auditPage.items.length) warnings.push(`仅同步最近 ${auditPage.items.length} 条 UCM 审计记录。`)

  const caDetails = await mapLimit(caPage.items, 4, async (ca) => {
    try {
      return await client.getCADetail(ca.id)
    } catch (error) {
      warnings.push(`读取 CA「${ca.name ?? ca.id}」详情失败，已使用列表字段：${error.message}`)
      return ca
    }
  })

  const certDetails = await mapLimit(certPage.items, 5, async (cert) => {
    try {
      return await client.getCertificateDetail(cert.id)
    } catch (error) {
      warnings.push(`读取证书「${cert.descr ?? cert.common_name ?? cert.id}」详情失败，已使用列表字段：${error.message}`)
      return cert
    }
  })

  const crlByCa = new Map()
  for (const crl of crlResponse ?? []) {
    if (!crl || crl.is_delta) continue
    const caId = Number(crl.ca_id)
    const previous = crlByCa.get(caId)
    const currentStamp = new Date(crl.this_update || crl.created_at || 0).getTime()
    const previousStamp = previous ? new Date(previous.this_update || previous.created_at || 0).getTime() : -1
    if (!previous || currentStamp >= previousStamp) crlByCa.set(caId, crl)
  }

  const caByRefid = new Map()
  const caByUcumId = new Map()
  const caByName = new Map()
  for (const ca of caDetails) {
    caByUcumId.set(Number(ca.id), ca)
    if (ca.refid) caByRefid.set(String(ca.refid), ca)
    const name = ca.name || ca.common_name || ca.descr
    if (name) caByName.set(String(name), ca)
  }

  const descriptors = await mapLimit(
    [
      ...caDetails.map((ca) => ({ key: `ca:${ca.id}`, pem: ca.pem })),
      ...certDetails.map((cert) => ({ key: `cert:${cert.id}`, pem: cert.pem })),
    ],
    4,
    async (item) => {
      if (!item.pem) return { key: item.key, asn1: '', publicKeyPem: '', available: false }
      const described = await describeCertificate(item.pem)
      return { key: item.key, ...described }
    },
  )
  const descriptorByKey = new Map(descriptors.map((item) => [item.key, item]))
  if (!isOpenSslAvailable()) warnings.push('服务端未安装 OpenSSL：ASN.1 文本与公钥 PEM 预览不可用，其他功能不受影响。')

  const caRows = caDetails.map((ca) => {
    const localId = `ucm-ca-${ca.id}`
    const certId = `ucm-ca-cert-${ca.id}`
    const key = mapKeyAlgorithm(ca)
    const notBefore = toIso(ca.valid_from || ca.validFrom || ca.issued, new Date(now).toISOString())
    const notAfter = toIso(ca.valid_to || ca.validTo || ca.expiry, new Date(now + 365 * DAY_MS).toISOString())
    const hasPrivateKey = ca.has_private_key !== false
    const managed = ca.type !== 'external' && hasPrivateKey
    const crl = crlByCa.get(Number(ca.id))
    const base = defaultCAState()
    const crlState = crl
      ? {
          number: Number(crl.crl_number_text ?? crl.crl_number ?? 0) || 0,
          lastGeneratedAt: toIso(crl.this_update || crl.created_at, ''),
          nextUpdateAt: toIso(crl.next_update || crl.next_publish, ''),
          distributionPoint: ca.cdp_url || (Array.isArray(ca.cdp_urls) ? ca.cdp_urls[0] : '') || '',
        }
      : base.crl
    const ocspEnabled = Boolean(ca.ocsp_enabled)
    const ocspUrl = ca.ocsp_url || (Array.isArray(ca.ocsp_urls) ? ca.ocsp_urls[0] : '') || ''
    const descriptor = descriptorByKey.get(`ca:${ca.id}`) ?? { asn1: '', publicKeyPem: '' }
    const keyId = hasPrivateKey ? `ucm-key-ca-${ca.id}` : undefined
    const notAfterMs = new Date(notAfter).getTime()
    const remainingDays = Number.isFinite(notAfterMs) ? Math.max(1, Math.floor((notAfterMs - now) / DAY_MS)) : 3650
    return {
      ca: {
        id: localId,
        backendRef: String(ca.id),
        name: ca.name || ca.common_name || ca.descr || `UCM CA ${ca.id}`,
        kind: ca.is_root || ca.type === 'root' ? 'root' : 'intermediate',
        managed,
        external: !managed,
        parentId: ca.parent_id ? `ucm-ca-${ca.parent_id}` : undefined,
        certId,
        description: ca.description || ca.descr || '',
        organization: ca.organization || ca.org || '',
        country: ca.country || '',
        notBefore,
        notAfter,
        keyAlgorithm: key.algorithm,
        keySize: key.keySize,
        keyId,
        privateKeyState: hasPrivateKey ? 'present' : 'external',
        keyStorage: hasPrivateKey ? (ca.uses_hsm ? 'UCM HSM' : 'UCM 服务器密钥库') : 'UCM 外部 CA',
        keyProtection: hasPrivateKey ? (ca.uses_hsm ? 'HSM · UCM 托管' : 'UCM 托管（服务端密钥库）') : '私钥由外部签发者持有',
        pathLen: ca.path_length === null || ca.path_length === undefined ? 5 : Number(ca.path_length),
        maxValidityDays: Math.min(3650, remainingDays),
        crl: crlState,
        ocsp: {
          enabled: ocspEnabled,
          url: ocspUrl,
          lastCheckedAt: undefined,
          status: ocspEnabled ? 'ok' : 'disabled',
          requests24h: 0,
        },
        createdAt: toIso(ca.created_at || ca.valid_from, notBefore),
        retired: Boolean(ca.revoked),
        retiredAt: ca.revoked_at ? toIso(ca.revoked_at) : undefined,
        offline: Boolean(ca.offline),
      },
      detail: ca,
      descriptor,
      managed,
    }
  })

  const caByLocalId = new Map(caRows.map((row) => [row.ca.id, row]))

  function caAncestorCertIds(ucmCaId) {
    const result = []
    const seen = new Set()
    let current = caByUcumId.get(Number(ucmCaId))
    while (current) {
      const local = `ucm-ca-${current.id}`
      if (seen.has(local)) break
      seen.add(local)
      result.unshift(`ucm-ca-cert-${current.id}`)
      if (!current.parent_id) break
      current = caByUcumId.get(Number(current.parent_id))
    }
    return result
  }

  function topCaLocalId(ucmCaId) {
    let current = caByUcumId.get(Number(ucmCaId))
    const seen = new Set()
    while (current && current.parent_id) {
      const parent = caByUcumId.get(Number(current.parent_id))
      if (!parent || seen.has(parent.id)) break
      seen.add(parent.id)
      current = parent
    }
    return current ? `ucm-ca-${current.id}` : undefined
  }

  const templates = templatePage.items.map((template) => {
    const key = mapKeyAlgorithm(template)
    const ext = template.extensions_template ?? {}
    const allowedCaIds = caRows
      .filter((row) => row.managed && row.ca.kind === 'intermediate')
      .map((row) => row.ca.id)
    return {
      id: `ucm-tpl-${template.id}`,
      backendRef: String(template.id),
      name: template.name || `UCM 模板 ${template.id}`,
      description: template.description || '',
      category: TEMPLATE_CATEGORIES[template.template_type] ?? 'custom',
      keyUsage: Array.isArray(ext.key_usage) ? ext.key_usage : [],
      eku: Array.isArray(ext.extended_key_usage) ? ext.extended_key_usage : [],
      defaultValidityDays: numberOr(template.validity_days, 365) || 365,
      keyAlgorithm: key.algorithm,
      keySize: key.keySize,
      allowedCaIds,
      enabled: template.is_active !== false,
      builtin: Boolean(template.is_system),
      templateType: template.template_type,
    }
  })
  const templateByUcumId = new Map(templatePage.items.map((template) => [Number(template.id), template]))
  const templateLocalByUcumId = new Map(templates.map((template) => [Number(template.backendRef), template]))

  function findIssuingCA(detail) {
    if (detail.caref && caByRefid.has(String(detail.caref))) return caByRefid.get(String(detail.caref))
    if (detail.issuer_name && caByName.has(String(detail.issuer_name))) return caByName.get(String(detail.issuer_name))
    if (detail.issuer) {
      for (const [name, ca] of caByName.entries()) {
        if (detail.issuer.endsWith(`CN=${name}`) || detail.issuer.includes(name)) return ca
      }
    }
    return undefined
  }

  const caCertificates = caRows.map((row) => {
    const ca = row.detail
    const notBefore = toIso(ca.valid_from, new Date(now).toISOString())
    const notAfter = toIso(ca.valid_to, new Date(now + 365 * DAY_MS).toISOString())
    const trust = row.managed ? 'trusted' : 'unknown'
    const rootCaId = ca.parent_id ? topCaLocalId(ca.id) : `ucm-ca-${ca.id}`
    const serial = String(ca.serial_number ?? ca.serial ?? ca.id)
    return {
      id: `ucm-ca-cert-${ca.id}`,
      backendRef: String(ca.id),
      name: row.ca.name,
      type: row.ca.kind === 'root' ? '根 CA' : '中间 CA',
      certKind: row.ca.kind,
      caCategory: row.ca.kind,
      subject: ca.subject || caNameSubject(ca),
      subjectCN: ca.common_name || row.ca.name,
      issuer: ca.issuer || ca.subject || '',
      serial,
      notBefore,
      notAfter,
      trustBase: trust,
      trust,
      keychain: row.ca.kind === 'root' ? '系统根证书' : '系统',
      keyAlgorithm: row.ca.keyAlgorithm,
      keySize: row.ca.keySize,
      signatureAlgorithm: String(ca.signature_algorithm || ca.hash_algorithm || ''),
      publicKeyAlgorithm: String(ca.key_type || ca.key_algorithm || ''),
      privateKey: row.managed ? 'present' : 'external',
      keyId: row.ca.keyId,
      san: [],
      basicConstraints: basicConstraints(ca),
      keyUsage: keyUsageList(ca),
      eku: ekuList(ca),
      extensions: extensionList(ca),
      fingerprintSha256: String(ca.thumbprint_sha256 || ca.fingerprint || ''),
      fingerprintSha1: String(ca.thumbprint_sha1 || ''),
      pem: ca.pem || '',
      asn1: row.descriptor.asn1 || '',
      trustSettings: trustSettingsFor(),
      trustSource: '系统策略',
      trustHistory: [],
      caId: row.ca.id,
      rootCaId,
      chainIds: caAncestorCertIds(ca.id),
      createdAt: toIso(ca.created_at || ca.valid_from, notBefore),
    }
  })

  function caNameSubject(ca) {
    return [ca.country ? `C=${ca.country}` : '', ca.organization ? `O=${ca.organization}` : '', ca.common_name ? `CN=${ca.common_name}` : '']
      .filter(Boolean)
      .join(', ')
  }

  const leafCertificates = certDetails.map((cert) => {
    const template = cert.template_id !== undefined && cert.template_id !== null ? templateLocalByUcumId.get(Number(cert.template_id)) : undefined
    const templateType = cert.template_id !== undefined && cert.template_id !== null ? templateByUcumId.get(Number(cert.template_id))?.template_type : undefined
    const issuingCA = findIssuingCA(cert)
    const localCaId = issuingCA ? `ucm-ca-${issuingCA.id}` : undefined
    const key = mapKeyAlgorithm(cert)
    const notBefore = toIso(cert.valid_from || cert.not_valid_before, new Date(now).toISOString())
    const notAfter = toIso(cert.valid_to || cert.not_valid_after, new Date(now + 365 * DAY_MS).toISOString())
    const trust = cert.revoked ? 'unknown' : remoteTrust(cert)
    const descriptor = descriptorByKey.get(`cert:${cert.id}`) ?? { asn1: '', publicKeyPem: '' }
    const chain = issuingCA ? [...caAncestorCertIds(issuingCA.id), `ucm-cert-${cert.id}`] : [`ucm-cert-${cert.id}`]
    const revoked = cert.revoked
      ? {
          at: toIso(cert.revoked_at, notAfter),
          reasonCode: cert.revoke_reason || 'unspecified',
          reasonLabel: REVOCATION_LABELS[cert.revoke_reason] ?? cert.revoke_reason ?? '未指定',
          by: 'UCM',
          note: undefined,
          published: cert.revocation_published !== false,
        }
      : undefined
    return {
      id: `ucm-cert-${cert.id}`,
      backendRef: String(cert.id),
      name: cert.descr || cert.common_name || cert.cn || `证书 ${cert.id}`,
      type: TEMPLATE_TYPE_LABELS[templateType] ?? TEMPLATE_TYPE_LABELS[cert.cert_type] ?? '证书',
      certKind: 'leaf',
      caCategory: 'internal',
      subject: cert.subject || '',
      subjectCN: cert.cn || cert.common_name || '',
      issuer: cert.issuer || '',
      serial: String(cert.serial_number ?? cert.id),
      notBefore,
      notAfter,
      trustBase: trust,
      trust,
      keychain: '登录',
      keyAlgorithm: key.algorithm,
      keySize: key.keySize,
      signatureAlgorithm: String(cert.signature_algorithm || ''),
      publicKeyAlgorithm: String(cert.key_type || key.algorithm),
      privateKey: cert.has_private_key ? 'present' : 'missing',
      keyId: cert.has_private_key ? `ucm-key-cert-${cert.id}` : undefined,
      san: extractSanLabels(cert),
      basicConstraints: basicConstraints(cert),
      keyUsage: keyUsageList(cert),
      eku: ekuList(cert),
      extensions: extensionList(cert),
      fingerprintSha256: String(cert.thumbprint_sha256 || ''),
      fingerprintSha1: String(cert.thumbprint_sha1 || ''),
      pem: cert.pem || '',
      asn1: descriptor.asn1 || '',
      revoked,
      trustSettings: trustSettingsFor(),
      trustSource: '系统策略',
      trustHistory: [],
      templateId: template?.id,
      caId: localCaId,
      rootCaId: issuingCA ? topCaLocalId(issuingCA.id) : undefined,
      chainIds: chain,
      createdAt: toIso(cert.created_at || cert.valid_from, notBefore),
      renewedAt: cert.renewed_at ? toIso(cert.renewed_at) : undefined,
      renewCount: cert.renewed_times !== undefined ? Number(cert.renewed_times) : undefined,
      imported: Boolean(cert.imported_from),
    }
  })

  const certificates = [...caCertificates, ...leafCertificates]
  const certById = new Map(certificates.map((cert) => [cert.id, cert]))
  for (const row of caRows) {
    const cert = certById.get(`ucm-ca-cert-${row.detail.id}`)
    if (cert) cert.subjectCN = row.ca.name
  }

  const keyRecords = []
  for (const caRow of caRows) {
    if (!caRow.ca.keyId) continue
    const cert = certById.get(caRow.ca.certId)
    keyRecords.push({
      id: caRow.ca.keyId,
      backendRef: String(caRow.detail.id),
      name: `${caRow.ca.name} 私钥`,
      algorithm: caRow.ca.keyAlgorithm,
      keySize: caRow.ca.keySize,
      scope: 'CA 私钥',
      usage: 'CA 证书签发与 CRL 签名',
      caId: caRow.ca.id,
      storage: caRow.ca.keyStorage,
      protection: caRow.ca.keyProtection,
      status: 'active',
      version: 1,
      createdAt: caRow.ca.createdAt,
      lastUsedAt: undefined,
      fingerprintSha256: cert?.fingerprintSha256 || '',
      publicKeyPem: caRow.descriptor.publicKeyPem || '',
    })
  }
  for (const cert of leafCertificates) {
    if (!cert.keyId) continue
    keyRecords.push({
      id: cert.keyId,
      backendRef: cert.backendRef,
      name: `${cert.name} 密钥`,
      algorithm: cert.keyAlgorithm,
      keySize: cert.keySize,
      scope: '证书密钥',
      usage: cert.eku.length > 0 ? cert.eku.join('、') : cert.type,
      certId: cert.id,
      storage: 'UCM 服务器密钥库',
      protection: 'UCM 托管（私钥不离服务器）',
      status: 'active',
      version: (cert.renewCount ?? 0) + 1,
      createdAt: cert.createdAt,
      lastUsedAt: cert.renewedAt,
      fingerprintSha256: cert.fingerprintSha256,
      publicKeyPem: descriptorByKey.get(`cert:${cert.backendRef}`)?.publicKeyPem || '',
    })
  }

  const localIdForAuditResource = (resourceType, resourceId) => {
    if (resourceId === undefined || resourceId === null) return undefined
    if (resourceType === 'certificate') return `ucm-cert-${resourceId}`
    if (resourceType === 'ca') return `ucm-ca-${resourceId}`
    if (resourceType === 'template') return `ucm-tpl-${resourceId}`
    return undefined
  }

  const audit = auditPage.items.map((entry) => {
    const resourceType = entry.resource_type || entry.resourceType
    const action = entry.action || 'unknown'
    const failed = entry.success === false
    return {
      id: `ucm-audit-${entry.id}`,
      at: toIso(entry.timestamp, new Date(now).toISOString()),
      category: AUDIT_CATEGORY_BY_RESOURCE[resourceType] ?? 'system',
      action: auditActionLabel(action),
      target: entry.resource_name || entry.username || 'UCM',
      targetId: localIdForAuditResource(resourceType, entry.resource_id),
      actor: entry.username || 'UCM',
      source: '手动操作',
      result: failed ? 'failure' : 'success',
      detail: entry.details || `${action}${entry.resource_name ? ` · ${entry.resource_name}` : ''}`,
    }
  })

  const data = {
    schemaVersion: 1,
    certificates,
    cas: caRows.map((row) => row.ca),
    templates,
    keys: keyRecords,
    audit,
    policies: [],
  }

  return {
    data,
    meta: {
      backendType: 'ucm',
      backendVersion: connection.version,
      baseUrl: client.baseUrl,
      httpUrl: client.config.httpUrl || '',
      displayName: client.config.displayName || 'UCM',
      generatedAt: new Date().toISOString(),
      user: connection.user,
      role: connection.role,
      authMode: connection.authMode,
      permissions: connection.permissions,
      warnings: [...connection.warnings, ...warnings],
      counts: {
        certificates: leafCertificates.length,
        certificateAuthorities: caRows.length,
        templates: templates.length,
        keys: keyRecords.length,
        audit: audit.length,
      },
    },
  }
}
