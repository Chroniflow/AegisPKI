import { defineStore } from 'pinia';
import { ref, toRaw, watch } from 'vue';
import type {
  AppData,
  CAResult,
  CASettingsPatch,
  CertTemplate,
  Certificate,
  CreateCAArgs,
  CreateKeyArgs,
  CreateTemplateArgs,
  GenerateCRLResult,
  IssueArgs,
  IssueResult,
  KeyRecord,
  OcspResult,
  PolicyInput,
  PolicyRunResult,
  RenewArgs,
  RenewResult,
  RenewalPolicy,
  RotateCAArgs,
  TrustPolicy,
  TrustPurpose,
} from '../types';
import { SCHEMA_VERSION, createSeedData } from '../data/seed';
import * as mutations from '../state/mutations';
import type { AuditInput } from '../state/mutations';

const STORAGE_KEY = 'aegis-pki-data-v1';

function isAppData(value: unknown): value is AppData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AppData>;
  return (
    candidate.schemaVersion === SCHEMA_VERSION &&
    Array.isArray(candidate.certificates) &&
    Array.isArray(candidate.cas) &&
    Array.isArray(candidate.templates) &&
    Array.isArray(candidate.keys) &&
    Array.isArray(candidate.audit) &&
    Array.isArray(candidate.policies)
  );
}

function loadInitialData(): AppData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isAppData(parsed)) return parsed;
    }
  } catch {
    // Storage can be unavailable in private windows; fall back to a fresh simulated environment.
  }
  return createSeedData();
}

export interface TrustUpdateResult {
  changed: string[];
  trust: Certificate['trust'];
}

export const usePkiStore = defineStore('pki', () => {
  const source = ref<'demo' | 'remote'>('demo');
  const data = ref<AppData>(loadInitialData());

  watch(
    data,
    (value) => {
      if (source.value !== 'demo') return;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      } catch {
        // Persistence is best-effort; the in-memory prototype keeps working.
      }
    },
    { immediate: true },
  );

  function commit<T>(mutator: (draft: AppData) => T): T {
    const draft = structuredClone(toRaw(data.value));
    const result = mutator(draft);
    data.value = draft;
    return result;
  }

  function revokeCertificates(input: { certIds: string[]; reasonCode: string; reasonLabel: string; note?: string }) {
    return commit((draft) => mutations.revokeCertificates(draft, input));
  }

  function applyTrustSettings(certId: string, settings: Record<TrustPurpose, TrustPolicy>, note?: string): TrustUpdateResult {
    return commit((draft) => mutations.applyTrustSettings(draft, certId, settings, note));
  }

  function resetTrustSettings(certId: string): TrustUpdateResult {
    return commit((draft) => mutations.resetTrustSettings(draft, certId));
  }

  function renewCertificate(args: RenewArgs): RenewResult {
    return commit((draft) => mutations.renewCertificate(draft, args));
  }

  function importCertificate(cert: Certificate, sourceLabel?: string): string {
    return commit((draft) => mutations.importCertificate(draft, cert, sourceLabel));
  }

  function issueCertificate(args: IssueArgs): IssueResult {
    return commit((draft) => mutations.issueCertificate(draft, args));
  }

  function createCA(args: CreateCAArgs): CAResult {
    return commit((draft) => mutations.createCA(draft, args));
  }

  function rotateCA(args: RotateCAArgs): CAResult {
    return commit((draft) => mutations.rotateCA(draft, args));
  }

  function generateCRL(caId: string): GenerateCRLResult {
    return commit((draft) => mutations.generateCRL(draft, caId));
  }

  function runOcspCheck(certId: string): OcspResult {
    return commit((draft) => mutations.runOcspCheck(draft, certId));
  }

  function updateCASettings(caId: string, patch: CASettingsPatch): void {
    commit((draft) => mutations.updateCASettings(draft, caId, patch));
  }

  function createTemplate(args: CreateTemplateArgs): CertTemplate {
    return commit((draft) => mutations.createTemplate(draft, args));
  }

  function updateTemplate(id: string, args: CreateTemplateArgs): void {
    commit((draft) => mutations.updateTemplate(draft, id, args));
  }

  function setTemplateEnabled(id: string, enabled: boolean): void {
    commit((draft) => mutations.setTemplateEnabled(draft, id, enabled));
  }

  function createKey(args: CreateKeyArgs): KeyRecord {
    return commit((draft) => mutations.createKey(draft, args));
  }

  function rotateKey(keyId: string): KeyRecord {
    return commit((draft) => mutations.rotateKey(draft, keyId));
  }

  function setKeyLocked(keyId: string, locked: boolean): KeyRecord {
    return commit((draft) => mutations.setKeyLocked(draft, keyId, locked));
  }

  function createPolicy(input: PolicyInput): RenewalPolicy {
    return commit((draft) => mutations.createPolicy(draft, input));
  }

  function updatePolicy(id: string, input: PolicyInput): void {
    commit((draft) => mutations.updatePolicy(draft, id, input));
  }

  function togglePolicy(id: string): boolean {
    return commit((draft) => mutations.togglePolicy(draft, id));
  }

  function runPolicy(id: string): PolicyRunResult {
    return commit((draft) => mutations.runPolicy(draft, id));
  }

  function resetDemo(): void {
    if (source.value !== 'demo') return;
    data.value = createSeedData();
  }

  /** 切换到 UCM 等真实后端时，使用其快照替换内存数据；不写入本地演示数据。 */
  function loadRemote(next: AppData): void {
    source.value = 'remote';
    data.value = next;
  }

  /** 断开真实后端后恢复本地演示数据。 */
  function restoreDemo(): void {
    source.value = 'demo';
    data.value = loadInitialData();
  }

  function logAudit(input: AuditInput): void {
    commit((draft) => mutations.addAudit(draft, input));
  }

  return {
    source,
    data,
    revokeCertificates,
    applyTrustSettings,
    resetTrustSettings,
    renewCertificate,
    importCertificate,
    issueCertificate,
    createCA,
    rotateCA,
    generateCRL,
    runOcspCheck,
    updateCASettings,
    createTemplate,
    updateTemplate,
    setTemplateEnabled,
    createKey,
    rotateKey,
    setKeyLocked,
    createPolicy,
    updatePolicy,
    togglePolicy,
    runPolicy,
    resetDemo,
    loadRemote,
    restoreDemo,
    logAudit,
  };
});
