import type {
  AuditCategory,
  CertFilters,
  CertSortKey,
  CertStatusCode,
  CertTemplate,
  Certificate,
  CertificateAuthority,
  EffectiveTrust,
  KeyRecord,
  KeychainName,
  RenewalPolicy,
  TrustPolicy,
  TrustPurpose,
  VerificationCheck,
  VerificationResult,
} from '../types';
import {
  formatEkuList,
  formatKeyAlgorithm,
  formatKeyUsageList,
  signatureAlgorithmFor,
} from './certFactory';

export type Tone = 'success' | 'danger' | 'warning' | 'muted' | 'accent';

export const TRUST_PURPOSES: { key: TrustPurpose; label: string; short: string; description: string }[] = [
  { key: 'ssl', label: 'SSL / TLS', short: 'SSL/TLS', description: '验证网站、API 与内部服务的服务器证书。' },
  { key: 'smime', label: 'S/MIME', short: 'S/MIME', description: '验证电子邮件签名与加密证书。' },
  { key: 'codeSigning', label: '代码签名', short: '代码签名', description: '验证软件发布者与可执行文件签名。' },
  { key: 'clientAuth', label: '客户端认证', short: '客户端认证', description: '验证设备或用户访问内部系统时的客户端证书。' },
  {
    key: 'custom',
    label: '自定义信任策略',
    short: '自定义',
    description: '为内部应用或特定服务覆盖默认信任判断；任意用途设为“从不信任”都会使证书整体不受信任。',
  },
];

export const TRUST_PURPOSE_LABELS: Record<TrustPurpose, string> = {
  ssl: 'SSL / TLS',
  smime: 'S/MIME',
  codeSigning: '代码签名',
  clientAuth: '客户端认证',
  custom: '自定义信任策略',
};

export const OCSP_STATUS_META: Record<CertificateAuthority['ocsp']['status'], { label: string; tone: Tone }> = {
  ok: { label: '响应正常', tone: 'success' },
  stale: { label: '响应过期', tone: 'warning' },
  disabled: { label: '已停用', tone: 'muted' },
  external: { label: '外部维护', tone: 'muted' },
};

export const TRUST_POLICY_LABELS: Record<TrustPolicy, string> = {
  system: '使用系统默认',
  always: '始终信任',
  never: '从不信任',
};

export const TRUST_POLICIES: { value: TrustPolicy; label: string }[] = [
  { value: 'system', label: '系统默认' },
  { value: 'always', label: '始终信任' },
  { value: 'never', label: '从不信任' },
];

export const EFFECTIVE_TRUST_META: Record<EffectiveTrust, { label: string; tone: Tone }> = {
  trusted: { label: '受信任', tone: 'success' },
  untrusted: { label: '不受信任', tone: 'danger' },
  unknown: { label: '尚未评估', tone: 'muted' },
  expired: { label: '已过期', tone: 'danger' },
  revoked: { label: '已吊销', tone: 'danger' },
  notYetValid: { label: '尚未生效', tone: 'warning' },
};

export const CERT_STATUS_META: Record<CertStatusCode, { label: string; tone: Tone }> = {
  valid: { label: '有效', tone: 'success' },
  expiring: { label: '即将到期', tone: 'warning' },
  expired: { label: '已过期', tone: 'danger' },
  revoked: { label: '已吊销', tone: 'danger' },
  notYetValid: { label: '尚未生效', tone: 'warning' },
};

export type CAStatus = 'active' | 'expiring' | 'expired' | 'retired';

export const CA_STATUS_META: Record<CAStatus, { label: string; tone: Tone }> = {
  active: { label: '活动', tone: 'success' },
  expiring: { label: '即将到期', tone: 'warning' },
  expired: { label: '已过期', tone: 'danger' },
  retired: { label: '已退役', tone: 'muted' },
};

export const AUDIT_CATEGORY_META: Record<AuditCategory, { label: string; tone: Tone }> = {
  certificate: { label: '证书', tone: 'accent' },
  ca: { label: 'CA', tone: 'accent' },
  trust: { label: '信任', tone: 'warning' },
  key: { label: '密钥', tone: 'muted' },
  import: { label: '导入', tone: 'accent' },
  automation: { label: '自动续期', tone: 'success' },
  crl: { label: 'CRL / OCSP', tone: 'warning' },
  template: { label: '模板', tone: 'muted' },
  system: { label: '系统', tone: 'muted' },
};

export const REVOCATION_REASONS: { code: string; label: string; hint: string }[] = [
  { code: 'unspecified', label: '未指定', hint: '没有给出具体原因，适用于一般性吊销。' },
  { code: 'keyCompromise', label: '密钥泄露', hint: '私钥已泄露或被未授权方掌握，应立即停止信任。' },
  { code: 'cACompromise', label: 'CA 泄露', hint: '签发 CA 的私钥被泄露，通常需要吊销整个签发链。' },
  { code: 'affiliationChanged', label: '归属变更', hint: '证书主体与组织的隶属关系已经改变。' },
  { code: 'superseded', label: '证书已被替代', hint: '已由新证书替代，旧证书不再使用。' },
  { code: 'cessationOfOperation', label: '停止使用', hint: '证书对应的服务或设备已停止运行。' },
  { code: 'certificateHold', label: '暂停使用', hint: '暂时冻结证书，可在调查后恢复。' },
  { code: 'privilegeWithdrawn', label: '权限撤销', hint: '证书所声明的权限已被撤回。' },
];

export const KEY_STATUS_META: Record<KeyRecord['status'], { label: string; tone: Tone }> = {
  active: { label: '活动', tone: 'success' },
  locked: { label: '已锁定', tone: 'warning' },
  missing: { label: '缺失', tone: 'danger' },
  retired: { label: '已退役', tone: 'muted' },
};

export const PRIVATE_KEY_STATE_META: Record<Certificate['privateKey'], { label: string; tone: Tone }> = {
  present: { label: '已关联私钥', tone: 'success' },
  missing: { label: '缺少私钥', tone: 'danger' },
  external: { label: '外部 CA · 私钥不在本机', tone: 'muted' },
  hardware: { label: '硬件保护（HSM 模拟）', tone: 'success' },
};

const DAY_MS = 86_400_000;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDate(value: string | number, withTime = false): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const base = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${base} ${pad(date.getHours())}:${pad(date.getMinutes())}` : base;
}

export function formatDateTime(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${formatDate(date.getTime(), true)}:${pad(date.getSeconds())}`;
}

export function formatRelative(value: string | number, now = Date.now()): string {
  const diff = new Date(value).getTime() - now;
  const abs = Math.abs(diff);
  if (Number.isNaN(diff)) return '—';
  if (abs < 60_000) return diff >= 0 ? '即将' : '刚刚';
  if (abs < 3_600_000) return `${Math.round(abs / 60_000)} 分钟${diff >= 0 ? '后' : '前'}`;
  if (abs < DAY_MS) return `${Math.round(abs / 3_600_000)} 小时${diff >= 0 ? '后' : '前'}`;
  if (abs < 30 * DAY_MS) return `${Math.round(abs / DAY_MS)} 天${diff >= 0 ? '后' : '前'}`;
  return formatDate(value);
}

export function daysUntil(value: string, now = Date.now()): number {
  return Math.ceil((new Date(value).getTime() - now) / DAY_MS);
}

export function getCertStatus(cert: Certificate, now = Date.now()): CertStatusCode {
  if (cert.revoked) return 'revoked';
  const expires = new Date(cert.notAfter).getTime();
  const starts = new Date(cert.notBefore).getTime();
  if (expires < now) return 'expired';
  if (starts > now) return 'notYetValid';
  if (Math.ceil((expires - now) / DAY_MS) <= 30) return 'expiring';
  return 'valid';
}

export function getEffectiveTrust(cert: Certificate, now = Date.now()): EffectiveTrust {
  if (cert.revoked) return 'revoked';
  if (new Date(cert.notAfter).getTime() < now) return 'expired';
  if (new Date(cert.notBefore).getTime() > now) return 'notYetValid';
  return cert.trust;
}

export interface CertWarning {
  tone: 'danger' | 'warning' | 'success';
  text: string;
}

export function getCertWarnings(cert: Certificate, now = Date.now()): CertWarning[] {
  const warnings: CertWarning[] = [];
  const status = getCertStatus(cert, now);
  if (cert.revoked) {
    warnings.push({
      tone: 'danger',
      text: `已于 ${formatDate(cert.revoked.at)} 吊销（${cert.revoked.reasonLabel}）`,
    });
  } else if (status === 'expired') {
    warnings.push({ tone: 'danger', text: `证书已过期 ${Math.abs(daysUntil(cert.notAfter, now))} 天` });
  } else if (status === 'notYetValid') {
    warnings.push({ tone: 'warning', text: `证书尚未生效，将于 ${formatDate(cert.notBefore)} 生效` });
  } else if (status === 'expiring') {
    warnings.push({ tone: 'warning', text: `将在 ${daysUntil(cert.notAfter, now)} 天后到期` });
  }

  if (!cert.revoked && status !== 'expired' && cert.trust === 'untrusted') {
    warnings.push({ tone: 'danger', text: '证书链不受信任，请检查签发者与信任策略' });
  } else if (!cert.revoked && status !== 'expired' && cert.trust === 'unknown') {
    warnings.push({ tone: 'warning', text: '信任状态尚未评估，证书不会被系统自动信任' });
  }

  if (cert.privateKey === 'missing' && cert.certKind === 'leaf') {
    warnings.push({ tone: 'warning', text: '缺少私钥，无法用于 TLS 握手或代码签名' });
  }

  if (warnings.length === 0) warnings.push({ tone: 'success', text: '未发现关键问题' });
  return warnings;
}

export const SELECTION_ALL = 'all';

export const SELECTION_LABELS: Record<string, string> = {
  all: '所有证书',
  'keychain:login': '登录钥匙串',
  'keychain:local': '本地钥匙串',
  'keychain:system': '系统钥匙串',
  'keychain:system-root': '系统根证书',
  'ca:root': '根 CA',
  'ca:intermediate': '中间 CA',
  'ca:public': '公共 CA',
  'ca:internal': '内部 CA',
  'smart:expiring': '即将到期',
  'smart:expired': '已过期',
  'smart:untrusted': '不受信任',
  'smart:revoked': '已吊销',
  'smart:missing-key': '缺少私钥',
};

const KEYCHAIN_SELECTIONS: Record<string, Certificate['keychain']> = {
  'keychain:login': '登录',
  'keychain:local': '本地',
  'keychain:system': '系统',
  'keychain:system-root': '系统根证书',
};

const CA_CATEGORY_SELECTIONS: Record<string, NonNullable<Certificate['caCategory']>> = {
  'ca:root': 'root',
  'ca:intermediate': 'intermediate',
  'ca:public': 'public',
  'ca:internal': 'internal',
};

export function matchesSelection(cert: Certificate, selection: string, now = Date.now()): boolean {
  if (selection === SELECTION_ALL) return true;
  if (selection in KEYCHAIN_SELECTIONS) return cert.keychain === KEYCHAIN_SELECTIONS[selection];
  if (selection in CA_CATEGORY_SELECTIONS) return cert.caCategory === CA_CATEGORY_SELECTIONS[selection];
  switch (selection) {
    case 'smart:expiring':
      return getCertStatus(cert, now) === 'expiring';
    case 'smart:expired':
      return getCertStatus(cert, now) === 'expired';
    case 'smart:untrusted':
      return getEffectiveTrust(cert, now) === 'untrusted';
    case 'smart:revoked':
      return Boolean(cert.revoked);
    case 'smart:missing-key':
      return cert.privateKey === 'missing' && cert.certKind === 'leaf';
    default:
      return true;
  }
}

function certHaystack(cert: Certificate, now: number): string {
  const status = getCertStatus(cert, now);
  const trust = getEffectiveTrust(cert, now);
  return [
    cert.name,
    cert.type,
    cert.subject,
    cert.issuer,
    cert.serial,
    cert.keychain,
    formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize),
    cert.san.join(' '),
    EFFECTIVE_TRUST_META[trust].label,
    CERT_STATUS_META[status].label,
    formatKeyUsageList(cert.keyUsage),
    formatEkuList(cert.eku),
  ]
    .join(' ')
    .toLowerCase();
}

export function filterCertificates(
  certs: Certificate[],
  args: { selection: string; query: string; filters: CertFilters; now?: number },
): Certificate[] {
  const now = args.now ?? Date.now();
  const tokens = args.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return certs.filter((cert) => {
    if (!matchesSelection(cert, args.selection, now)) return false;
    const trust = getEffectiveTrust(cert, now);
    if (args.filters.trust.length > 0 && !args.filters.trust.includes(trust)) return false;
    if (args.filters.types.length > 0 && !args.filters.types.includes(cert.type)) return false;
    if (args.filters.keychains.length > 0 && !args.filters.keychains.includes(cert.keychain)) return false;
    if (tokens.length > 0) {
      const haystack = certHaystack(cert, now);
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
}

const TRUST_SORT_RANK: Record<EffectiveTrust, number> = {
  revoked: 0,
  untrusted: 1,
  expired: 2,
  notYetValid: 3,
  unknown: 4,
  trusted: 5,
};

function sortValue(cert: Certificate, key: CertSortKey, now: number): string | number {
  switch (key) {
    case 'name':
      return cert.name;
    case 'type':
      return cert.type;
    case 'subject':
      return cert.subject;
    case 'issuer':
      return cert.issuer;
    case 'validity':
      return new Date(cert.notAfter).getTime();
    case 'daysRemaining':
      return daysUntil(cert.notAfter, now);
    case 'trust':
      return TRUST_SORT_RANK[getEffectiveTrust(cert, now)];
    case 'keyAlgorithm':
      return formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize);
    case 'keychain':
      return cert.keychain;
  }
}

export function sortCertificates(
  certs: Certificate[],
  key: CertSortKey,
  direction: 'asc' | 'desc',
  now = Date.now(),
): Certificate[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...certs].sort((a, b) => {
    const va = sortValue(a, key, now);
    const vb = sortValue(b, key, now);
    let result: number;
    if (typeof va === 'number' && typeof vb === 'number') {
      result = va - vb;
    } else {
      result = String(va).localeCompare(String(vb), 'zh-CN', { numeric: true, sensitivity: 'base' });
    }
    if (result === 0) result = a.name.localeCompare(b.name, 'zh-CN');
    return result * factor;
  });
}

export function getChainCertificates(cert: Certificate, certs: Certificate[]): Certificate[] {
  const byId = new Map(certs.map((item) => [item.id, item]));
  const ids = cert.chainIds.length > 0 ? cert.chainIds : [cert.id];
  const chain = ids.map((id) => byId.get(id)).filter((item): item is Certificate => Boolean(item));
  if (!chain.some((item) => item.id === cert.id)) chain.push(cert);
  return chain;
}

export function getIssuingCA(cert: Certificate, cas: CertificateAuthority[]): CertificateAuthority | undefined {
  if (cert.caId) return cas.find((ca) => ca.id === cert.caId);
  return cas.find((ca) => ca.certId === cert.id);
}

function chainHasExpired(cert: Certificate, certs: Certificate[], now: number): Certificate[] {
  return getChainCertificates(cert, certs).filter(
    (item) => getCertStatus(item, now) === 'expired' || new Date(item.notAfter).getTime() < now,
  );
}

export function verifyCertificate(
  cert: Certificate,
  certs: Certificate[],
  cas: CertificateAuthority[],
  now = Date.now(),
): VerificationResult {
  const chain = getChainCertificates(cert, certs);
  const checks: VerificationCheck[] = [];
  const selfStatus = getCertStatus(cert, now);

  // 1. Validity
  const expiredChain = chainHasExpired(cert, certs, now);
  const notYetChain = chain.filter((item) => new Date(item.notBefore).getTime() > now);
  const expiringChain = chain.filter((item) => getCertStatus(item, now) === 'expiring');
  if (selfStatus === 'expired' || expiredChain.length > 0) {
    const names = expiredChain.length > 0 ? expiredChain.map((item) => `「${item.name}」`).join('、') : `「${cert.name}」`;
    checks.push({ id: 'validity', label: '检查有效期', status: 'fail', detail: `链中证书 ${names} 已过期。` });
  } else if (selfStatus === 'notYetValid' || notYetChain.length > 0) {
    const target = notYetChain[0] ?? cert;
    checks.push({
      id: 'validity',
      label: '检查有效期',
      status: 'fail',
      detail: `「${target.name}」尚未生效，生效时间为 ${formatDate(target.notBefore, true)}。`,
    });
  } else if (expiringChain.length > 0) {
    const soonest = expiringChain.reduce((a, b) => (daysUntil(a.notAfter, now) <= daysUntil(b.notAfter, now) ? a : b));
    checks.push({
      id: 'validity',
      label: '检查有效期',
      status: 'warn',
      detail: `链上 ${chain.length} 张证书均在有效期内，但「${soonest.name}」将在 ${daysUntil(soonest.notAfter, now)} 天后到期。`,
    });
  } else {
    checks.push({
      id: 'validity',
      label: '检查有效期',
      status: 'pass',
      detail: `链上 ${chain.length} 张证书均处于有效期内，最近到期日为 ${formatDate(cert.notAfter)}。`,
    });
  }

  // 2. Signature chain (simulated)
  if (cert.certKind === 'root') {
    checks.push({
      id: 'signature',
      label: '检查签名',
      status: 'pass',
      detail: '自签名根证书：签名值与公钥在本地模拟校验中匹配。',
    });
  } else {
    const issuerCert = chain.length >= 2 ? chain[chain.length - 2] : undefined;
    if (!issuerCert) {
      checks.push({
        id: 'signature',
        label: '检查签名',
        status: 'fail',
        detail: '证书链中缺少签发者证书，无法验证签名。',
      });
    } else if (issuerCert.subject !== cert.issuer) {
      checks.push({
        id: 'signature',
        label: '检查签名',
        status: 'fail',
        detail: `签发者名称不匹配：证书记录为「${cert.issuer}」，链中签发者为「${issuerCert.subject}」。`,
      });
    } else if (new Date(issuerCert.notAfter).getTime() < now) {
      checks.push({
        id: 'signature',
        label: '检查签名',
        status: 'fail',
        detail: `签发 CA「${issuerCert.name}」已过期，签名链不再受信。`,
      });
    } else {
      checks.push({
        id: 'signature',
        label: '检查签名',
        status: 'pass',
        detail: `签名链完整（共 ${chain.length} 级），由「${issuerCert.name}」签发（${signatureAlgorithmFor(
          issuerCert.keyAlgorithm,
          issuerCert.keySize,
        )}，本地模拟校验）。`,
      });
    }
  }

  // 3. Trust anchor
  const rootCert = chain[0];
  if (!rootCert) {
    checks.push({ id: 'anchor', label: '检查信任锚', status: 'fail', detail: '无法定位根证书与信任锚。' });
  } else if (getCertStatus(rootCert, now) === 'expired') {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'fail',
      detail: `根证书「${rootCert.name}」已过期，不能作为有效信任锚。`,
    });
  } else if (rootCert.trustBase !== 'trusted') {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'fail',
      detail: `根证书「${rootCert.name}」不在受信任的系统根证书中。`,
    });
  } else if (cert.trust === 'untrusted') {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'fail',
      detail:
        cert.trustSource === '管理员覆盖'
          ? `信任锚为「${rootCert.name}」，但管理员信任策略将证书标记为不受信任。`
          : `信任锚为「${rootCert.name}」，但当前策略不接受该证书链。`,
    });
  } else if (cert.trust === 'unknown') {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'warn',
      detail: `信任锚为「${rootCert.name}」，但该证书尚未完成信任评估。`,
    });
  } else {
    checks.push({
      id: 'anchor',
      label: '检查信任锚',
      status: 'pass',
      detail: `信任锚为「${rootCert.name}」，位于${rootCert.keychain === '系统根证书' ? '系统根证书' : '受管 CA'}存储中。`,
    });
  }

  // 4. Revocation
  const revokedInChain = chain.filter((item) => item.revoked);
  if (cert.revoked) {
    checks.push({
      id: 'revocation',
      label: '检查吊销状态',
      status: 'fail',
      detail: `证书已于 ${formatDate(cert.revoked.at, true)} 吊销，原因：${cert.revoked.reasonLabel}（${cert.revoked.reasonCode}）。`,
    });
  } else if (revokedInChain.length > 0) {
    const hit = revokedInChain[0];
    checks.push({
      id: 'revocation',
      label: '检查吊销状态',
      status: 'fail',
      detail: `证书链中的「${hit.name}」已被吊销，整条链不再受信。`,
    });
  } else {
    const ca = getIssuingCA(cert, cas);
    if (!ca) {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'warn',
        detail: '未找到签发 CA 的 CRL / OCSP 配置，无法确认吊销状态。',
      });
    } else if (!ca.managed) {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'warn',
        detail: `外部 CA「${ca.name}」的吊销状态由签发者维护，本地原型未连接其 OCSP / CRL 服务。`,
      });
    } else if (!ca.ocsp.enabled && new Date(ca.crl.nextUpdateAt).getTime() < now) {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'warn',
        detail: `CRL #${ca.crl.number} 已超过下次更新时间（${formatDate(ca.crl.nextUpdateAt)}），且 OCSP 响应器已停用。`,
      });
    } else if (new Date(ca.crl.nextUpdateAt).getTime() < now) {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'warn',
        detail: `OCSP 响应为 good，但本地 CRL #${ca.crl.number} 已超过下次更新时间（${formatDate(ca.crl.nextUpdateAt)}），建议重新生成 CRL。`,
      });
    } else if (!ca.ocsp.enabled) {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'warn',
        detail: `CRL #${ca.crl.number} 在有效期内，但 OCSP 响应器已停用，仅验证 CRL。`,
      });
    } else {
      checks.push({
        id: 'revocation',
        label: '检查吊销状态',
        status: 'pass',
        detail: `CRL #${ca.crl.number} 在有效期内（下次更新 ${formatDate(ca.crl.nextUpdateAt)}）；OCSP 响应为 good。`,
      });
    }
  }

  const overall: VerificationResult['overall'] = checks.some((item) => item.status === 'fail')
    ? 'fail'
    : checks.some((item) => item.status === 'warn')
      ? 'warn'
      : 'pass';
  return { certId: cert.id, checkedAt: new Date(now).toISOString(), checks, overall };
}

export function getCAStatus(ca: CertificateAuthority, now = Date.now()): CAStatus {
  if (ca.retired) return 'retired';
  if (new Date(ca.notAfter).getTime() < now) return 'expired';
  if (daysUntil(ca.notAfter, now) <= 60) return 'expiring';
  return 'active';
}

export function getChildCAs(cas: CertificateAuthority[], caId: string): CertificateAuthority[] {
  return cas.filter((ca) => ca.parentId === caId);
}

export function getAncestorCAs(ca: CertificateAuthority, cas: CertificateAuthority[]): CertificateAuthority[] {
  const result: CertificateAuthority[] = [ca];
  const seen = new Set([ca.id]);
  let cursor = ca;
  while (cursor.parentId) {
    const parent = cas.find((item) => item.id === cursor.parentId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    result.unshift(parent);
    cursor = parent;
  }
  return result;
}

export function getCACertificate(ca: CertificateAuthority, certs: Certificate[]): Certificate | undefined {
  return certs.find((cert) => cert.id === ca.certId);
}

export interface IssuedRow {
  cert: Certificate;
  role: 'leaf' | 'intermediate';
}

export function getIssuedByCA(
  ca: CertificateAuthority,
  cas: CertificateAuthority[],
  certs: Certificate[],
): IssuedRow[] {
  const rows: IssuedRow[] = [];
  for (const cert of certs) {
    if (cert.certKind === 'leaf' && cert.caId === ca.id) rows.push({ cert, role: 'leaf' });
  }
  for (const child of getChildCAs(cas, ca.id)) {
    const cert = getCACertificate(child, certs);
    if (cert) rows.push({ cert, role: 'intermediate' });
  }
  return rows.sort((a, b) => a.cert.name.localeCompare(b.cert.name, 'zh-CN'));
}

export function getPendingRevocations(certs: Certificate[], caId: string): Certificate[] {
  return certs.filter((cert) => cert.certKind === 'leaf' && cert.caId === caId && cert.revoked && !cert.revoked.published);
}

export function getRevokedLeavesForCA(certs: Certificate[], caId: string): Certificate[] {
  return certs.filter((cert) => cert.certKind === 'leaf' && cert.caId === caId && cert.revoked);
}

export function getTemplatesForCA(templates: CertTemplate[], caId: string): CertTemplate[] {
  return templates.filter((template) => template.enabled && template.allowedCaIds.includes(caId));
}

export function getTemplateUsage(templateId: string, certs: Certificate[]): number {
  return certs.filter((cert) => cert.certKind === 'leaf' && cert.templateId === templateId).length;
}

export function templateCategoryUsesKeyEncipherment(category: CertTemplate['category']): boolean {
  return category === 'tls-server' || category === 'smime';
}

export interface KeyStats {
  total: number;
  active: number;
  locked: number;
  missing: number;
  retired: number;
  hsm: number;
}

export function getKeyStats(keys: KeyRecord[]): KeyStats {
  return {
    total: keys.length,
    active: keys.filter((key) => key.status === 'active').length,
    locked: keys.filter((key) => key.status === 'locked').length,
    missing: keys.filter((key) => key.status === 'missing').length,
    retired: keys.filter((key) => key.status === 'retired').length,
    hsm: keys.filter((key) => /HSM|PKCS#11/i.test(`${key.storage} ${key.protection}`)).length,
  };
}

export function policyMatchesCert(policy: RenewalPolicy, cert: Certificate): boolean {
  if (policy.filter.templateId && cert.templateId !== policy.filter.templateId) return false;
  if (policy.filter.caId && cert.caId !== policy.filter.caId) return false;
  if (policy.filter.keychain && cert.keychain !== policy.filter.keychain) return false;
  return cert.certKind === 'leaf';
}

export function getPolicyCerts(policy: RenewalPolicy, certs: Certificate[]): Certificate[] {
  return certs.filter((cert) => policyMatchesCert(policy, cert));
}

export function getPolicyScopeLabel(
  policy: RenewalPolicy,
  templates: CertTemplate[],
  cas: CertificateAuthority[],
): string {
  const parts: string[] = [];
  if (policy.filter.templateId) {
    parts.push(templates.find((template) => template.id === policy.filter.templateId)?.name ?? '未知模板');
  } else {
    parts.push('所有模板');
  }
  if (policy.filter.caId) {
    parts.push(cas.find((ca) => ca.id === policy.filter.caId)?.name ?? '未知 CA');
  } else {
    parts.push('任何 CA');
  }
  if (policy.filter.keychain) parts.push(`${policy.filter.keychain}钥匙串`);
  return parts.join(' · ');
}

export function getUpcomingCerts(certs: Certificate[], now = Date.now()): Certificate[] {
  return certs
    .filter((cert) => {
      if (cert.certKind !== 'leaf' || cert.revoked) return false;
      const status = getCertStatus(cert, now);
      return status === 'expiring' || status === 'expired';
    })
    .sort((a, b) => daysUntil(a.notAfter, now) - daysUntil(b.notAfter, now));
}

export function certCanBeRevoked(cert: Certificate): boolean {
  return cert.certKind === 'leaf' && !cert.revoked;
}

export function certCanBeManaged(cert: Certificate): boolean {
  return cert.certKind === 'leaf';
}

export function getTypeOptions(certs: Certificate[]): string[] {
  return Array.from(new Set(certs.map((cert) => cert.type))).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function getKeychainOptions(certs: Certificate[]): Certificate['keychain'][] {
  const order: Certificate['keychain'][] = ['登录', '本地', '系统', '系统根证书'];
  return order.filter((item) => certs.some((cert) => cert.keychain === item));
}

export function countActivePolicies(policies: RenewalPolicy[]): number {
  return policies.filter((policy) => policy.enabled).length;
}

export function shortSerial(serial: string, head = 8, tail = 5): string {
  if (serial.length <= head + tail + 1) return serial;
  return `${serial.slice(0, head)}…${serial.slice(-tail)}`;
}

/**
 * 钥匙串是本地演示环境的隐喻；连接 UCM 后同一字段用于表示证书在 UCM 中的层级类别。
 */
export function keychainDisplayLabel(keychain: KeychainName, remote = false): string {
  if (!remote) return keychain === '系统根证书' ? '系统根证书' : `${keychain}钥匙串`;
  if (keychain === '系统根证书') return '根 CA';
  if (keychain === '系统') return '中间 CA';
  if (keychain === '本地') return '其他证书';
  return '终端证书';
}

export function selectionDisplayLabel(selection: string, remote = false): string {
  const label = SELECTION_LABELS[selection] ?? '所有证书';
  if (!remote) return label;
  const remoteLabels: Record<string, string> = {
    'keychain:login': '终端证书',
    'keychain:local': '其他证书',
    'keychain:system': '中间 CA',
    'keychain:system-root': '根 CA',
  };
  return remoteLabels[selection] ?? label;
}
