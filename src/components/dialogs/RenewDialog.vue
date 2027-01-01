<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Ban, Copy, FileText, Info, RefreshCw, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import {
  buildCertificateRequest,
  formatEkuList,
  formatKeyAlgorithm,
  formatKeyUsageList,
} from '@/lib/certFactory'
import {
  daysUntil,
  formatDate,
  getCAStatus,
  getTemplatesForCA,
  shortSerial,
} from '@/lib/pki'
import type { CertificateAuthority } from '@/types'

const props = defineProps<{ certIds: string[] }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const now = Date.now()
const cert = computed(() => pki.data.certificates.find((item) => item.id === props.certIds[0]) ?? null)
const initialCert = pki.data.certificates.find((item) => item.id === props.certIds[0]) ?? null
const remoteLeaf = initialCert?.certKind === 'leaf'
const remoteIssuerCA = computed(() =>
  initialCert?.caId ? pki.data.cas.find((ca) => ca.id === initialCert.caId) : undefined,
)
const remoteTemplate = computed(() =>
  initialCert?.templateId ? pki.data.templates.find((template) => template.id === initialCert.templateId) : undefined,
)
const remoteMaxDays = computed(() => Math.min(3650, remoteIssuerCA.value?.maxValidityDays ?? 3650))
const remoteValidityOptions = computed<number[]>(() => {
  const max = remoteMaxDays.value
  const options = [90, 180, 365, 730].filter((days) => days <= max)
  const preferred = remoteTemplate.value?.defaultValidityDays
  if (preferred && preferred <= max && !options.includes(preferred)) options.push(preferred)
  if (options.length === 0) options.push(Math.max(1, max))
  return Array.from(new Set(options)).sort((a, b) => a - b)
})
const remoteDefaultValidity = computed(() => {
  const options = remoteValidityOptions.value
  const preferred = remoteTemplate.value?.defaultValidityDays
  return preferred && options.includes(preferred) ? preferred : (options[options.length - 1] ?? 365)
})
const remoteValidityDays = ref(365)
watch(
  remoteValidityOptions,
  (options) => {
    if (!options.includes(remoteValidityDays.value)) remoteValidityDays.value = remoteDefaultValidity.value
  },
  { immediate: true },
)
const canRemoteRenew = computed(() => Boolean(initialCert) && remoteLeaf && !initialCert?.revoked)

const eligibleCAs = computed<CertificateAuthority[]>(() => {
  return pki.data.cas.filter((ca) => {
    if (!ca.managed || ca.kind !== 'intermediate') return false
    const status = getCAStatus(ca, now)
    if (status !== 'active' && status !== 'expiring') return false
    if (ca.privateKeyState === 'missing' || ca.privateKeyState === 'external') return false
    return getTemplatesForCA(pki.data.templates, ca.id).length > 0
  })
})

const caId = ref(
  initialCert?.caId && eligibleCAs.value.some((ca) => ca.id === initialCert.caId)
    ? initialCert.caId
    : (eligibleCAs.value[0]?.id ?? ''),
)
const selectedCA = computed(() => eligibleCAs.value.find((ca) => ca.id === caId.value) ?? null)
const availableTemplates = computed(() =>
  selectedCA.value ? getTemplatesForCA(pki.data.templates, selectedCA.value.id) : [],
)

const templateId = ref(
  initialCert?.templateId && availableTemplates.value.some((template) => template.id === initialCert.templateId)
    ? initialCert.templateId
    : (availableTemplates.value[0]?.id ?? ''),
)
const selectedTemplate = computed(() => availableTemplates.value.find((template) => template.id === templateId.value) ?? null)
const currentKey = computed(() => (initialCert?.keyId ? pki.data.keys.find((key) => key.id === initialCert.keyId) : undefined))
const renewAllowed = computed(
  () =>
    Boolean(initialCert) &&
    !initialCert?.revoked &&
    initialCert?.privateKey === 'present' &&
    Boolean(currentKey.value) &&
    currentKey.value?.status === 'active',
)
const mode = ref<'renew' | 'reissue'>(renewAllowed.value ? 'renew' : 'reissue')
const busy = ref(false)
const error = ref('')
const csr = ref<{ pem: string; fingerprint: string } | null>(null)

const validityDaysOptions = computed<number[]>(() => {
  const max = selectedCA.value?.maxValidityDays ?? 365
  const options = [90, 180, 365, 730].filter((days) => days <= max)
  const preferred = selectedTemplate.value?.defaultValidityDays
  if (preferred && preferred <= max && !options.includes(preferred)) options.push(preferred)
  if (options.length === 0) options.push(max)
  return Array.from(new Set(options)).sort((a, b) => a - b)
})

const validityDays = ref(365)

function applyValidityDefault(): void {
  const options = validityDaysOptions.value
  const preferred = selectedTemplate.value?.defaultValidityDays
  validityDays.value = preferred && options.includes(preferred) ? preferred : (options[options.length - 1] ?? 365)
}

applyValidityDefault()

watch(caId, () => {
  if (!availableTemplates.value.some((template) => template.id === templateId.value)) {
    templateId.value = availableTemplates.value[0]?.id ?? ''
  } else if (!validityDaysOptions.value.includes(validityDays.value)) {
    applyValidityDefault()
  }
  csr.value = null
  error.value = ''
})

watch(templateId, () => {
  applyValidityDefault()
  csr.value = null
  error.value = ''
})

watch(validityDays, () => {
  csr.value = null
})

watch(mode, () => {
  csr.value = null
  error.value = ''
})

const csrEffectiveKey = computed(() => {
  if (mode.value === 'renew' && currentKey.value) {
    return { algorithm: currentKey.value.algorithm, keySize: currentKey.value.keySize }
  }
  if (!selectedTemplate.value) return null
  return { algorithm: selectedTemplate.value.keyAlgorithm, keySize: selectedTemplate.value.keySize }
})

const csrButtonLabel = computed(() => (csr.value ? '重新生成 CSR' : '生成 CSR（模拟）'))

function generateCsr(): void {
  if (!cert.value || !selectedTemplate.value || !csrEffectiveKey.value) return
  error.value = ''
  csr.value = buildCertificateRequest({
    subject: cert.value.subject,
    keyAlgorithm: csrEffectiveKey.value.algorithm,
    keySize: csrEffectiveKey.value.keySize,
    san: cert.value.san,
  })
}

function copyCsr(): void {
  if (!csr.value) return
  void copyText(csr.value.pem).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? '已复制 CSR' : '复制失败',
      detail: ok ? '模拟 CSR 文本已复制到剪贴板，其中不包含私钥。' : '浏览器未授予剪贴板权限。',
    })
  })
}

async function submit(): Promise<void> {
  if (busy.value || !cert.value) return
  error.value = ''
  if (backend.isRemote) {
    if (!canRemoteRenew.value) {
      error.value = 'UCM 只会续期未吊销的终端实体证书；请使用签发证书重新签发。'
      return
    }
    busy.value = true
    try {
      const result = await backend.renewCertificate(cert.value.id, remoteValidityDays.value)
      ui.closeDialog()
      ui.openCertDetail(result.id)
      ui.notify({
        tone: 'success',
        title: '证书已由 UCM 续期',
        detail: `新到期日 ${formatDate(result.notAfter ?? '')} · 序列号 ${shortSerial(result.serial ?? '', 8, 5)}。UCM 沿用现有密钥与主体重新签发了证书。`,
      })
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'UCM 续期失败，请检查 CA 状态与 UCM 策略后重试。'
    } finally {
      busy.value = false
    }
    return
  }
  if (!selectedCA.value || !selectedTemplate.value) {
    error.value = '没有可用的签发 CA 或证书模板。'
    return
  }
  if (!csr.value) {
    error.value = '请先生成 CSR（模拟），再确认续期或重新签发。'
    return
  }
  busy.value = true
  try {
    const result = pki.renewCertificate({
      certId: cert.value.id,
      caId: caId.value,
      templateId: templateId.value,
      validityDays: validityDays.value,
      mode: mode.value,
      csrFingerprint: csr.value.fingerprint,
    })
    ui.closeDialog()
    ui.openCertDetail(result.certId)
    ui.notify({
      tone: 'success',
      title: result.createdNew ? '证书已重新签发' : mode.value === 'renew' ? '证书已续期' : '证书已重新签发',
      detail: `新到期日 ${formatDate(result.notAfter)} · 序列号 ${shortSerial(result.serial, 8, 5)}`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '续期失败，请检查签发参数后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="续期 / 重新签发"
    :subtitle="cert ? cert.name : '未找到证书'"
    :icon="RefreshCw"
    :width="680"
    @close="emit('close')"
  >
    <template v-if="cert && backend.isRemote">
      <div v-if="cert.revoked" class="notice is-danger">
        <Ban :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">已吊销证书不能通过 UCM 续期</div>
          <p>
            证书已于 {{ formatDate(cert.revoked.at, true) }} 吊销（{{ cert.revoked.reasonLabel }}）。请在“新建 → 签发新证书”中重新签发；
            如果原密钥已经泄露，应生成新密钥，不要沿用旧密钥。
          </p>
        </div>
      </div>
      <div v-else-if="!remoteLeaf" class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">CA 证书不支持在此续期</div>
          <p>CA 证书的更新需要在 UCM 控制台或通过 CA 轮换流程处理，本工作台不会在此调用续期接口。</p>
        </div>
      </div>

      <div class="renew-facts">
        <div><span class="preview-label">当前类型</span><span>{{ cert.type }}</span></div>
        <div><span class="preview-label">当前到期</span><span>{{ formatDate(cert.notAfter, true) }}（{{ daysUntil(cert.notAfter, now) }} 天）</span></div>
        <div>
          <span class="preview-label">当前密钥</span>
          <span>{{ currentKey ? formatKeyAlgorithm(currentKey.algorithm, currentKey.keySize) : formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize) }}</span>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">UCM 续期参数</div>
        <div class="form-grid">
          <label class="field">
            <span class="field-label">新有效期</span>
            <select v-model.number="remoteValidityDays" class="select" :disabled="!canRemoteRenew || busy">
              <option v-for="days in remoteValidityOptions" :key="days" :value="days">{{ days }} 天</option>
            </select>
            <span class="field-hint">
              UCM 将沿用现有密钥、Subject、SAN、签发 CA 与模板重新签发；实际有效期可能受 UCM 策略或 CA 到期时间限制。
            </span>
          </label>
          <div class="field">
            <span class="field-label">签发 CA / 模板</span>
            <div class="readonly-value">
              {{ remoteIssuerCA?.name ?? '未解析的签发 CA' }}{{ remoteTemplate ? ' · ' + remoteTemplate.name : '' }}
            </div>
            <span class="field-hint">续期由 UCM 自动沿用当前链与模板；如需更换 CA、模板或主体，请使用“签发新证书”。</span>
          </div>
        </div>
      </div>

      <div class="notice is-info">
        <Info :size="14" :stroke-width="1.8" />
        <p>
          续期通过服务端网关提交给 UCM，不再生成模拟 CSR。UCM 会沿用原密钥签发新证书并赋予新的序列号，原证书保留为历史版本；
          成功后工作台会自动重新同步。
        </p>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <template v-else-if="cert">
      <div v-if="cert.revoked" class="notice is-danger">
        <Ban :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">已吊销证书无法恢复</div>
          <p>
            证书已于 {{ formatDate(cert.revoked.at, true) }} 吊销（{{ cert.revoked.reasonLabel }}）。确认后将生成一张
            <strong>新证书</strong>，原证书的吊销记录继续保留在 CRL 中。
          </p>
        </div>
      </div>
      <div v-else-if="!renewAllowed" class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">无法沿用现有私钥</div>
          <p>
            {{
              cert.privateKey === 'missing'
                ? '此证书缺少私钥，将自动改用“重新签发”并生成新的模拟密钥。'
                : '关联私钥当前已锁定或已退役，请使用“重新签发”生成新密钥。'
            }}
          </p>
        </div>
      </div>

      <div class="renew-facts">
        <div><span class="preview-label">当前类型</span><span>{{ cert.type }}</span></div>
        <div><span class="preview-label">当前到期</span><span>{{ formatDate(cert.notAfter, true) }}（{{ daysUntil(cert.notAfter, now) }} 天）</span></div>
        <div><span class="preview-label">当前密钥</span><span>{{ currentKey ? formatKeyAlgorithm(currentKey.algorithm, currentKey.keySize) : '未关联' }}</span></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">操作方式</div>
        <div class="choice-grid">
          <label class="choice-option" :class="{ 'is-selected': mode === 'renew', 'is-disabled': !renewAllowed }">
            <input v-model="mode" type="radio" name="renew-mode" value="renew" :disabled="!renewAllowed" />
            <span class="choice-body">
              <span class="choice-title">续期 <span class="tag">沿用私钥</span></span>
              <span class="choice-desc">更新有效期、序列号与签发信息，保留现有密钥及算法。</span>
            </span>
          </label>
          <label class="choice-option" :class="{ 'is-selected': mode === 'reissue' }">
            <input v-model="mode" type="radio" name="renew-mode" value="reissue" />
            <span class="choice-body">
              <span class="choice-title">重新签发 <span class="tag">生成新密钥</span></span>
              <span class="choice-desc">生成新的模拟密钥与 CSR，并更新证书的序列号与密钥算法。</span>
            </span>
          </label>
        </div>
      </div>

      <div v-if="eligibleCAs.length === 0" class="notice is-danger">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">没有可用的签发 CA</div>
          <p>需要至少一个处于活动状态、私钥可用且已授权模板的中间 CA，才能续期或重新签发。</p>
        </div>
      </div>

      <template v-else>
        <div class="form-section">
          <div class="form-section-title">签发参数</div>
          <div class="form-grid">
            <label class="field">
              <span class="field-label">签发 CA</span>
              <select v-model="caId" class="select">
                <option v-for="ca in eligibleCAs" :key="ca.id" :value="ca.id">
                  {{ ca.name }} · {{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }}
                </option>
              </select>
              <span v-if="selectedCA" class="field-hint">私钥保护：{{ selectedCA.keyProtection }}；最长有效期 {{ selectedCA.maxValidityDays }} 天。</span>
            </label>

            <label class="field">
              <span class="field-label">证书模板</span>
              <select v-model="templateId" class="select">
                <option v-for="template in availableTemplates" :key="template.id" :value="template.id">
                  {{ template.name }} · {{ formatKeyAlgorithm(template.keyAlgorithm, template.keySize) }}
                </option>
              </select>
              <span v-if="selectedTemplate" class="field-hint">
                EKU：{{ formatEkuList(selectedTemplate.eku) }}；密钥用法：{{ formatKeyUsageList(selectedTemplate.keyUsage) }}。
              </span>
            </label>

            <label class="field">
              <span class="field-label">新有效期</span>
              <select v-model.number="validityDays" class="select">
                <option v-for="days in validityDaysOptions" :key="days" :value="days">{{ days }} 天</option>
              </select>
              <span class="field-hint">新证书自确认时起生效，到期日将按所选天数重新计算。</span>
            </label>

            <div class="field">
              <span class="field-label">序列号</span>
              <div class="readonly-value mono">{{ shortSerial(cert.serial, 11, 5) }}</div>
              <span class="field-hint">确认后由本地模拟 CA 自动生成新的随机序列号。</span>
            </div>
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">CSR（模拟）</div>
          <div class="csr-panel">
            <div class="csr-head">
              <div class="csr-head-text">
                <div class="csr-title">
                  {{ csr ? 'CSR 已生成' : '生成证书签名请求' }}
                  <span v-if="csrEffectiveKey" class="tag">{{ formatKeyAlgorithm(csrEffectiveKey.algorithm, csrEffectiveKey.keySize) }}</span>
                </div>
                <p class="field-hint">
                  {{
                    mode === 'renew'
                      ? '续期将沿用现有密钥对，CSR 中沿用当前 Subject、SAN 与公钥信息（模拟）。'
                      : '重新签发将生成新的密钥对，CSR 中包含当前 Subject、SAN 与新的公钥信息（模拟）。'
                  }}
                </p>
              </div>
              <button type="button" class="btn btn-sm" @click="generateCsr">
                <FileText :size="13" :stroke-width="1.8" />{{ csrButtonLabel }}
              </button>
            </div>

            <div v-if="csr" class="csr-result">
              <div class="csr-meta">
                <span class="preview-label">CSR 指纹</span>
                <code>{{ csr.fingerprint }}</code>
                <button type="button" class="icon-btn" title="复制 CSR" aria-label="复制 CSR" @click="copyCsr">
                  <Copy :size="13" :stroke-width="1.8" />
                </button>
              </div>
              <pre class="code-block csr-pre">{{ csr.pem }}</pre>
            </div>

            <div class="notice is-info csr-note">
              <Info :size="14" :stroke-width="1.8" />
              <p>CSR 为模拟文本，不包含私钥，也不会提交到真实 CA。生成后方可确认续期或重新签发。</p>
            </div>
          </div>
        </div>
      </template>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <div v-else class="notice is-danger">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <p>未找到需要续期的证书。请关闭对话框后重试。</p>
    </div>

    <template #footer>
      <span v-if="cert && !csr && !backend.isRemote" class="footer-hint">生成 CSR 后可确认</span>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="busy || !cert || (backend.isRemote ? !canRemoteRenew : (!selectedCA || !selectedTemplate || !csr))"
        @click="submit"
      >
        <RefreshCw :size="13" :stroke-width="1.8" />{{
          backend.isRemote
            ? busy
              ? '正在续期…'
              : '确认 UCM 续期'
            : cert?.revoked
              ? '确认重新签发'
              : mode === 'renew'
                ? '确认续期'
                : '确认重新签发'
        }}
      </button>
    </template>
  </Modal>
</template>
