<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FileText, Info, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  certificateTypeForCategory,
  formatEkuList,
  formatKeyAlgorithm,
  formatKeyUsageList,
} from '@/lib/certFactory'
import { getCAStatus, getTemplatesForCA } from '@/lib/pki'
import type { CertificateAuthority, KeychainName } from '@/types'

const props = defineProps<{ caId?: string; templateId?: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const eligibleCAs = computed<CertificateAuthority[]>(() =>
  pki.data.cas.filter((ca) => {
    if (!ca.managed || ca.kind !== 'intermediate') return false
    const status = getCAStatus(ca, now)
    if (status !== 'active' && status !== 'expiring') return false
    if (ca.privateKeyState === 'missing' || ca.privateKeyState === 'external' || ca.offline) return false
    return getTemplatesForCA(pki.data.templates, ca.id).length > 0
  }),
)

const caId = ref(
  props.caId && eligibleCAs.value.some((ca) => ca.id === props.caId) ? props.caId : (eligibleCAs.value[0]?.id ?? ''),
)
const selectedCA = computed(() => eligibleCAs.value.find((ca) => ca.id === caId.value) ?? null)
const availableTemplates = computed(() =>
  selectedCA.value ? getTemplatesForCA(pki.data.templates, selectedCA.value.id) : [],
)
const templateId = ref(
  props.templateId && availableTemplates.value.some((template) => template.id === props.templateId)
    ? props.templateId
    : (availableTemplates.value[0]?.id ?? ''),
)
const selectedTemplate = computed(() => availableTemplates.value.find((template) => template.id === templateId.value) ?? null)

const form = ref({
  commonName: '',
  organization: 'Aegis Labs',
  organizationalUnit: '',
  country: 'CN',
  sanText: '',
  keychain: '登录' as KeychainName,
})
const validityDays = ref(365)
const busy = ref(false)
const error = ref('')

const validityOptions = computed<number[]>(() => {
  const max = selectedCA.value?.maxValidityDays ?? 365
  const options = [90, 180, 365, 730].filter((days) => days <= max)
  const preferred = selectedTemplate.value?.defaultValidityDays
  if (preferred && preferred <= max && !options.includes(preferred)) options.push(preferred)
  if (options.length === 0) options.push(max)
  return Array.from(new Set(options)).sort((a, b) => a - b)
})

function applyValidityDefault(): void {
  const options = validityOptions.value
  const preferred = selectedTemplate.value?.defaultValidityDays
  validityDays.value = preferred && options.includes(preferred) ? preferred : (options[options.length - 1] ?? 365)
}

applyValidityDefault()

watch(caId, () => {
  if (!availableTemplates.value.some((template) => template.id === templateId.value)) {
    templateId.value = availableTemplates.value[0]?.id ?? ''
  } else if (!validityOptions.value.includes(validityDays.value)) {
    applyValidityDefault()
  }
  error.value = ''
})

watch(templateId, () => {
  applyValidityDefault()
  error.value = ''
})

const targetType = computed(() =>
  selectedTemplate.value ? certificateTypeForCategory(selectedTemplate.value.category) : '证书',
)

const sanPlaceholder = computed(() => {
  switch (selectedTemplate.value?.category) {
    case 'smime':
      return 'email:mira@aegis.dev'
    case 'tls-client':
      return 'dns:vpn-gw-01.aegis.internal\nip:10.20.8.1'
    case 'tls-server':
      return 'api.aegis.internal\n10.20.0.14'
    default:
      return '每行一个名称或标识'
  }
})

const sanHint = computed(() => {
  if (!selectedTemplate.value) return ''
  if (selectedTemplate.value.category === 'smime') return '留空时若 Common Name 为邮箱地址，将自动生成 email: 标识。'
  if (selectedTemplate.value.category === 'code-signing') return '代码签名证书通常不需要 SAN；留空即可。'
  return '每行一个 DNS 名称、IP 地址或 email: 标识；留空时将根据 Common Name 自动生成。'
})

const canSubmit = computed(() =>
  Boolean(selectedCA.value && selectedTemplate.value && form.value.commonName.trim() && form.value.organization.trim()),
)

function parseSan(): string[] {
  const values = form.value.sanText
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (values.length > 0) return values
  const cn = form.value.commonName.trim()
  if (!cn || !selectedTemplate.value) return []
  if (selectedTemplate.value.category === 'smime') return cn.includes('@') ? [`email:${cn}`] : []
  if (selectedTemplate.value.category === 'tls-client') return cn.includes('@') ? [`email:${cn}`] : [`dns:${cn}`]
  if (selectedTemplate.value.category === 'tls-server') return [cn]
  return []
}

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  if (!selectedCA.value || !selectedTemplate.value) {
    error.value = '没有可用的签发 CA 或证书模板。'
    return
  }
  busy.value = true
  const ca = selectedCA.value
  const template = selectedTemplate.value
  try {
    let certId: string
    if (backend.isRemote) {
      const result = await backend.issueCertificate({
        caId: ca.id,
        templateId: template.id,
        commonName: form.value.commonName,
        organization: form.value.organization,
        organizationalUnit: form.value.organizationalUnit,
        country: form.value.country,
        san: parseSan(),
        validityDays: validityDays.value,
        keyAlgorithm: template.keyAlgorithm,
        keySize: template.keySize,
      })
      certId = result.id
    } else {
      certId = pki.issueCertificate({
        caId: ca.id,
        templateId: template.id,
        commonName: form.value.commonName,
        organization: form.value.organization,
        organizationalUnit: form.value.organizationalUnit,
        country: form.value.country,
        san: parseSan(),
        validityDays: validityDays.value,
        keychain: form.value.keychain,
      }).certId
    }
    ui.closeDialog()
    ui.selectSidebar('all')
    ui.openCertDetail(certId)
    ui.notify({
      tone: 'success',
      title: backend.isRemote ? '证书已由 UCM 签发' : '证书已签发',
      detail: backend.isRemote
        ? `${form.value.commonName.trim()} · 由 UCM 的「${ca.name}」使用「${template.name}」签发，有效期 ${validityDays.value} 天。私钥保留在 UCM 服务端。`
        : `${form.value.commonName.trim()} · 由「${ca.name}」使用「${template.name}」签发，有效期 ${validityDays.value} 天。`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '签发失败，请检查参数后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="签发证书"
    :subtitle="backend.isRemote ? '由 UCM 后端使用所选中间 CA 与模板签发真实 X.509 证书。' : '使用中间 CA 与签发模板生成新的终端实体证书（本地模拟）。'"
    :icon="FileText"
    :width="680"
    :dismissable="!busy"
    @close="emit('close')"
  >
    <template v-if="eligibleCAs.length > 0">
      <div class="form-section">
        <div class="form-section-title">签发配置</div>
        <div class="form-grid">
          <label class="field">
            <span class="field-label">签发 CA</span>
            <select v-model="caId" class="select">
              <option v-for="ca in eligibleCAs" :key="ca.id" :value="ca.id">
                {{ ca.name }} · {{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }}
              </option>
            </select>
            <span v-if="selectedCA" class="field-hint">
              私钥保护：{{ selectedCA.keyProtection }}；路径长度约束 {{ selectedCA.pathLen }}；最长有效期
              {{ selectedCA.maxValidityDays }} 天。
            </span>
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
            <span class="field-label">有效期</span>
            <select v-model.number="validityDays" class="select">
              <option v-for="days in validityOptions" :key="days" :value="days">{{ days }} 天</option>
            </select>
            <span class="field-hint">自签发起生效；到期前 30 天进入“即将到期”列表。</span>
          </label>

          <label v-if="!backend.isRemote" class="field">
            <span class="field-label">目标钥匙串</span>
            <select v-model="form.keychain" class="select">
              <option value="登录">登录钥匙串</option>
              <option value="本地">本地钥匙串</option>
              <option value="系统">系统钥匙串</option>
            </select>
            <span class="field-hint">模拟私钥将写入所选钥匙串的元数据，不生成真实密钥材料。</span>
          </label>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">主体信息</div>
        <div class="form-grid">
          <label class="field span-2">
            <span class="field-label">Common Name（CN）</span>
            <input
              v-model="form.commonName"
              class="input"
              type="text"
              maxlength="80"
              placeholder="api.aegis.internal"
              data-autofocus
            />
            <span class="field-hint">将同时作为列表中的证书名称与 Subject 的 CN 字段。</span>
          </label>
          <label class="field">
            <span class="field-label">组织（O）</span>
            <input v-model="form.organization" class="input" type="text" maxlength="80" placeholder="Aegis Labs" />
          </label>
          <label class="field">
            <span class="field-label">部门（OU）<span class="field-optional">可选</span></span>
            <input v-model="form.organizationalUnit" class="input" type="text" maxlength="80" placeholder="Platform" />
          </label>
          <label class="field">
            <span class="field-label">国家 / 地区（C）</span>
            <input v-model="form.country" class="input" type="text" maxlength="2" placeholder="CN" />
          </label>
          <div class="field">
            <span class="field-label">证书类型</span>
            <div class="readonly-value">{{ targetType }}</div>
            <span class="field-hint">由所选签发模板决定，签发后可在列表中查看。</span>
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">Subject Alternative Name</div>
        <label class="field">
          <span class="field-label">SAN 列表<span class="field-optional">可选</span></span>
          <textarea
            v-model="form.sanText"
            class="textarea mono"
            rows="3"
            spellcheck="false"
            :placeholder="sanPlaceholder"
          />
          <span class="field-hint">{{ sanHint }}</span>
        </label>
      </div>

      <div class="issue-preview">
        <div class="issue-preview-main">
          <div class="issue-preview-name">{{ form.commonName.trim() || '未命名证书' }}</div>
          <div class="issue-preview-sub">
            {{ targetType }} · {{ selectedTemplate?.name ?? '—' }}
          </div>
        </div>
        <div class="issue-preview-tags">
              <span v-if="selectedTemplate" class="tag">{{ formatKeyAlgorithm(selectedTemplate.keyAlgorithm, selectedTemplate.keySize) }}</span>
              <span class="tag">{{ validityDays }} 天</span>
              <span v-if="!backend.isRemote" class="tag">{{ form.keychain }}钥匙串</span>
              <span v-else class="tag">UCM 托管私钥</span>
        </div>
      </div>

      <div class="notice is-info">
        <Info :size="14" :stroke-width="1.8" />
        <p v-if="backend.isRemote">
          签发请求经服务端网关发送给 UCM：由所选 CA 与模板在 UCM 中生成密钥并签发证书，私钥保留在 UCM
          服务端。签发成功后工作台会重新同步 UCM 数据；此操作会真实写入 UCM 的证书与审计记录。
        </p>
        <p v-else>
          签发为本地模拟：会新增一条模拟证书与密钥元数据、写入审计日志，并让新证书继承所选 CA
          的信任链。不会生成或保存真实密钥。
        </p>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <template v-else>
      <div class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">没有可用的签发 CA</div>
          <p>
            {{ backend.isRemote
              ? '需要 UCM 中至少一个处于活动状态且持有私钥的中间 CA。请先在 UCM 控制台或本工作台“CA 管理”中创建中间 CA。'
              : '需要至少一个处于活动状态、私钥可用且已授权签发模板的中间 CA。请先在 CA 管理中创建中间 CA。' }}
          </p>
        </div>
      </div>
    </template>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="busy || !canSubmit || eligibleCAs.length === 0"
        @click="submit"
      >
        <FileText :size="13" :stroke-width="1.8" />{{ busy ? '正在签发…' : '签发证书' }}
      </button>
    </template>
  </Modal>
</template>
