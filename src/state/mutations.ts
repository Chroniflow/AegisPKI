import type {
  AppData,
  AuditCategory,
  AuditEntry,
  CAResult,
  CASettingsPatch,
  CertTemplate,
  Certificate,
  CertificateAuthority,
  CreateCAArgs,
  CreateKeyArgs,
  CreateTemplateArgs,
  GenerateCRLResult,
  IssueArgs,
  IssueResult,
  KeyAlgorithm,
  KeyRecord,
  KeychainName,
  OcspResult,
  PolicyInput,
  PolicyRunResult,
  RenewArgs,
  RenewResult,
  RenewalPolicy,
  RotateCAArgs,
  TemplateCategory,
  TrustHistoryEntry,
  TrustPolicy,
  TrustPurpose,
} from '../types';
import {
  allSystemTrust,
  certificateTypeForCategory,
  formatKeyAlgorithm,
  generateFingerprint,
  generateSerial,
  makeMockPublicKeyPem,
  publicKeyAlgorithmFor,
  randomId,
  restampCertificate,
  signatureAlgorithmFor,
  stampCertificate,
} from '../lib/certFactory';
import {
  CA_STATUS_META,
  TRUST_POLICY_LABELS,
  TRUST_PURPOSES,
  daysUntil,
  formatDate,
  getCACertificate,
  getCAStatus,
  getIssuingCA,
  policyMatchesCert,
} from '../lib/pki';

const DAY_MS = 86_400_000;
const ACTOR = '本地管理员';
const AUTO_ACTOR = '自动续期调度器';

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isoAt(ms: number): string {
  return new Date(ms).toISOString();
}

export interface AuditInput {
  category: AuditCategory;
  action: string;
  target: string;
  targetId?: string;
  actor?: string;
  source: AuditEntry['source'];
  result: AuditEntry['result'];
  detail: string;
}

export function addAudit(draft: AppData, input: AuditInput): void {
  draft.audit.unshift({
    id: randomId('audit'),
    at: new Date().toISOString(),
    category: input.category,
    action: input.action,
    target: input.target,
    targetId: input.targetId,
    actor: input.actor ?? ACTOR,
    source: input.source,
    result: input.result,
    detail: input.detail,
  });
  if (draft.audit.length > 800) draft.audit.length = 800;
}

function storageForCA(storage: CreateCAArgs['storage']): { storage: string; protection: string; hardware: boolean } {
  if (storage === 'hsm') return { storage: 'HSM (模拟)', protection: 'PKCS#11 · 需双人授权', hardware: true };
  if (storage === 'system') return { storage: '系统钥匙串', protection: '系统密钥保护（模拟）', hardware: false };
  return { storage: '本地钥匙串（加密）', protection: '口令加密（模拟）', hardware: false };
}

function storageForKeychain(keychain: KeychainName): { storage: string; protection: string } {
  switch (keychain) {
    case '登录':
      return { storage: '登录钥匙串', protection: '系统密钥保护（模拟）' };
    case '系统':
    case '系统根证书':
      return { storage: '系统钥匙串', protection: '系统密钥保护（模拟）' };
    default:
      return { storage: '本地钥匙串', protection: '口令加密（模拟）' };
  }
}

function usageForCategory(category: TemplateCategory): string {
  switch (category) {
    case 'tls-server':
      return 'TLS 服务器密钥';
    case 'tls-client':
      return 'TLS 客户端认证';
    case 'smime':
      return 'S/MIME 签名与解密';
    case 'code-signing':
      return '发布包与制品签名';
    default:
      return '证书密钥';
  }
}

function validateKeyChoice(algorithm: KeyAlgorithm, keySize: number): number {
  if (algorithm === 'Ed25519') return 256;
  if (algorithm === 'RSA') {
    ensure([2048, 3072, 4096].includes(keySize), 'RSA 密钥长度仅支持 2048、3072 或 4096 位。');
    return keySize;
  }
  ensure([256, 384].includes(keySize), 'ECDSA 仅支持 P-256 或 P-384。');
  return keySize;
}

interface NewKeyInput {
  id?: string;
  name: string;
  algorithm: KeyAlgorithm;
  keySize: number;
  scope: KeyRecord['scope'];
  usage: string;
  certId?: string;
  caId?: string;
  storage: string;
  protection: string;
  status?: KeyRecord['status'];
  version?: number;
  createdAt?: string;
  lastUsedAt?: string;
  rotatedAt?: string;
}

function createKeyRecord(draft: AppData, input: NewKeyInput): KeyRecord {
  const id = input.id ?? randomId('key');
  const version = input.version ?? 1;
  const keySize = validateKeyChoice(input.algorithm, input.keySize);
  const createdAt = input.createdAt ?? new Date().toISOString();
  const record: KeyRecord = {
    id,
    name: input.name,
    algorithm: input.algorithm,
    keySize,
    scope: input.scope,
    usage: input.usage,
    certId: input.certId,
    caId: input.caId,
    storage: input.storage,
    protection: input.protection,
    status: input.status ?? 'active',
    version,
    createdAt,
    lastUsedAt: input.lastUsedAt,
    rotatedAt: input.rotatedAt,
    fingerprintSha256: generateFingerprint(`${id}|${input.name}|${input.algorithm}|${keySize}|${version}`, 32),
    publicKeyPem: makeMockPublicKeyPem(`${id}|${version}`, input.algorithm, keySize),
  };
  draft.keys.unshift(record);
  return record;
}

function makeSubject(parts: { cn: string; ou?: string; o: string; c: string }): string {
  const items = [`CN=${parts.cn}`];
  if (parts.ou?.trim()) items.push(`OU=${parts.ou.trim()}`);
  items.push(`O=${parts.o.trim()}`, `C=${parts.c.trim()}`);
  return items.join(', ');
}

function uniqueCAName(draft: AppData, baseName: string): string {
  const year = new Date().getFullYear();
  const base = `${baseName} · ${year}`;
  let candidate = base;
  let index = 2;
  while (draft.cas.some((ca) => ca.name === candidate)) {
    candidate = `${base} (${index})`;
    index += 1;
  }
  return candidate;
}

// ---------------------------------------------------------------------------
// Certificate revocation / trust
// ---------------------------------------------------------------------------

export function revokeCertificates(
  draft: AppData,
  input: { certIds: string[]; reasonCode: string; reasonLabel: string; note?: string },
): { revoked: number; skipped: number } {
  ensure(input.reasonCode.trim().length > 0, '请选择吊销原因。');
  ensure(input.certIds.length > 0, '未选择需要吊销的证书。');
  let revoked = 0;
  let skipped = 0;
  const now = new Date().toISOString();
  for (const id of input.certIds) {
    const cert = draft.certificates.find((item) => item.id === id);
    if (!cert || cert.certKind !== 'leaf' || cert.revoked) {
      skipped += 1;
      continue;
    }
    cert.revoked = {
      at: now,
      reasonCode: input.reasonCode,
      reasonLabel: input.reasonLabel,
      by: ACTOR,
      note: input.note?.trim() || undefined,
      published: false,
    };
    const ca = draft.cas.find((item) => item.id === cert.caId);
    const key = cert.keyId ? draft.keys.find((item) => item.id === cert.keyId) : undefined;
    if (key && key.status !== 'missing') key.status = 'retired';
    addAudit(draft, {
      category: 'certificate',
      action: '吊销证书',
      target: cert.name,
      targetId: cert.id,
      source: '手动操作',
      result: 'success',
      detail: `原因：${input.reasonLabel}（${input.reasonCode}）。吊销已生效，等待发布到 ${ca?.name ?? '签发 CA'} 的下一版 CRL。${
        input.note?.trim() ? ` 备注：${input.note.trim()}` : ''
      }`,
    });
    revoked += 1;
  }
  return { revoked, skipped };
}

export interface TrustChangeResult {
  changed: string[];
  trust: Certificate['trust'];
}

function applyTrustInternal(
  draft: AppData,
  cert: Certificate,
  settings: Record<TrustPurpose, TrustPolicy>,
  options: { note?: string; reset?: boolean },
): TrustChangeResult {
  const before = { ...cert.trustSettings };
  const changed = TRUST_PURPOSES.filter((purpose) => before[purpose.key] !== settings[purpose.key]).map(
    (purpose) => `${purpose.label}：${TRUST_POLICY_LABELS[before[purpose.key]]} → ${TRUST_POLICY_LABELS[settings[purpose.key]]}`,
  );
  if (changed.length === 0) return { changed, trust: cert.trust };
  cert.trustSettings = { ...settings };
  const policies = Object.values(settings);
  const anyNever = policies.includes('never');
  const anyAlways = policies.includes('always');
  const override = anyNever || anyAlways;
  cert.trust = anyNever ? 'untrusted' : anyAlways ? 'trusted' : cert.trustBase;
  cert.trustSource = override ? '管理员覆盖' : '系统策略';
  const now = new Date().toISOString();
  const note = options.note?.trim();
  const summary = options.reset
    ? `所有用途恢复为“使用系统默认”。原设置：${changed.join('；')}。`
    : `${changed.join('；')}。`;
  cert.trustHistory.unshift({
    id: randomId('th'),
    at: now,
    actor: ACTOR,
    action: options.reset ? '恢复默认信任策略' : '修改信任设置',
    summary: `${summary}${note ? ` 备注：${note}` : ''}`,
    source: override ? '管理员覆盖' : '系统策略',
  });
  addAudit(draft, {
    category: 'trust',
    action: options.reset ? '恢复默认信任策略' : '修改信任设置',
    target: cert.name,
    targetId: cert.id,
    source: '手动操作',
    result: 'success',
    detail: `${changed.join('；')}。策略来源：${override ? '管理员覆盖' : '系统策略'}。${note ? ` 备注：${note}` : ''}`,
  });
  return { changed, trust: cert.trust };
}

export function applyTrustSettings(
  draft: AppData,
  certId: string,
  settings: Record<TrustPurpose, TrustPolicy>,
  note?: string,
): TrustChangeResult {
  const cert = draft.certificates.find((item) => item.id === certId);
  ensure(cert, '未找到证书。');
  return applyTrustInternal(draft, cert, settings, { note });
}

export function resetTrustSettings(draft: AppData, certId: string): TrustChangeResult {
  const cert = draft.certificates.find((item) => item.id === certId);
  ensure(cert, '未找到证书。');
  return applyTrustInternal(draft, cert, allSystemTrust(), { reset: true });
}

// ---------------------------------------------------------------------------
// Certificate issuance / renewal / import
// ---------------------------------------------------------------------------

export function renewCertificate(draft: AppData, args: RenewArgs): RenewResult {
  const cert = draft.certificates.find((item) => item.id === args.certId);
  ensure(cert, '未找到需要续期的证书。');
  ensure(cert.certKind === 'leaf', 'CA 证书不支持在此处续期；请在 CA 管理中使用“轮换 CA”。');
  const ca = draft.cas.find((item) => item.id === args.caId);
  ensure(ca, '所选签发 CA 不存在。');
  ensure(ca.managed, '外部 CA 不受本工作台管理，不能用于重新签发。');
  ensure(ca.kind === 'intermediate', '根 CA 不直接签发终端实体证书。');
  const now = Date.now();
  const caStatus = getCAStatus(ca, now);
  ensure(
    caStatus === 'active' || caStatus === 'expiring',
    `签发 CA「${ca.name}」当前状态为${CA_STATUS_META[caStatus].label}，不能签发证书。`,
  );
  ensure(ca.privateKeyState !== 'missing' && ca.privateKeyState !== 'external', '签发 CA 的私钥不可用，无法续期。');
  const template = draft.templates.find((item) => item.id === args.templateId);
  ensure(template, '所选证书模板不存在。');
  ensure(template.enabled, '所选证书模板已停用。');
  ensure(template.allowedCaIds.includes(ca.id), `模板「${template.name}」未授权给 CA「${ca.name}」。`);
  ensure(Number.isInteger(args.validityDays) && args.validityDays >= 1, '有效期必须为大于 0 的整数天。');
  ensure(args.validityDays <= ca.maxValidityDays, `有效期不能超过 CA「${ca.name}」允许的最大期限（${ca.maxValidityDays} 天）。`);
  const caCert = getCACertificate(ca, draft.certificates);
  ensure(caCert, '无法读取所选 CA 的证书。');
  const keySize = validateKeyChoice(template.keyAlgorithm, template.keySize);
  const nowIso = isoAt(now);
  const notAfter = isoAt(now + args.validityDays * DAY_MS);
  let target: Certificate;
  let createdNew = false;

  if (cert.revoked) {
    createdNew = true;
    const newId = randomId('cert');
    const storage = storageForKeychain(cert.keychain);
    const newKey = createKeyRecord(draft, {
      name: cert.name,
      algorithm: template.keyAlgorithm,
      keySize,
      scope: '证书密钥',
      usage: usageForCategory(template.category),
      certId: newId,
      storage: storage.storage,
      protection: storage.protection,
      status: 'active',
      createdAt: nowIso,
      lastUsedAt: nowIso,
    });
    const oldKey = cert.keyId ? draft.keys.find((item) => item.id === cert.keyId) : undefined;
    if (oldKey && oldKey.status !== 'missing') oldKey.status = 'retired';
    const history: TrustHistoryEntry[] = [
      {
        id: randomId('th'),
        at: nowIso,
        actor: ACTOR,
        action: '重新签发证书',
        summary: `由「${ca.name}」重新签发（模板：${template.name}，有效期 ${args.validityDays} 天）。原证书的吊销记录继续保留在 CRL 中。`,
        source: '系统策略',
      },
    ];
    target = stampCertificate({
      id: newId,
      name: cert.name,
      type: certificateTypeForCategory(template.category),
      certKind: 'leaf',
      subject: cert.subject,
      subjectCN: cert.subjectCN,
      issuer: caCert.subject,
      serial: generateSerial(),
      notBefore: nowIso,
      notAfter,
      trustBase: 'trusted',
      trust: 'trusted',
      keychain: cert.keychain,
      keyAlgorithm: template.keyAlgorithm,
      keySize,
      signatureAlgorithm: signatureAlgorithmFor(ca.keyAlgorithm, ca.keySize),
      publicKeyAlgorithm: publicKeyAlgorithmFor(template.keyAlgorithm),
      privateKey: 'present',
      keyId: newKey.id,
      san: [...cert.san],
      basicConstraints: { ca: false, critical: true },
      keyUsage: [...template.keyUsage],
      eku: [...template.eku],
      trustSettings: allSystemTrust(),
      trustSource: '系统策略',
      trustHistory: history,
      templateId: template.id,
      caId: ca.id,
      rootCaId: caCert.rootCaId ?? ca.parentId,
      chainIds: [...caCert.chainIds, newId],
      createdAt: nowIso,
      replaces: cert.id,
      renewCount: 0,
    });
    draft.certificates.push(target);
    cert.replacedBy = newId;
  } else {
    target = cert;
    const existingKey = target.keyId ? draft.keys.find((item) => item.id === target.keyId) : undefined;
    const mustCreateKey =
      args.mode === 'reissue' ||
      !existingKey ||
      existingKey.status === 'missing' ||
      existingKey.status === 'retired';
    if (mustCreateKey) {
      if (existingKey && existingKey.status !== 'missing' && existingKey.status !== 'retired') existingKey.status = 'retired';
      const storage = storageForKeychain(target.keychain);
      const newKey = createKeyRecord(draft, {
        name: target.name,
        algorithm: template.keyAlgorithm,
        keySize,
        scope: '证书密钥',
        usage: usageForCategory(template.category),
        certId: target.id,
        storage: storage.storage,
        protection: storage.protection,
        status: 'active',
        createdAt: nowIso,
        lastUsedAt: nowIso,
      });
      target.keyId = newKey.id;
    } else {
      ensure(existingKey?.status !== 'locked', '关联私钥已锁定，请先解锁，或选择“重新签发”生成新密钥。');
      if (existingKey) existingKey.lastUsedAt = nowIso;
    }
    const effectiveAlgorithm = mustCreateKey || !existingKey ? template.keyAlgorithm : existingKey.algorithm;
    const effectiveKeySize = mustCreateKey || !existingKey ? keySize : existingKey.keySize;
    target.serial = generateSerial();
    target.notBefore = nowIso;
    target.notAfter = notAfter;
    target.issuer = caCert.subject;
    target.caId = ca.id;
    target.rootCaId = caCert.rootCaId ?? ca.parentId;
    target.chainIds = [...caCert.chainIds, target.id];
    target.templateId = template.id;
    target.type = certificateTypeForCategory(template.category);
    target.keyAlgorithm = effectiveAlgorithm;
    target.keySize = effectiveKeySize;
    target.signatureAlgorithm = signatureAlgorithmFor(ca.keyAlgorithm, ca.keySize);
    target.publicKeyAlgorithm = publicKeyAlgorithmFor(effectiveAlgorithm);
    target.keyUsage = [...template.keyUsage];
    target.eku = [...template.eku];
    target.privateKey = 'present';
    target.basicConstraints = { ca: false, critical: true };
    target.trustBase = 'trusted';
    target.trust = 'trusted';
    target.trustSettings = allSystemTrust();
    target.trustSource = '系统策略';
    target.trustHistory = [
      {
        id: randomId('th'),
        at: nowIso,
        actor: ACTOR,
        action: args.mode === 'renew' ? '证书续期' : '证书重新签发',
        summary: `由「${ca.name}」${args.mode === 'renew' ? '续期' : '重新签发'}（模板：${template.name}），新到期日 ${formatDate(notAfter)}。`,
        source: '系统策略',
      },
      ...target.trustHistory,
    ];
    target.renewedAt = nowIso;
    target.renewCount = (target.renewCount ?? 0) + 1;
    Object.assign(target, restampCertificate(target));
  }

  addAudit(draft, {
    category: 'certificate',
    action: args.mode === 'renew' && !createdNew ? '续期证书' : '重新签发证书',
    target: target.name,
    targetId: target.id,
    source: '手动操作',
    result: 'success',
    detail: `${createdNew ? `已为已吊销证书生成新证书，原证书（${cert.id}）的吊销记录保留。` : ''}由「${ca.name}」使用「${template.name}」模板${
      args.mode === 'renew' ? '续期' : '重新签发'
    }，有效期 ${args.validityDays} 天，新到期日 ${formatDate(notAfter)}。${
      args.mode === 'reissue' || createdNew ? '已生成新密钥。' : '沿用现有密钥。'
    }${args.csrFingerprint ? ` CSR 指纹：${args.csrFingerprint}。` : ''}`,
  });
  return { certId: target.id, createdNew, serial: target.serial, notAfter: target.notAfter };
}

export function issueCertificate(draft: AppData, args: IssueArgs): IssueResult {
  const ca = draft.cas.find((item) => item.id === args.caId);
  ensure(ca, '所选签发 CA 不存在。');
  ensure(ca.managed, '外部 CA 不受本工作台管理，不能用于签发。');
  ensure(ca.kind === 'intermediate', '根 CA 仅用于签发中间 CA；请选择中间 CA 签发终端实体证书。');
  const now = Date.now();
  const caStatus = getCAStatus(ca, now);
  ensure(
    caStatus === 'active' || caStatus === 'expiring',
    `签发 CA「${ca.name}」当前状态为${CA_STATUS_META[caStatus].label}，不能签发证书。`,
  );
  ensure(ca.privateKeyState !== 'missing' && ca.privateKeyState !== 'external', '签发 CA 的私钥不可用，无法签发证书。');
  const template = draft.templates.find((item) => item.id === args.templateId);
  ensure(template, '所选证书模板不存在。');
  ensure(template.enabled, '所选证书模板已停用。');
  ensure(template.allowedCaIds.includes(ca.id), `模板「${template.name}」未授权给 CA「${ca.name}」。`);
  const commonName = args.commonName.trim();
  ensure(commonName.length >= 1 && commonName.length <= 80, 'Common Name 必须为 1–80 个字符。');
  ensure(args.organization.trim().length > 0, '组织名称不能为空。');
  ensure(Number.isInteger(args.validityDays) && args.validityDays >= 1, '有效期必须为大于 0 的整数天。');
  ensure(args.validityDays <= ca.maxValidityDays, `有效期不能超过 CA「${ca.name}」允许的最大期限（${ca.maxValidityDays} 天）。`);
  const caCert = getCACertificate(ca, draft.certificates);
  ensure(caCert, '无法读取所选 CA 的证书。');
  const keySize = validateKeyChoice(template.keyAlgorithm, template.keySize);
  const nowIso = isoAt(now);
  const notAfter = isoAt(now + args.validityDays * DAY_MS);
  const certId = randomId('cert');
  const keyId = randomId('key');
  const storage = storageForKeychain(args.keychain);
  const subject = makeSubject({
    cn: commonName,
    ou: args.organizationalUnit,
    o: args.organization,
    c: args.country?.trim() || 'CN',
  });
  const san = Array.from(new Set(args.san.map((item) => item.trim()).filter(Boolean)));
  createKeyRecord(draft, {
    id: keyId,
    name: commonName,
    algorithm: template.keyAlgorithm,
    keySize,
    scope: '证书密钥',
    usage: usageForCategory(template.category),
    certId,
    storage: storage.storage,
    protection: storage.protection,
    status: 'active',
    createdAt: nowIso,
    lastUsedAt: nowIso,
  });
  const cert = stampCertificate({
    id: certId,
    name: commonName,
    type: certificateTypeForCategory(template.category),
    certKind: 'leaf',
    subject,
    subjectCN: commonName,
    issuer: caCert.subject,
    serial: generateSerial(),
    notBefore: nowIso,
    notAfter,
    trustBase: 'trusted',
    trust: 'trusted',
    keychain: args.keychain,
    keyAlgorithm: template.keyAlgorithm,
    keySize,
    signatureAlgorithm: signatureAlgorithmFor(ca.keyAlgorithm, ca.keySize),
    publicKeyAlgorithm: publicKeyAlgorithmFor(template.keyAlgorithm),
    privateKey: 'present',
    keyId,
    san,
    basicConstraints: { ca: false, critical: true },
    keyUsage: [...template.keyUsage],
    eku: [...template.eku],
    trustSettings: allSystemTrust(),
    trustSource: '系统策略',
    trustHistory: [
      {
        id: randomId('th'),
        at: nowIso,
        actor: ACTOR,
        action: '证书签发',
        summary: `由「${ca.name}」使用「${template.name}」模板签发；私钥保存于${storage.storage}（模拟）。`,
        source: '系统策略',
      },
    ],
    templateId: template.id,
    caId: ca.id,
    rootCaId: caCert.rootCaId ?? ca.parentId,
    chainIds: [...caCert.chainIds, certId],
    createdAt: nowIso,
  });
  draft.certificates.push(cert);
  addAudit(draft, {
    category: 'certificate',
    action: '签发证书',
    target: cert.name,
    targetId: cert.id,
    source: '手动操作',
    result: 'success',
    detail: `由「${ca.name}」使用「${template.name}」模板签发，有效期 ${args.validityDays} 天，到期日 ${formatDate(notAfter)}；私钥保存于${storage.storage}（模拟）。`,
  });
  return { certId: cert.id, caId: ca.id };
}

export function importCertificate(draft: AppData, cert: Certificate, sourceLabel?: string): string {
  ensure(!draft.certificates.some((item) => item.id === cert.id), '证书标识冲突，请重试导入。');
  draft.certificates.push(cert);
  addAudit(draft, {
    category: 'import',
    action: '导入证书',
    target: cert.name,
    targetId: cert.id,
    source: '手动操作',
    result: 'success',
    detail: `从${sourceLabel ?? '本地文件'}导入至“${cert.keychain}”钥匙串。原型仅读取并展示模拟字段，不验证真实签名或信任链。`,
  });
  return cert.id;
}

// ---------------------------------------------------------------------------
// CA lifecycle
// ---------------------------------------------------------------------------

interface InsertCAInput {
  caId: string;
  certId: string;
  keyId: string;
  name: string;
  kind: 'root' | 'intermediate';
  parentId?: string;
  organization: string;
  country: string;
  validityYears: number;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  storage: CreateCAArgs['storage'];
  pathLen: number;
  maxValidityDays: number;
  description: string;
  createdAt: string;
  rotatedFrom?: string;
}

interface InsertCAResult {
  ca: CertificateAuthority;
  cert: Certificate;
  parent?: CertificateAuthority;
}

function insertCA(draft: AppData, input: InsertCAInput): InsertCAResult {
  const name = input.name.trim();
  const organization = input.organization.trim();
  const country = input.country.trim() || 'CN';
  ensure(name.length >= 1 && name.length <= 80, 'CA 名称必须为 1–80 个字符。');
  ensure(organization.length >= 1 && organization.length <= 80, '组织名称不能为空。');
  ensure(Number.isInteger(input.validityYears) && input.validityYears >= 1 && input.validityYears <= 30, 'CA 有效期必须为 1–30 年的整数。');
  const keySize = validateKeyChoice(input.keyAlgorithm, input.keySize);
  const nowMs = new Date(input.createdAt).getTime();
  ensure(Number.isFinite(nowMs), '无效的创建时间。');
  const notAfterMs = nowMs + input.validityYears * 365 * DAY_MS;
  let parent: CertificateAuthority | undefined;
  let parentCert: Certificate | undefined;

  if (input.kind === 'intermediate') {
    ensure(input.parentId, '创建中间 CA 需要选择父 CA。');
    parent = draft.cas.find((item) => item.id === input.parentId);
    ensure(parent, '未找到所选的父 CA。');
    ensure(parent.managed, '不能由外部 CA 签发中间 CA。');
    const parentStatus = getCAStatus(parent, nowMs);
    ensure(
      parentStatus === 'active' || parentStatus === 'expiring',
      `父 CA「${parent.name}」当前状态为${CA_STATUS_META[parentStatus].label}，不能签发中间 CA。`,
    );
    ensure(parent.privateKeyState !== 'missing' && parent.privateKeyState !== 'external', `父 CA「${parent.name}」的私钥不可用，无法签发中间 CA。`);
    ensure(parent.pathLen > 0, `父 CA「${parent.name}」的路径长度约束为 0，不能继续签发下级 CA。`);
    ensure(Number.isInteger(input.pathLen) && input.pathLen >= 0, '路径长度约束必须为非负整数。');
    ensure(input.pathLen <= parent.pathLen - 1, `路径长度约束必须不大于 ${parent.pathLen - 1}。`);
    parentCert = getCACertificate(parent, draft.certificates);
    ensure(parentCert, '父 CA 的证书缺失，无法签发。');
    const parentNotAfter = new Date(parent.notAfter).getTime();
    ensure(
      notAfterMs <= parentNotAfter,
      `有效期不能超过父 CA「${parent.name}」的剩余有效期（至 ${formatDate(parent.notAfter)}）。`,
    );
  } else {
    ensure(Number.isInteger(input.pathLen) && input.pathLen >= 0 && input.pathLen <= 5, '根 CA 的路径长度约束应为 0–5 的整数。');
    ensure(input.pathLen >= 0, '路径长度约束无效。');
  }

  const notAfter = isoAt(notAfterMs);
  const subject = makeSubject({ cn: name, o: organization, c: country });
  const issuer = input.kind === 'root' || !parentCert ? subject : parentCert.subject;
  const storageInfo = storageForCA(input.storage);
  const certKeychain: KeychainName = input.kind === 'root' ? '系统根证书' : input.storage === 'encrypted' ? '本地' : '系统';
  const rootCaId = input.kind === 'root' ? input.caId : parent?.kind === 'root' ? parent.id : parent?.parentId;
  const chainIds = input.kind === 'root' || !parentCert ? [input.certId] : [...parentCert.chainIds, input.certId];
  const action = input.kind === 'root' ? '创建根 CA' : '创建中间 CA';
  const trustHistory: TrustHistoryEntry[] = [
    {
      id: randomId('th'),
      at: input.createdAt,
      actor: ACTOR,
      action,
      summary:
        input.kind === 'root'
          ? `生成自签名根 CA 并安装至系统根证书存储（模拟），有效期 ${input.validityYears} 年。`
          : `由「${parent?.name ?? '父 CA'}」签发，路径长度约束 ${input.pathLen}，有效期 ${input.validityYears} 年。`,
      source: '系统策略',
    },
  ];
  const cert = stampCertificate({
    id: input.certId,
    name,
    type: input.kind === 'root' ? '根 CA' : '中间 CA',
    certKind: input.kind,
    caCategory: input.kind === 'root' ? 'root' : 'intermediate',
    subject,
    subjectCN: name,
    issuer,
    serial: generateSerial(),
    notBefore: input.createdAt,
    notAfter,
    trustBase: 'trusted',
    trust: 'trusted',
    keychain: certKeychain,
    keyAlgorithm: input.keyAlgorithm,
    keySize,
    signatureAlgorithm:
      input.kind === 'root' || !parent
        ? signatureAlgorithmFor(input.keyAlgorithm, keySize)
        : signatureAlgorithmFor(parent.keyAlgorithm, parent.keySize),
    publicKeyAlgorithm: publicKeyAlgorithmFor(input.keyAlgorithm),
    privateKey: storageInfo.hardware ? 'hardware' : 'present',
    keyId: input.keyId,
    san: [],
    basicConstraints: { ca: true, critical: true, pathLen: input.pathLen },
    keyUsage: input.kind === 'root' ? ['keyCertSign', 'cRLSign'] : ['digitalSignature', 'keyCertSign', 'cRLSign'],
    eku: [],
    trustSettings: allSystemTrust(),
    trustSource: '系统策略',
    trustHistory,
    caId: input.caId,
    rootCaId,
    chainIds,
    createdAt: input.createdAt,
  });
  draft.certificates.push(cert);
  createKeyRecord(draft, {
    id: input.keyId,
    name,
    certId: input.certId,
    caId: input.caId,
    algorithm: input.keyAlgorithm,
    keySize,
    scope: 'CA 私钥',
    usage: input.kind === 'root' ? 'CA 证书签名与 CRL 签名' : '下级证书签发、CRL 与 OCSP 响应签名',
    storage: storageInfo.storage,
    protection: storageInfo.protection,
    status: 'active',
    createdAt: input.createdAt,
    lastUsedAt: input.createdAt,
  });
  const ca: CertificateAuthority = {
    id: input.caId,
    name,
    kind: input.kind,
    managed: true,
    parentId: input.kind === 'intermediate' ? input.parentId : undefined,
    certId: input.certId,
    description: input.description,
    organization,
    country,
    notBefore: input.createdAt,
    notAfter,
    keyAlgorithm: input.keyAlgorithm,
    keySize,
    keyId: input.keyId,
    privateKeyState: storageInfo.hardware ? 'hardware' : 'present',
    keyStorage: storageInfo.storage,
    keyProtection: storageInfo.protection,
    pathLen: input.pathLen,
    maxValidityDays: input.maxValidityDays,
    crl: {
      number: 1,
      lastGeneratedAt: input.createdAt,
      nextUpdateAt: isoAt(nowMs + 7 * DAY_MS),
      distributionPoint: `http://crl.aegis.internal/${input.caId}.crl`,
    },
    ocsp: {
      enabled: true,
      url: `http://ocsp.aegis.internal/${input.caId}`,
      lastCheckedAt: input.createdAt,
      status: 'ok',
      requests24h: 0,
    },
    createdAt: input.createdAt,
    rotatedFrom: input.rotatedFrom,
  };
  draft.cas.push(ca);
  return { ca, cert, parent };
}

export function createCA(draft: AppData, args: CreateCAArgs): CAResult {
  const name = args.name.trim();
  ensure(name.length >= 1, 'CA 名称不能为空。');
  ensure(!draft.cas.some((ca) => ca.name.trim().toLowerCase() === name.toLowerCase()), '已存在同名 CA，请使用不同的名称。');
  const templateIds = args.kind === 'intermediate' ? Array.from(new Set(args.templateIds)) : [];
  for (const templateId of templateIds) {
    ensure(draft.templates.some((template) => template.id === templateId), '包含不存在的签发模板。');
  }
  const caId = randomId('ca');
  const certId = randomId('cert');
  const keyId = randomId('key');
  const nowIso = new Date().toISOString();
  const description =
    args.description?.trim() ||
    (args.kind === 'root'
      ? '新建的根 CA。建议将根私钥保存在离线 HSM 中，仅用于签发中间 CA。'
      : '新建的中间 CA，用于日常证书签发；请根据用途限制允许的签发模板。');
  const { ca, parent } = insertCA(draft, {
    caId,
    certId,
    keyId,
    name,
    kind: args.kind,
    parentId: args.parentId,
    organization: args.organization,
    country: args.country,
    validityYears: args.validityYears,
    keyAlgorithm: args.keyAlgorithm,
    keySize: args.keySize,
    storage: args.storage,
    pathLen: args.pathLen,
    maxValidityDays: args.kind === 'root' ? 1825 : 365,
    description,
    createdAt: nowIso,
  });
  for (const templateId of templateIds) {
    const template = draft.templates.find((item) => item.id === templateId);
    if (template && !template.allowedCaIds.includes(ca.id)) template.allowedCaIds.push(ca.id);
  }
  addAudit(draft, {
    category: 'ca',
    action: args.kind === 'root' ? '创建根 CA' : '创建中间 CA',
    target: ca.name,
    targetId: ca.id,
    source: '手动操作',
    result: 'success',
    detail:
      args.kind === 'root'
        ? `生成自签名根 CA，密钥算法 ${formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize)}，有效期 ${args.validityYears} 年，私钥存储：${ca.keyStorage}。`
        : `由「${parent?.name ?? '父 CA'}」签发，路径长度约束 ${ca.pathLen}，有效期 ${args.validityYears} 年，已授权 ${templateIds.length} 个签发模板。`,
  });
  return { caId: ca.id, certId: ca.certId, name: ca.name, notAfter: ca.notAfter };
}

export function rotateCA(draft: AppData, args: RotateCAArgs): CAResult {
  const old = draft.cas.find((item) => item.id === args.caId);
  ensure(old, '未找到需要轮换的 CA。');
  ensure(old.managed, '外部 CA 为只读参考，不能轮换。');
  ensure(!old.retired, '该 CA 已退役，不能再次轮换。');
  let parentId = old.parentId;
  for (let hop = 0; parentId && hop < 10; hop += 1) {
    const parent = draft.cas.find((item) => item.id === parentId);
    if (!parent) break;
    if (parent.retired && parent.supersededBy) {
      parentId = parent.supersededBy;
      continue;
    }
    break;
  }
  const name = uniqueCAName(draft, old.name);
  const caId = randomId('ca');
  const certId = randomId('cert');
  const keyId = randomId('key');
  const nowIso = new Date().toISOString();
  const allowedTemplates = draft.templates.filter((template) => template.allowedCaIds.includes(old.id)).map((template) => template.id);
  const { ca: next } = insertCA(draft, {
    caId,
    certId,
    keyId,
    name,
    kind: old.kind,
    parentId: old.kind === 'intermediate' ? parentId : undefined,
    organization: old.organization,
    country: old.country,
    validityYears: args.validityYears,
    keyAlgorithm: args.keyAlgorithm,
    keySize: args.keySize,
    storage: args.storage,
    pathLen: old.pathLen,
    maxValidityDays: old.maxValidityDays,
    description: `由「${old.name}」轮换生成。旧 CA 证书继续保留用于验证既有证书；新签发仅使用本 CA。`,
    createdAt: nowIso,
    rotatedFrom: old.id,
  });
  for (const templateId of allowedTemplates) {
    const template = draft.templates.find((item) => item.id === templateId);
    if (template && !template.allowedCaIds.includes(next.id)) template.allowedCaIds.push(next.id);
  }
  old.retired = true;
  old.retiredAt = nowIso;
  old.supersededBy = next.id;
  const oldKey = old.keyId ? draft.keys.find((key) => key.id === old.keyId) : undefined;
  if (oldKey && oldKey.status !== 'missing') oldKey.status = 'retired';
  addAudit(draft, {
    category: 'ca',
    action: 'CA 轮换',
    target: old.name,
    targetId: old.id,
    source: '手动操作',
    result: 'success',
    detail: `生成「${next.name}」（${formatKeyAlgorithm(next.keyAlgorithm, next.keySize)}，有效期 ${args.validityYears} 年）并退役原 CA。旧 CA 证书继续保留用于验证既有证书；新签发仅使用新 CA。`,
  });
  return { caId: next.id, certId: next.certId, name: next.name, notAfter: next.notAfter };
}

export function generateCRL(draft: AppData, caId: string): GenerateCRLResult {
  const ca = draft.cas.find((item) => item.id === caId);
  ensure(ca, '未找到 CA。');
  ensure(ca.managed, '外部 CA 的 CRL 由签发者维护，不能在本地生成。');
  const now = Date.now();
  const status = getCAStatus(ca, now);
  ensure(status !== 'retired', '该 CA 已退役，不能生成新的 CRL。');
  let entries = 0;
  for (const cert of draft.certificates) {
    if (cert.certKind === 'leaf' && cert.caId === caId && cert.revoked && !cert.revoked.published) {
      cert.revoked.published = true;
      entries += 1;
    }
  }
  ca.crl.number += 1;
  ca.crl.lastGeneratedAt = isoAt(now);
  ca.crl.nextUpdateAt = isoAt(now + 7 * DAY_MS);
  addAudit(draft, {
    category: 'crl',
    action: '生成 CRL',
    target: ca.name,
    targetId: ca.id,
    source: '手动操作',
    result: 'success',
    detail: `发布 CRL #${ca.crl.number}，本次新发布 ${entries} 条吊销记录；下次更新时间 ${formatDate(ca.crl.nextUpdateAt, true)}。`,
  });
  return { caId: ca.id, caName: ca.name, number: ca.crl.number, entries, nextUpdateAt: ca.crl.nextUpdateAt };
}

export function runOcspCheck(draft: AppData, certId: string): OcspResult {
  const cert = draft.certificates.find((item) => item.id === certId);
  ensure(cert, '未找到需要查询的证书。');
  const ca = getIssuingCA(cert, draft.cas);
  const now = Date.now();
  const iso = isoAt(now);
  const base = {
    certId: cert.id,
    serial: cert.serial,
    producedAt: iso,
    thisUpdate: iso,
    nextUpdate: isoAt(now + 3_600_000),
    caName: ca?.name,
  };
  if (cert.revoked) {
    const responder = ca?.managed && ca.ocsp.enabled ? ca.ocsp.url : '本地吊销记录（无响应器）';
    if (ca?.managed && ca.ocsp.enabled) {
      ca.ocsp.lastCheckedAt = iso;
      ca.ocsp.requests24h += 1;
    }
    const detail = `证书已于 ${formatDate(cert.revoked.at, true)} 吊销；原因：${cert.revoked.reasonLabel}（${cert.revoked.reasonCode}）。`;
    addAudit(draft, {
      category: 'crl',
      action: 'OCSP 查询',
      target: cert.name,
      targetId: cert.id,
      source: '手动操作',
      result: 'success',
      detail: `OCSP 响应：revoked。${detail}`,
    });
    return { ...base, status: 'revoked', statusLabel: '已吊销', detail, responder };
  }
  if (!ca || !ca.managed) {
    const detail = ca
      ? `签发者「${ca.name}」为外部 CA，本工作台没有可用的 OCSP 响应器。`
      : '未找到签发 CA，无法查询 OCSP。';
    addAudit(draft, {
      category: 'crl',
      action: 'OCSP 查询',
      target: cert.name,
      targetId: cert.id,
      source: '手动操作',
      result: 'warning',
      detail: `OCSP 响应：unknown。${detail}`,
    });
    return { ...base, status: 'unknown', statusLabel: '未知', detail, responder: ca?.ocsp.url ?? '—' };
  }
  if (!ca.ocsp.enabled) {
    const detail = `CA「${ca.name}」已停用 OCSP 响应器，无法给出 good / revoked 响应。`;
    addAudit(draft, {
      category: 'crl',
      action: 'OCSP 查询',
      target: cert.name,
      targetId: cert.id,
      source: '手动操作',
      result: 'warning',
      detail: `OCSP 响应：unknown。${detail}`,
    });
    return { ...base, status: 'unknown', statusLabel: '未知', detail, responder: ca.ocsp.url };
  }
  ca.ocsp.lastCheckedAt = iso;
  ca.ocsp.status = 'ok';
  ca.ocsp.requests24h += 1;
  const detail = `证书未被吊销；CRL #${ca.crl.number} 与 OCSP good 响应一致。`;
  addAudit(draft, {
    category: 'crl',
    action: 'OCSP 查询',
    target: cert.name,
    targetId: cert.id,
    source: '手动操作',
    result: 'success',
    detail: `OCSP 响应：good。响应器 ${ca.ocsp.url}，序列号 ${cert.serial}，响应有效期 1 小时。`,
  });
  return { ...base, status: 'good', statusLabel: '良好', detail, responder: ca.ocsp.url };
}

export function updateCASettings(draft: AppData, caId: string, patch: CASettingsPatch): void {
  const ca = draft.cas.find((item) => item.id === caId);
  ensure(ca, '未找到 CA。');
  ensure(ca.managed, '外部 CA 为只读参考，不能修改配置。');
  ensure(!ca.retired, '已退役的 CA 不能修改配置。');
  const now = Date.now();
  const changes: string[] = [];
  if (patch.pathLen !== undefined) {
    ensure(Number.isInteger(patch.pathLen) && patch.pathLen >= 0 && patch.pathLen <= 5, '路径长度约束应为 0–5 的整数。');
    if (ca.kind === 'intermediate' && ca.parentId) {
      const parent = draft.cas.find((item) => item.id === ca.parentId);
      if (parent) ensure(patch.pathLen <= parent.pathLen - 1, `路径长度约束必须不大于父 CA 允许的 ${Math.max(0, parent.pathLen - 1)}。`);
    }
    if (patch.pathLen === 0 && draft.cas.some((item) => item.parentId === ca.id)) {
      throw new Error('该 CA 下存在中间 CA，路径长度约束不能设为 0。');
    }
    if (patch.pathLen !== ca.pathLen) {
      changes.push(`路径长度约束：${ca.pathLen} → ${patch.pathLen}`);
      ca.pathLen = patch.pathLen;
    }
  }
  if (patch.maxValidityDays !== undefined) {
    ensure(Number.isInteger(patch.maxValidityDays) && patch.maxValidityDays >= 1 && patch.maxValidityDays <= 3650, '最大有效期应为 1–3650 天。');
    if (patch.maxValidityDays !== ca.maxValidityDays) {
      changes.push(`最大有效期：${ca.maxValidityDays} → ${patch.maxValidityDays} 天`);
      ca.maxValidityDays = patch.maxValidityDays;
    }
  }
  if (patch.description !== undefined && patch.description.trim() !== ca.description) {
    const nextDescription = patch.description.trim();
    ensure(nextDescription.length > 0, 'CA 描述不能为空。');
    ca.description = nextDescription;
    changes.push('更新 CA 描述');
  }
  if (patch.ocspUrl !== undefined && patch.ocspUrl.trim() !== ca.ocsp.url) {
    const nextUrl = patch.ocspUrl.trim();
    ensure(nextUrl.length > 0 && nextUrl !== '—', 'OCSP 地址不能为空。');
    ca.ocsp.url = nextUrl;
    changes.push(`OCSP 地址更新为 ${nextUrl}`);
  }
  if (patch.ocspEnabled !== undefined && patch.ocspEnabled !== ca.ocsp.enabled) {
    if (patch.ocspEnabled) {
      ensure(ca.ocsp.url.trim().length > 0 && ca.ocsp.url !== '—', '启用 OCSP 前请先填写有效的 OCSP 地址。');
      ca.ocsp.enabled = true;
      ca.ocsp.status = 'ok';
      ca.ocsp.lastCheckedAt = isoAt(now);
      changes.push('启用 OCSP 响应器');
    } else {
      ca.ocsp.enabled = false;
      ca.ocsp.status = 'disabled';
      changes.push('停用 OCSP 响应器');
    }
  }
  if (patch.templateIds !== undefined) {
    const nextIds = Array.from(new Set(patch.templateIds));
    for (const templateId of nextIds) {
      ensure(draft.templates.some((template) => template.id === templateId), '包含不存在的签发模板。');
    }
    const added: string[] = [];
    const removed: string[] = [];
    for (const template of draft.templates) {
      const shouldAllow = nextIds.includes(template.id);
      const doesAllow = template.allowedCaIds.includes(ca.id);
      if (shouldAllow && !doesAllow) {
        template.allowedCaIds.push(ca.id);
        added.push(template.name);
      } else if (!shouldAllow && doesAllow) {
        template.allowedCaIds = template.allowedCaIds.filter((id) => id !== ca.id);
        removed.push(template.name);
      }
    }
    if (added.length > 0) changes.push(`授权签发模板：${added.join('、')}`);
    if (removed.length > 0) changes.push(`取消授权签发模板：${removed.join('、')}`);
  }
  if (changes.length === 0) return;
  addAudit(draft, {
    category: 'ca',
    action: '更新 CA 配置',
    target: ca.name,
    targetId: ca.id,
    source: '手动操作',
    result: 'success',
    detail: `${changes.join('；')}。`,
  });
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function normalizeTemplate(
  draft: AppData,
  args: CreateTemplateArgs,
  editingId?: string,
): Omit<CertTemplate, 'id' | 'builtin'> {
  const name = args.name.trim();
  ensure(name.length >= 1 && name.length <= 60, '模板名称必须为 1–60 个字符。');
  ensure(
    !draft.templates.some((template) => template.id !== editingId && template.name.trim().toLowerCase() === name.toLowerCase()),
    '已存在同名签发模板。',
  );
  const categories: TemplateCategory[] = ['tls-server', 'tls-client', 'smime', 'code-signing', 'custom'];
  ensure(categories.includes(args.category), '无效的模板用途。');
  ensure(args.keyUsage.length > 0, '至少需要选择一项密钥用法。');
  ensure(args.category === 'custom' || args.eku.length > 0, '该用途至少需要选择一项扩展密钥用法。');
  ensure(
    Number.isInteger(args.defaultValidityDays) && args.defaultValidityDays >= 1 && args.defaultValidityDays <= 3650,
    '默认有效期应为 1–3650 天的整数。',
  );
  const keySize = validateKeyChoice(args.keyAlgorithm, args.keySize);
  const allowedCaIds = Array.from(new Set(args.allowedCaIds));
  ensure(allowedCaIds.length > 0, '至少需要授权一个中间 CA 使用此模板。');
  for (const caId of allowedCaIds) {
    const ca = draft.cas.find((item) => item.id === caId);
    ensure(ca, '授权列表中包含不存在的 CA。');
    ensure(ca.managed, '只能将签发模板授权给受管 CA。');
    ensure(ca.kind === 'intermediate', '根 CA 不直接签发终端实体证书，不能授权终端证书模板。');
  }
  return {
    name,
    description: args.description.trim(),
    category: args.category,
    keyUsage: Array.from(new Set(args.keyUsage)),
    eku: Array.from(new Set(args.eku)),
    defaultValidityDays: args.defaultValidityDays,
    keyAlgorithm: args.keyAlgorithm,
    keySize,
    allowedCaIds,
    enabled: args.enabled,
  };
}

export function createTemplate(draft: AppData, args: CreateTemplateArgs): CertTemplate {
  const normalized = normalizeTemplate(draft, args);
  const template: CertTemplate = { ...normalized, id: randomId('tpl'), builtin: false };
  draft.templates.push(template);
  addAudit(draft, {
    category: 'template',
    action: '创建签发模板',
    target: template.name,
    targetId: template.id,
    source: '手动操作',
    result: 'success',
    detail: `默认有效期 ${template.defaultValidityDays} 天，密钥算法 ${formatKeyAlgorithm(template.keyAlgorithm, template.keySize)}，授权 ${template.allowedCaIds.length} 个中间 CA 使用。`,
  });
  return template;
}

export function updateTemplate(draft: AppData, id: string, args: CreateTemplateArgs): void {
  const template = draft.templates.find((item) => item.id === id);
  ensure(template, '未找到签发模板。');
  const normalized = normalizeTemplate(draft, args, id);
  Object.assign(template, normalized);
  addAudit(draft, {
    category: 'template',
    action: '更新签发模板',
    target: template.name,
    targetId: template.id,
    source: '手动操作',
    result: 'success',
    detail: `默认有效期 ${template.defaultValidityDays} 天，密钥算法 ${formatKeyAlgorithm(template.keyAlgorithm, template.keySize)}，已授权 ${template.allowedCaIds.length} 个中间 CA。`,
  });
}

export function setTemplateEnabled(draft: AppData, id: string, enabled: boolean): void {
  const template = draft.templates.find((item) => item.id === id);
  ensure(template, '未找到签发模板。');
  if (template.enabled === enabled) return;
  template.enabled = enabled;
  addAudit(draft, {
    category: 'template',
    action: enabled ? '启用签发模板' : '停用签发模板',
    target: template.name,
    targetId: template.id,
    source: '手动操作',
    result: 'success',
    detail: enabled ? '模板已启用，可重新用于签发与续期。' : '模板已停用，使用该模板的自动续期将被跳过。',
  });
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export function createKey(draft: AppData, args: CreateKeyArgs): KeyRecord {
  const name = args.name.trim();
  ensure(name.length >= 1 && name.length <= 80, '密钥名称必须为 1–80 个字符。');
  ensure(args.usage.trim().length > 0, '请填写密钥用途。');
  ensure(args.storage.trim().length > 0, '请选择密钥存储位置。');
  ensure(args.protection.trim().length > 0, '请选择密钥保护方式。');
  const keySize = validateKeyChoice(args.algorithm, args.keySize);
  const nowIso = new Date().toISOString();
  const record = createKeyRecord(draft, {
    name,
    algorithm: args.algorithm,
    keySize,
    scope: '证书密钥',
    usage: args.usage.trim(),
    storage: args.storage.trim(),
    protection: args.protection.trim(),
    status: 'active',
    createdAt: nowIso,
    lastUsedAt: nowIso,
  });
  addAudit(draft, {
    category: 'key',
    action: '生成密钥',
    target: record.name,
    targetId: record.id,
    source: '手动操作',
    result: 'success',
    detail: `生成 ${formatKeyAlgorithm(record.algorithm, record.keySize)} 密钥，存储位置：${record.storage}，保护方式：${record.protection}。原型不生成、不保存、不展示真实私钥材料。`,
  });
  return record;
}

export function rotateKey(draft: AppData, keyId: string): KeyRecord {
  const record = draft.keys.find((item) => item.id === keyId);
  ensure(record, '未找到密钥。');
  ensure(record.scope !== 'CA 私钥', 'CA 私钥必须通过“轮换 CA”流程更新，不能单独轮换。');
  ensure(record.status !== 'missing', '密钥材料缺失，无法轮换。');
  ensure(record.status !== 'retired', '已退役的密钥不能再次轮换。');
  ensure(record.status !== 'locked', '密钥已锁定，请先解锁后再轮换。');
  const fromVersion = record.version;
  record.version += 1;
  const nowIso = new Date().toISOString();
  record.rotatedAt = nowIso;
  record.lastUsedAt = nowIso;
  record.status = 'active';
  record.fingerprintSha256 = generateFingerprint(
    `${record.id}|${record.name}|${record.algorithm}|${record.keySize}|${record.version}`,
    32,
  );
  record.publicKeyPem = makeMockPublicKeyPem(`${record.id}|${record.version}`, record.algorithm, record.keySize);
  addAudit(draft, {
    category: 'key',
    action: '轮换密钥',
    target: record.name,
    targetId: record.id,
    source: '手动操作',
    result: 'success',
    detail: `密钥版本 v${fromVersion} → v${record.version}；已生成新的模拟公钥指纹。旧版本保留用于验证历史签名，不导出或展示私钥材料。`,
  });
  return record;
}

export function setKeyLocked(draft: AppData, keyId: string, locked: boolean): KeyRecord {
  const record = draft.keys.find((item) => item.id === keyId);
  ensure(record, '未找到密钥。');
  ensure(record.status !== 'missing', '密钥材料缺失，无法更改锁定状态。');
  ensure(record.status !== 'retired', '已退役的密钥不能更改锁定状态。');
  if (record.status === 'locked' && !locked) record.status = 'active';
  else if (record.status === 'active' && locked) record.status = 'locked';
  else return record;
  addAudit(draft, {
    category: 'key',
    action: locked ? '锁定密钥' : '解锁密钥',
    target: record.name,
    targetId: record.id,
    source: '手动操作',
    result: 'success',
    detail: locked
      ? '密钥已锁定；依赖该密钥的签名与握手会被阻止（模拟）。'
      : '密钥已解锁，可继续用于签名与握手（模拟）。',
  });
  return record;
}

// ---------------------------------------------------------------------------
// Renewal policies
// ---------------------------------------------------------------------------

function normalizePolicy(draft: AppData, input: PolicyInput, editingId?: string): Omit<RenewalPolicy, 'id' | 'createdAt' | 'lastRunAt' | 'nextRunAt'> {
  const name = input.name.trim();
  ensure(name.length >= 1 && name.length <= 80, '策略名称必须为 1–80 个字符。');
  ensure(
    !draft.policies.some((policy) => policy.id !== editingId && policy.name.trim().toLowerCase() === name.toLowerCase()),
    '已存在同名续期策略。',
  );
  ensure(Number.isInteger(input.renewBeforeDays) && input.renewBeforeDays >= 1 && input.renewBeforeDays <= 365, '提前续期天数应为 1–365 天的整数。');
  if (input.filter.templateId) ensure(draft.templates.some((template) => template.id === input.filter.templateId), '策略引用了不存在的证书模板。');
  if (input.filter.caId) ensure(draft.cas.some((ca) => ca.id === input.filter.caId), '策略引用了不存在的 CA。');
  if (input.filter.keychain) ensure(['登录', '本地', '系统', '系统根证书'].includes(input.filter.keychain), '策略引用了不支持的钥匙串。');
  const filter: RenewalPolicy['filter'] = {};
  if (input.filter.templateId) filter.templateId = input.filter.templateId;
  if (input.filter.caId) filter.caId = input.filter.caId;
  if (input.filter.keychain) filter.keychain = input.filter.keychain;
  return {
    name,
    description: input.description.trim(),
    filter,
    renewBeforeDays: input.renewBeforeDays,
    enabled: input.enabled,
    autoReissue: input.autoReissue,
  };
}

export function createPolicy(draft: AppData, input: PolicyInput): RenewalPolicy {
  const normalized = normalizePolicy(draft, input);
  const now = Date.now();
  const policy: RenewalPolicy = {
    ...normalized,
    id: randomId('policy'),
    createdAt: isoAt(now),
    nextRunAt: isoAt(now + DAY_MS),
  };
  draft.policies.push(policy);
  addAudit(draft, {
    category: 'automation',
    action: '创建续期策略',
    target: policy.name,
    targetId: policy.id,
    source: '手动操作',
    result: 'success',
    detail: `提前 ${policy.renewBeforeDays} 天处理；到期时${policy.autoReissue ? '生成新密钥' : '沿用现有密钥'}；策略${policy.enabled ? '已启用' : '已暂停'}。`,
  });
  return policy;
}

export function updatePolicy(draft: AppData, id: string, input: PolicyInput): void {
  const policy = draft.policies.find((item) => item.id === id);
  ensure(policy, '未找到续期策略。');
  const normalized = normalizePolicy(draft, input, id);
  Object.assign(policy, normalized);
  if (policy.enabled && new Date(policy.nextRunAt).getTime() <= Date.now()) {
    policy.nextRunAt = isoAt(Date.now() + DAY_MS);
  }
  addAudit(draft, {
    category: 'automation',
    action: '更新续期策略',
    target: policy.name,
    targetId: policy.id,
    source: '手动操作',
    result: 'success',
    detail: `提前 ${policy.renewBeforeDays} 天处理；到期时${policy.autoReissue ? '生成新密钥' : '沿用现有密钥'}；策略${policy.enabled ? '已启用' : '已暂停'}。`,
  });
}

export function togglePolicy(draft: AppData, id: string): boolean {
  const policy = draft.policies.find((item) => item.id === id);
  ensure(policy, '未找到续期策略。');
  policy.enabled = !policy.enabled;
  if (policy.enabled && new Date(policy.nextRunAt).getTime() <= Date.now()) {
    policy.nextRunAt = isoAt(Date.now() + DAY_MS);
  }
  addAudit(draft, {
    category: 'automation',
    action: policy.enabled ? '启用续期策略' : '暂停续期策略',
    target: policy.name,
    targetId: policy.id,
    source: '手动操作',
    result: 'success',
    detail: policy.enabled ? '策略已启用，将在下一次调度时处理到期窗口内的证书。' : '策略已暂停，不再参与自动续期调度。',
  });
  return policy.enabled;
}

export function runPolicy(draft: AppData, id: string): PolicyRunResult {
  const policy = draft.policies.find((item) => item.id === id);
  ensure(policy, '未找到续期策略。');
  const now = Date.now();
  const nowIso = isoAt(now);
  const matching = draft.certificates.filter((cert) => policyMatchesCert(policy, cert));
  const renewed: PolicyRunResult['renewed'] = [];
  const skipped: PolicyRunResult['skipped'] = [];
  for (const cert of matching) {
    if (daysUntil(cert.notAfter, now) > policy.renewBeforeDays) continue;
    if (cert.revoked) {
      skipped.push({ certId: cert.id, name: cert.name, reason: '证书已吊销，需人工重新签发。' });
      continue;
    }
    const ca = draft.cas.find((item) => item.id === cert.caId);
    if (!ca || !ca.managed) {
      skipped.push({ certId: cert.id, name: cert.name, reason: ca ? `签发 CA「${ca.name}」为外部 CA，不受本工作台管理。` : '未找到签发 CA。' });
      continue;
    }
    const caStatus = getCAStatus(ca, now);
    if (caStatus !== 'active' && caStatus !== 'expiring') {
      skipped.push({ certId: cert.id, name: cert.name, reason: `签发 CA「${ca.name}」当前状态为${CA_STATUS_META[caStatus].label}。` });
      continue;
    }
    if (ca.privateKeyState === 'missing' || ca.privateKeyState === 'external') {
      skipped.push({ certId: cert.id, name: cert.name, reason: `签发 CA「${ca.name}」的私钥不可用。` });
      continue;
    }
    const template = cert.templateId ? draft.templates.find((item) => item.id === cert.templateId) : undefined;
    if (!template || !template.enabled || !template.allowedCaIds.includes(ca.id)) {
      skipped.push({ certId: cert.id, name: cert.name, reason: '签发模板不可用或未授权给该 CA。' });
      continue;
    }
    const caCert = getCACertificate(ca, draft.certificates);
    if (!caCert) {
      skipped.push({ certId: cert.id, name: cert.name, reason: `CA「${ca.name}」的证书缺失。` });
      continue;
    }
    const existingKey = cert.keyId ? draft.keys.find((item) => item.id === cert.keyId) : undefined;
    const mustCreateKey =
      policy.autoReissue ||
      cert.privateKey === 'missing' ||
      !existingKey ||
      existingKey.status === 'missing' ||
      existingKey.status === 'retired';
    if (!mustCreateKey && existingKey?.status === 'locked') {
      skipped.push({ certId: cert.id, name: cert.name, reason: '关联私钥已锁定，策略未启用重新生成密钥。' });
      continue;
    }
    let keySize: number;
    try {
      keySize = validateKeyChoice(template.keyAlgorithm, template.keySize);
    } catch {
      skipped.push({ certId: cert.id, name: cert.name, reason: '模板中的密钥算法参数无效。' });
      continue;
    }
    const storage = storageForKeychain(cert.keychain);
    if (mustCreateKey) {
      if (existingKey && existingKey.status !== 'missing' && existingKey.status !== 'retired') existingKey.status = 'retired';
      const newKey = createKeyRecord(draft, {
        name: cert.name,
        algorithm: template.keyAlgorithm,
        keySize,
        scope: '证书密钥',
        usage: usageForCategory(template.category),
        certId: cert.id,
        storage: storage.storage,
        protection: storage.protection,
        status: 'active',
        createdAt: nowIso,
        lastUsedAt: nowIso,
      });
      cert.keyId = newKey.id;
    } else if (existingKey) {
      existingKey.lastUsedAt = nowIso;
    }
    const notAfter = isoAt(now + template.defaultValidityDays * DAY_MS);
    cert.serial = generateSerial();
    cert.notBefore = nowIso;
    cert.notAfter = notAfter;
    cert.issuer = caCert.subject;
    cert.caId = ca.id;
    cert.rootCaId = caCert.rootCaId ?? ca.parentId;
    cert.chainIds = [...caCert.chainIds, cert.id];
    cert.templateId = template.id;
    cert.type = certificateTypeForCategory(template.category);
    cert.keyAlgorithm = template.keyAlgorithm;
    cert.keySize = keySize;
    cert.signatureAlgorithm = signatureAlgorithmFor(ca.keyAlgorithm, ca.keySize);
    cert.publicKeyAlgorithm = publicKeyAlgorithmFor(template.keyAlgorithm);
    cert.keyUsage = [...template.keyUsage];
    cert.eku = [...template.eku];
    cert.privateKey = 'present';
    cert.basicConstraints = { ca: false, critical: true };
    cert.trustBase = 'trusted';
    cert.trust = 'trusted';
    cert.trustSettings = allSystemTrust();
    cert.trustSource = '系统策略';
    cert.trustHistory = [
      {
        id: randomId('th'),
        at: nowIso,
        actor: AUTO_ACTOR,
        action: '自动续期',
        summary: `由策略「${policy.name}」触发，使用「${ca.name}」与「${template.name}」续期至 ${formatDate(notAfter)}；${mustCreateKey ? '已生成新密钥' : '沿用现有密钥'}。`,
        source: '系统策略',
      },
      ...cert.trustHistory,
    ];
    cert.renewedAt = nowIso;
    cert.renewCount = (cert.renewCount ?? 0) + 1;
    Object.assign(cert, restampCertificate(cert));
    renewed.push({ certId: cert.id, name: cert.name, notAfter });
    addAudit(draft, {
      category: 'automation',
      action: '自动续期证书',
      target: cert.name,
      targetId: cert.id,
      actor: AUTO_ACTOR,
      source: '自动续期',
      result: 'success',
      detail: `策略「${policy.name}」触发续期；使用「${ca.name}」与「${template.name}」，新到期日 ${formatDate(notAfter)}；${mustCreateKey ? '已生成新密钥' : '沿用现有密钥'}。`,
    });
  }
  policy.lastRunAt = nowIso;
  policy.nextRunAt = isoAt(now + DAY_MS);
  addAudit(draft, {
    category: 'automation',
    action: '执行自动续期策略',
    target: policy.name,
    targetId: policy.id,
    actor: AUTO_ACTOR,
    source: '自动续期',
    result: skipped.length > 0 ? 'warning' : 'success',
    detail: `扫描 ${matching.length} 张匹配证书，续期 ${renewed.length} 张，跳过 ${skipped.length} 张。${
      renewed.length > 0 ? `已续期：${renewed.map((item) => item.name).join('、')}。` : ''
    }${skipped.length > 0 ? `跳过：${skipped.map((item) => `${item.name}（${item.reason}）`).join('；')}。` : ''}`,
  });
  return { policyId: policy.id, policyName: policy.name, ranAt: nowIso, renewed, skipped };
}
