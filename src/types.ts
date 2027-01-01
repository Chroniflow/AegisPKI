export type Theme = 'light' | 'dark';
export type Density = 'compact' | 'comfortable';

export type KeyAlgorithm = 'RSA' | 'ECDSA' | 'Ed25519' | 'Ed448' | 'ML-DSA' | 'Other';
export type CertKind = 'root' | 'intermediate' | 'leaf';
export type CertCategory = 'root' | 'intermediate' | 'public' | 'internal';
export type KeychainName = '登录' | '本地' | '系统' | '系统根证书';
export type PrivateKeyState = 'present' | 'missing' | 'external' | 'hardware';

export type TrustPurpose = 'ssl' | 'smime' | 'codeSigning' | 'clientAuth' | 'custom';
export type TrustPolicy = 'system' | 'always' | 'never';
export type TrustBase = 'trusted' | 'untrusted' | 'unknown';
export type EffectiveTrust = 'trusted' | 'untrusted' | 'unknown' | 'expired' | 'revoked' | 'notYetValid';
export type CertStatusCode = 'valid' | 'expiring' | 'expired' | 'revoked' | 'notYetValid';

export type ViewKey = 'certificates' | 'ca' | 'keys' | 'audit' | 'automation' | 'backend';
export type CaTab = 'authorities' | 'templates' | 'crl';
export type DetailTab = 'overview' | 'chain' | 'extensions' | 'trust' | 'key';
export type CaDetailTab = 'overview' | 'issued' | 'revocation' | 'config';

export type CertSortKey =
  | 'name'
  | 'type'
  | 'subject'
  | 'issuer'
  | 'validity'
  | 'daysRemaining'
  | 'trust'
  | 'keyAlgorithm'
  | 'keychain';

export type CertColumnKey = CertSortKey;

export interface CertFilters {
  trust: EffectiveTrust[];
  types: string[];
  keychains: KeychainName[];
}

export interface X509Extension {
  oid: string;
  name: string;
  critical: boolean;
  value: string;
}

export interface TrustHistoryEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  summary: string;
  source: '系统策略' | '管理员覆盖';
}

export interface RevocationInfo {
  at: string;
  reasonCode: string;
  reasonLabel: string;
  by: string;
  note?: string;
  published: boolean;
}

export interface Certificate {
  id: string;
  /** UCM 等外部后端中的对象 id；本地演示数据没有该字段。 */
  backendRef?: string;
  name: string;
  type: string;
  certKind: CertKind;
  caCategory?: CertCategory;
  subject: string;
  subjectCN: string;
  issuer: string;
  serial: string;
  notBefore: string;
  notAfter: string;
  trustBase: TrustBase;
  trust: TrustBase;
  keychain: KeychainName;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  signatureAlgorithm: string;
  publicKeyAlgorithm: string;
  privateKey: PrivateKeyState;
  keyId?: string;
  san: string[];
  basicConstraints: { ca: boolean; critical: boolean; pathLen?: number };
  keyUsage: string[];
  eku: string[];
  extensions: X509Extension[];
  fingerprintSha256: string;
  fingerprintSha1: string;
  pem: string;
  asn1: string;
  revoked?: RevocationInfo;
  trustSettings: Record<TrustPurpose, TrustPolicy>;
  trustSource: '系统策略' | '管理员覆盖';
  trustHistory: TrustHistoryEntry[];
  templateId?: string;
  caId?: string;
  rootCaId?: string;
  chainIds: string[];
  createdAt: string;
  renewedAt?: string;
  renewCount?: number;
  replacedBy?: string;
  replaces?: string;
  imported?: boolean;
}

export interface CRLConfig {
  number: number;
  lastGeneratedAt: string;
  nextUpdateAt: string;
  distributionPoint: string;
}

export interface OCSPConfig {
  enabled: boolean;
  url: string;
  lastCheckedAt?: string;
  status: 'ok' | 'stale' | 'disabled' | 'external';
  requests24h: number;
}

export interface CertificateAuthority {
  id: string;
  /** UCM 等外部后端中的 CA id。 */
  backendRef?: string;
  name: string;
  kind: 'root' | 'intermediate';
  managed: boolean;
  external?: boolean;
  parentId?: string;
  certId: string;
  description: string;
  organization: string;
  country: string;
  notBefore: string;
  notAfter: string;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  keyId?: string;
  privateKeyState: PrivateKeyState;
  keyStorage: string;
  keyProtection: string;
  pathLen: number;
  maxValidityDays: number;
  crl: CRLConfig;
  ocsp: OCSPConfig;
  createdAt: string;
  retired?: boolean;
  retiredAt?: string;
  supersededBy?: string;
  rotatedFrom?: string;
  /** UCM 离线 CA 暂不能签发新证书。 */
  offline?: boolean;
}

export type TemplateCategory = 'tls-server' | 'tls-client' | 'smime' | 'code-signing' | 'custom';

export interface CertTemplate {
  id: string;
  backendRef?: string;
  name: string;
  description: string;
  category: TemplateCategory;
  keyUsage: string[];
  eku: string[];
  defaultValidityDays: number;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  allowedCaIds: string[];
  enabled: boolean;
  builtin: boolean;
}

export type KeyStatus = 'active' | 'locked' | 'missing' | 'retired';

export interface KeyRecord {
  id: string;
  backendRef?: string;
  name: string;
  algorithm: KeyAlgorithm;
  keySize: number;
  scope: '证书密钥' | 'CA 私钥';
  usage: string;
  certId?: string;
  caId?: string;
  storage: string;
  protection: string;
  status: KeyStatus;
  version: number;
  createdAt: string;
  lastUsedAt?: string;
  rotatedAt?: string;
  fingerprintSha256: string;
  publicKeyPem: string;
}

export type AuditCategory =
  | 'certificate'
  | 'ca'
  | 'trust'
  | 'key'
  | 'import'
  | 'automation'
  | 'crl'
  | 'template'
  | 'system';

export interface AuditEntry {
  id: string;
  at: string;
  category: AuditCategory;
  action: string;
  target: string;
  targetId?: string;
  actor: string;
  source: '手动操作' | '自动续期' | '系统';
  result: 'success' | 'warning' | 'failure';
  detail: string;
}

export interface RenewalPolicy {
  id: string;
  name: string;
  description: string;
  filter: {
    templateId?: string;
    caId?: string;
    keychain?: KeychainName;
  };
  renewBeforeDays: number;
  enabled: boolean;
  autoReissue: boolean;
  createdAt: string;
  lastRunAt?: string;
  nextRunAt: string;
}

export interface AppData {
  schemaVersion: number;
  certificates: Certificate[];
  cas: CertificateAuthority[];
  templates: CertTemplate[];
  keys: KeyRecord[];
  audit: AuditEntry[];
  policies: RenewalPolicy[];
}

export interface VerificationCheck {
  id: 'validity' | 'signature' | 'anchor' | 'revocation';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface VerificationResult {
  certId: string;
  checkedAt: string;
  checks: VerificationCheck[];
  overall: 'pass' | 'warn' | 'fail';
}

export interface RenewArgs {
  certId: string;
  caId: string;
  templateId: string;
  validityDays: number;
  mode: 'renew' | 'reissue';
  csrFingerprint?: string;
}

export interface RenewResult {
  certId: string;
  createdNew: boolean;
  serial: string;
  notAfter: string;
}

export interface IssueArgs {
  caId: string;
  templateId: string;
  commonName: string;
  organization: string;
  organizationalUnit?: string;
  country?: string;
  san: string[];
  validityDays: number;
  keychain: KeychainName;
}

export interface CreateCAArgs {
  kind: 'root' | 'intermediate';
  name: string;
  organization: string;
  country: string;
  validityYears: number;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  storage: 'hsm' | 'encrypted' | 'system';
  pathLen: number;
  parentId?: string;
  templateIds: string[];
  description?: string;
}

export interface RotateCAArgs {
  caId: string;
  validityYears: number;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  storage: 'hsm' | 'encrypted' | 'system';
}

export interface CreateTemplateArgs {
  name: string;
  description: string;
  category: TemplateCategory;
  keyUsage: string[];
  eku: string[];
  defaultValidityDays: number;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  allowedCaIds: string[];
  enabled: boolean;
}

export interface GenerateCRLResult {
  caId: string;
  caName: string;
  number: number;
  entries: number;
  nextUpdateAt: string;
}

export interface OcspResult {
  certId: string;
  serial: string;
  status: 'good' | 'revoked' | 'unknown';
  statusLabel: string;
  detail: string;
  caName?: string;
  responder: string;
  producedAt: string;
  thisUpdate: string;
  nextUpdate: string;
}

export interface PolicyRunResult {
  policyId: string;
  policyName: string;
  ranAt: string;
  renewed: { certId: string; name: string; notAfter: string }[];
  skipped: { certId: string; name: string; reason: string }[];
}

export interface CreateKeyArgs {
  name: string;
  algorithm: KeyAlgorithm;
  keySize: number;
  storage: string;
  protection: string;
  usage: string;
}

export interface CAResult {
  caId: string;
  certId: string;
  name: string;
  notAfter: string;
}

export interface IssueResult {
  certId: string;
  caId: string;
}

export interface CASettingsPatch {
  pathLen?: number;
  maxValidityDays?: number;
  ocspEnabled?: boolean;
  ocspUrl?: string;
  description?: string;
  templateIds?: string[];
}

export interface PolicyInput {
  name: string;
  description: string;
  filter: RenewalPolicy['filter'];
  renewBeforeDays: number;
  enabled: boolean;
  autoReissue: boolean;
}

export type BackendType = 'demo' | 'ucm';
export type BackendAuthMode = 'apiKey' | 'password';

/** 浏览器可见的后端配置；密钥字段永远不会返回。 */
export interface BackendPublicConfig {
  type: BackendType;
  displayName: string;
  baseUrl: string;
  httpUrl: string;
  authMode: BackendAuthMode;
  username: string;
  verifyTls: boolean;
  timeoutMs: number;
  apiKeyConfigured: boolean;
  passwordConfigured: boolean;
  configured: boolean;
}

/** 提交给网关的配置；密钥留空时由服务端保留旧值。 */
export interface BackendConfigInput {
  type: BackendType;
  displayName?: string;
  baseUrl?: string;
  httpUrl?: string;
  authMode?: BackendAuthMode;
  username?: string;
  apiKey?: string;
  password?: string;
  verifyTls?: boolean;
  timeoutMs?: number;
}

export interface BackendTestResult {
  ok: boolean;
  backendType?: BackendType;
  message?: string;
  version?: string;
  service?: string;
  fipsActive?: boolean;
  baseUrl?: string;
  authMode?: string;
  user?: { id?: number; username?: string; role?: string } | null;
  role?: string | null;
  authMethod?: string;
  permissions?: string[];
  apiKey?: { id?: number; name?: string; expires_at?: string | null } | null;
  warnings?: string[];
}

export interface BackendSnapshotMeta {
  backendType: 'ucm';
  backendVersion: string;
  baseUrl: string;
  httpUrl: string;
  displayName: string;
  generatedAt: string;
  user?: { id?: number; username?: string; role?: string } | null;
  role?: string | null;
  authMode?: string;
  permissions: string[];
  warnings: string[];
  counts: {
    certificates: number;
    certificateAuthorities: number;
    templates: number;
    keys: number;
    audit: number;
  };
}

export interface BackendSnapshot {
  data: AppData;
  meta: BackendSnapshotMeta;
}
