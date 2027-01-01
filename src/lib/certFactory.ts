import type {
  Certificate,
  CertTemplate,
  KeyAlgorithm,
  TemplateCategory,
  TrustPolicy,
  TrustPurpose,
  X509Extension,
} from '../types';

export const SIMULATION_BANNER = '# AEGIS-PKI SIMULATION — 非真实密码学材料，仅用于界面原型';

export const KEY_USAGE_LABELS: Record<string, string> = {
  digitalSignature: '数字签名',
  nonRepudiation: '不可否认',
  keyEncipherment: '密钥加密',
  dataEncipherment: '数据加密',
  keyAgreement: '密钥协商',
  keyCertSign: '证书签名',
  cRLSign: 'CRL 签名',
  encipherOnly: '仅加密',
  decipherOnly: '仅解密',
};

export const KEY_USAGE_OIDS: Record<string, string> = {
  digitalSignature: '2.5.29.15.0',
  nonRepudiation: '2.5.29.15.1',
  keyEncipherment: '2.5.29.15.2',
  dataEncipherment: '2.5.29.15.3',
  keyAgreement: '2.5.29.15.4',
  keyCertSign: '2.5.29.15.5',
  cRLSign: '2.5.29.15.6',
  encipherOnly: '2.5.29.15.7',
  decipherOnly: '2.5.29.15.8',
};

export const EKU_LABELS: Record<string, string> = {
  serverAuth: 'TLS 服务器认证',
  clientAuth: 'TLS 客户端认证',
  codeSigning: '代码签名',
  emailProtection: '电子邮件保护',
  timeStamping: '时间戳',
  ocspSigning: 'OCSP 签名',
};

export const EKU_OIDS: Record<string, string> = {
  serverAuth: '1.3.6.1.5.5.7.3.1',
  clientAuth: '1.3.6.1.5.5.7.3.2',
  codeSigning: '1.3.6.1.5.5.7.3.3',
  emailProtection: '1.3.6.1.5.5.7.3.4',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  ocspSigning: '1.3.6.1.5.5.7.3.9',
};

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  'tls-server': 'TLS 服务器',
  'tls-client': 'TLS 客户端',
  smime: 'S/MIME',
  'code-signing': '代码签名',
  custom: '自定义',
};

export function keyUsageLabel(key: string): string {
  return KEY_USAGE_LABELS[key] ?? key;
}

export function ekuLabel(key: string): string {
  return EKU_LABELS[key] ?? key;
}

export function formatKeyUsageList(list: string[]): string {
  return list.length ? list.map(keyUsageLabel).join('、') : '无';
}

export function formatEkuList(list: string[]): string {
  return list.length ? list.map(ekuLabel).join('、') : '无';
}

export function formatKeyAlgorithm(algorithm: KeyAlgorithm, keySize: number): string {
  if (algorithm === 'RSA') return `RSA ${keySize}`;
  if (algorithm === 'ECDSA') return `ECDSA P-${keySize}`;
  if (algorithm === 'Ed25519') return 'Ed25519';
  if (algorithm === 'Ed448') return 'Ed448';
  if (algorithm === 'ML-DSA') return `ML-DSA-${keySize}`;
  return '其他算法';
}

export function signatureAlgorithmFor(algorithm: KeyAlgorithm, keySize: number): string {
  if (algorithm === 'RSA') return keySize >= 4096 ? 'SHA384-RSA' : 'SHA256-RSA';
  if (algorithm === 'ECDSA') return keySize >= 384 ? 'ECDSA-SHA384' : 'ECDSA-SHA256';
  if (algorithm === 'Ed25519') return 'Ed25519';
  if (algorithm === 'Ed448') return 'Ed448';
  if (algorithm === 'ML-DSA') return `ML-DSA-${keySize}`;
  return 'Unknown';
}

export function publicKeyAlgorithmFor(algorithm: KeyAlgorithm): string {
  if (algorithm === 'RSA') return 'RSA (rsaEncryption)';
  if (algorithm === 'ECDSA') return 'EC (id-ecPublicKey)';
  if (algorithm === 'Ed25519') return 'Ed25519';
  if (algorithm === 'Ed448') return 'Ed448';
  if (algorithm === 'ML-DSA') return 'ML-DSA';
  return '其他公钥算法';
}

export function certificateTypeForCategory(category: TemplateCategory): string {
  switch (category) {
    case 'tls-server':
      return 'TLS 服务器';
    case 'tls-client':
      return 'TLS 客户端';
    case 'smime':
      return 'S/MIME';
    case 'code-signing':
      return '代码签名';
    default:
      return '自定义证书';
  }
}

export function keyUsageForTemplate(template: CertTemplate): string[] {
  return template.keyUsage;
}

export function randomId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toLowerCase()}`;
}

export function hashHex(input: string, length = 64): string {
  let out = '';
  let counter = 0;
  while (out.length < length) {
    let h = (0x811c9dc5 ^ Math.imul(counter + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i) + counter;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out += h.toString(16).padStart(8, '0');
    counter += 1;
  }
  return out.slice(0, length);
}

export function serialFromSeed(seed: string): string {
  const hex = hashHex(seed, 32).toUpperCase();
  const bytes: string[] = [];
  for (let i = 0; i < hex.length; i += 2) bytes.push(hex.slice(i, i + 2));
  return bytes.join(':');
}

export function generateSerial(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[0] &= 0x7f;
  if (bytes[0] === 0) bytes[0] = 0x1a;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
}

export function generateFingerprint(seed: string, bytes = 32): string {
  const hex = hashHex(seed, bytes * 2).toUpperCase();
  const groups: string[] = [];
  for (let i = 0; i < hex.length; i += 2) groups.push(hex.slice(i, i + 2));
  return groups.join(':');
}

export function serialCompact(serial: string): string {
  return serial.replace(/:/g, '');
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function wrapBase64(base64: string, width = 64): string {
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += width) lines.push(base64.slice(i, i + width));
  return lines.join('\n');
}

export function mockPem(kind: string, payload: string, banner = SIMULATION_BANNER): string {
  return `${banner}\n-----BEGIN ${kind}-----\n${wrapBase64(utf8ToBase64(payload))}\n-----END ${kind}-----\n`;
}

export function makeMockPublicKeyPem(seed: string, algorithm: KeyAlgorithm, keySize: number): string {
  return mockPem(
    'PUBLIC KEY',
    `AEGIS-PKI-SIMULATED-PUBLIC-KEY|${seed}|${formatKeyAlgorithm(algorithm, keySize)}|${generateFingerprint(seed, 20)}`,
  );
}

function makeExtensions(core: Omit<Certificate, 'extensions' | 'fingerprintSha256' | 'fingerprintSha1' | 'pem' | 'asn1'>): X509Extension[] {
  const extensions: X509Extension[] = [];
  const bc = core.basicConstraints;
  extensions.push({
    oid: '2.5.29.19',
    name: 'Basic Constraints',
    critical: bc.critical,
    value: bc.ca ? `CA:TRUE${typeof bc.pathLen === 'number' ? `, pathlen:${bc.pathLen}` : ''}` : 'CA:FALSE',
  });
  if (core.keyUsage.length > 0) {
    extensions.push({
      oid: '2.5.29.15',
      name: 'Key Usage',
      critical: true,
      value: core.keyUsage.map((u) => `${keyUsageLabel(u)} (${KEY_USAGE_OIDS[u] ?? '—'})`).join(', '),
    });
  }
  if (core.eku.length > 0) {
    extensions.push({
      oid: '2.5.29.37',
      name: 'Extended Key Usage',
      critical: false,
      value: core.eku.map((u) => `${ekuLabel(u)} (${EKU_OIDS[u] ?? '—'})`).join(', '),
    });
  }
  if (core.san.length > 0) {
    extensions.push({ oid: '2.5.29.17', name: 'Subject Alternative Name', critical: false, value: core.san.join(', ') });
  }
  extensions.push({
    oid: '2.5.29.14',
    name: 'Subject Key Identifier',
    critical: false,
    value: generateFingerprint(`${core.id}|${core.serial}|${core.subject}`, 20),
  });
  extensions.push({
    oid: '2.5.29.35',
    name: 'Authority Key Identifier',
    critical: false,
    value: `keyid:${generateFingerprint(`${core.caId ?? core.id}|${core.issuer}`, 20)}`,
  });
  if (core.caId) {
    extensions.push({
      oid: '2.5.29.31',
      name: 'CRL Distribution Points',
      critical: false,
      value: `URI:http://crl.aegis.internal/${core.caId}.crl`,
    });
    extensions.push({
      oid: '1.3.6.1.5.5.7.1.1',
      name: 'Authority Information Access',
      critical: false,
      value: `OCSP - URI:http://ocsp.aegis.internal/${core.caId}; CA Issuers - URI:http://crt.aegis.internal/${core.caId}.crt`,
    });
    extensions.push({
      oid: '2.5.29.32',
      name: 'Certificate Policies',
      critical: false,
      value: 'Aegis Internal Assurance (1.3.6.1.4.1.55555.1.1)',
    });
  }
  return extensions;
}

export function makeCertificatePem(cert: Certificate): string {
  const payload = [
    'AEGIS-PKI-SIMULATED-CERTIFICATE',
    `id=${cert.id}`,
    `subject=${cert.subject}`,
    `issuer=${cert.issuer}`,
    `serial=${cert.serial}`,
    `notBefore=${cert.notBefore}`,
    `notAfter=${cert.notAfter}`,
    `key=${formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize)}`,
    `fingerprint=${cert.fingerprintSha256}`,
  ].join('|');
  return mockPem('CERTIFICATE', payload);
}

function makeAsn1(cert: Certificate): string {
  const skipped = '...';
  const lines = [
    'Certificate ::= SEQUENCE {',
    '  tbsCertificate       TBSCertificate ::= SEQUENCE {',
    '    version              [0] EXPLICIT INTEGER 2 (v3)',
    `    serialNumber         INTEGER 0x${serialCompact(cert.serial)}`,
    `    signature            AlgorithmIdentifier { ${cert.signatureAlgorithm} }`,
    `    issuer               Name ::= ${cert.issuer}`,
    '    validity             Validity ::= SEQUENCE {',
    `      notBefore          Time ${cert.notBefore}`,
    `      notAfter           Time ${cert.notAfter}`,
    '    }',
    `    subject              Name ::= ${cert.subject}`,
    `    subjectPublicKeyInfo SubjectPublicKeyInfo { ${cert.publicKeyAlgorithm}, ${formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize)} }`,
    '    extensions           [3] EXPLICIT SEQUENCE {',
    ...cert.extensions.map((ext) => `      ${ext.name} (${ext.oid})${ext.critical ? ' [critical]' : ''} ${skipped}`),
    '    }',
    '  }',
    `  signatureAlgorithm   AlgorithmIdentifier { ${cert.signatureAlgorithm} }`,
    `  signatureValue       BIT STRING (${cert.keySize} bit key, 模拟签名值) ${skipped}`,
    '}',
  ];
  return `-- AEGIS-PKI 模拟 ASN.1 结构（非真实 X.509 编码）\n${lines.join('\n')}`;
}

export type CertificateCore = Omit<
  Certificate,
  'extensions' | 'fingerprintSha256' | 'fingerprintSha1' | 'pem' | 'asn1'
>;

export function stampCertificate(core: CertificateCore): Certificate {
  const extensions = makeExtensions(core);
  const fingerprintSeed = `${core.id}|${core.serial}|${core.subject}|${core.notBefore}|${core.notAfter}`;
  const fingerprintSha256 = generateFingerprint(fingerprintSeed, 32);
  const fingerprintSha1 = generateFingerprint(fingerprintSeed, 20);
  const cert: Certificate = {
    ...core,
    extensions,
    fingerprintSha256,
    fingerprintSha1,
    pem: '',
    asn1: '',
  };
  cert.pem = makeCertificatePem(cert);
  cert.asn1 = makeAsn1(cert);
  return cert;
}

export function allSystemTrust(): Record<TrustPurpose, TrustPolicy> {
  return { ssl: 'system', smime: 'system', codeSigning: 'system', clientAuth: 'system', custom: 'system' };
}

export function restampCertificate(cert: Certificate): Certificate {
  const core: CertificateCore = {
    id: cert.id,
    name: cert.name,
    type: cert.type,
    certKind: cert.certKind,
    caCategory: cert.caCategory,
    subject: cert.subject,
    subjectCN: cert.subjectCN,
    issuer: cert.issuer,
    serial: cert.serial,
    notBefore: cert.notBefore,
    notAfter: cert.notAfter,
    trustBase: cert.trustBase,
    trust: cert.trust,
    keychain: cert.keychain,
    keyAlgorithm: cert.keyAlgorithm,
    keySize: cert.keySize,
    signatureAlgorithm: cert.signatureAlgorithm,
    publicKeyAlgorithm: cert.publicKeyAlgorithm,
    privateKey: cert.privateKey,
    keyId: cert.keyId,
    san: cert.san,
    basicConstraints: cert.basicConstraints,
    keyUsage: cert.keyUsage,
    eku: cert.eku,
    revoked: cert.revoked,
    trustSettings: cert.trustSettings,
    trustSource: cert.trustSource,
    trustHistory: cert.trustHistory,
    templateId: cert.templateId,
    caId: cert.caId,
    rootCaId: cert.rootCaId,
    chainIds: cert.chainIds,
    createdAt: cert.createdAt,
    renewedAt: cert.renewedAt,
    renewCount: cert.renewCount,
    replacedBy: cert.replacedBy,
    replaces: cert.replaces,
    imported: cert.imported,
  };
  return stampCertificate(core);
}

export function buildCertificateRequest(input: {
  subject: string;
  keyAlgorithm: KeyAlgorithm;
  keySize: number;
  san: string[];
}): { pem: string; fingerprint: string } {
  const generatedAt = new Date().toISOString();
  const payload = [
    'AEGIS-PKI-SIMULATED-CSR',
    `subject=${input.subject}`,
    `key=${formatKeyAlgorithm(input.keyAlgorithm, input.keySize)}`,
    `san=${input.san.join(',') || 'none'}`,
    `generatedAt=${generatedAt}`,
  ].join('|');
  const pem = mockPem('CERTIFICATE REQUEST', payload);
  return { pem, fingerprint: generateFingerprint(pem, 20) };
}

export function makeDerPlaceholder(cert: Certificate): Uint8Array {
  return new TextEncoder().encode(
    `AEGIS-PKI-SIMULATED-DER\nid=${cert.id}\nsubject=${cert.subject}\nserial=${cert.serial}\nnote=非真实 DER 编码，仅用于原型导出体验\n`,
  );
}

export function makePkcs7Pem(certs: Certificate[], includeChain: boolean): string {
  const list = includeChain ? certs : certs.slice(-1);
  const payload = [
    'AEGIS-PKI-SIMULATED-PKCS7',
    ...list.map((cert) => `cert=${cert.subject}|${cert.serial}`),
  ].join('\n');
  return mockPem('PKCS7', payload, `${SIMULATION_BANNER}\n# 包含 ${list.length} 张证书，未包含私钥`);
}

export function makePkcs12Bytes(cert: Certificate, includeChain: boolean, includeKey: boolean): Uint8Array {
  const lines = [
    'AEGIS-PKI-SIMULATED-PKCS12',
    '此文件是原型占位容器，不是合法的 PKCS#12 结构，也不包含真实私钥材料。',
    `subject=${cert.subject}`,
    `serial=${cert.serial}`,
    `includeChain=${includeChain ? 'yes' : 'no'}`,
    `includeKeyMarker=${includeKey ? 'simulated-private-key-flag' : 'no'}`,
  ];
  return new TextEncoder().encode(`${lines.join('\n')}\n`);
}

export function makeCsrForCert(cert: Certificate, csrFingerprint?: string): string {
  const csr = buildCertificateRequest({
    subject: cert.subject,
    keyAlgorithm: cert.keyAlgorithm,
    keySize: cert.keySize,
    san: cert.san,
  });
  if (csrFingerprint) return csr.pem;
  return csr.pem;
}
