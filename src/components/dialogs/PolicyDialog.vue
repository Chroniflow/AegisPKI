<script setup lang="ts">
import { computed, ref } from 'vue'
import { Info, RefreshCw } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { daysUntil } from '@/lib/pki'
import type { KeychainName, PolicyInput, RenewalPolicy } from '@/types'

const props = defineProps<{ policyId?: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const now = Date.now()

const existing = computed<RenewalPolicy | undefined>(() =>
  props.policyId ? pki.data.policies.find((policy) => policy.id === props.policyId) : undefined,
)
const isEdit = computed(() => Boolean(props.policyId))

const caOptions = computed(() => pki.data.cas.filter((ca) => ca.managed))
const templateOptions = computed(() => pki.data.templates)
const KEYCHAINS: KeychainName[] = ['登录', '本地', '系统', '系统根证书']

const DAY_OPTIONS = Array.from(new Set([7, 14, 21, 30, 60, 90, existing.value?.renewBeforeDays ?? 30])).sort((a, b) => a - b)

const form = ref({
  name: existing.value?.name ?? '',
  description: existing.value?.description ?? '',
  templateId: existing.value?.filter.templateId ?? '',
  caId: existing.value?.filter.caId ?? '',
  keychain: (existing.value?.filter.keychain ?? '') as KeychainName | '',
  renewBeforeDays: existing.value?.renewBeforeDays ?? 30,
  autoReissue: existing.value?.autoReissue ?? true,
  enabled: existing.value?.enabled ?? true,
})
const busy = ref(false)
const error = ref('')

const matchedCerts = computed(() =>
  pki.data.certificates.filter(
    (cert) =>
      cert.certKind === 'leaf' &&
      (!form.value.templateId || cert.templateId === form.value.templateId) &&
      (!form.value.caId || cert.caId === form.value.caId) &&
      (!form.value.keychain || cert.keychain === form.value.keychain),
  ),
)
const dueCerts = computed(() =>
  matchedCerts.value.filter((cert) => !cert.revoked && daysUntil(cert.notAfter, now) <= Number(form.value.renewBeforeDays)),
)

const scopeSummary = computed(() => {
  const templateName = form.value.templateId
    ? (pki.data.templates.find((template) => template.id === form.value.templateId)?.name ?? '未知模板')
    : '所有模板'
  const caName = form.value.caId ? (pki.data.cas.find((ca) => ca.id === form.value.caId)?.name ?? '未知 CA') : '任何 CA'
  const keychain = form.value.keychain ? `${form.value.keychain}钥匙串` : '任何钥匙串'
  return `${templateName} · ${caName} · ${keychain}`
})

const title = computed(() => (isEdit.value ? '编辑续期策略' : '新建续期策略'))
const subtitle = computed(() => '设置匹配范围、提前续期窗口与密钥处理方式；每次运行都会写入审计日志。')
const canSubmit = computed(() =>
  Boolean(
    form.value.name.trim() &&
      Number.isInteger(Number(form.value.renewBeforeDays)) &&
      Number(form.value.renewBeforeDays) >= 1 &&
      Number(form.value.renewBeforeDays) <= 365,
  ),
)

function submit(): void {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    const filter: RenewalPolicy['filter'] = {}
    if (form.value.templateId) filter.templateId = form.value.templateId
    if (form.value.caId) filter.caId = form.value.caId
    if (form.value.keychain) filter.keychain = form.value.keychain
    const input: PolicyInput = {
      name: form.value.name,
      description: form.value.description,
      filter,
      renewBeforeDays: Number(form.value.renewBeforeDays),
      enabled: form.value.enabled,
      autoReissue: form.value.autoReissue,
    }
    if (isEdit.value && existing.value) {
      pki.updatePolicy(existing.value.id, input)
      ui.closeDialog()
      ui.notify({ tone: 'success', title: '续期策略已更新', detail: `「${input.name}」已保存，下一次调度将使用新配置。` })
    } else {
      pki.createPolicy(input)
      ui.closeDialog()
      ui.navigate('automation')
      ui.notify({
        tone: 'success',
        title: '续期策略已创建',
        detail: `「${input.name}」提前 ${input.renewBeforeDays} 天处理，当前${input.enabled ? '已启用' : '处于暂停状态'}。`,
      })
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存续期策略失败，请检查参数。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal :title="title" :subtitle="subtitle" :icon="RefreshCw" :width="680" :dismissable="!busy" @close="emit('close')">
    <div class="form-section">
      <div class="form-section-title">策略信息</div>
      <div class="form-grid">
        <label class="field span-2">
          <span class="field-label">策略名称</span>
          <input
            v-model="form.name"
            class="input"
            type="text"
            maxlength="80"
            placeholder="例如：内部服务证书自动续期"
            data-autofocus
          />
        </label>
        <label class="field span-2">
          <span class="field-label">描述<span class="field-optional">可选</span></span>
          <textarea
            v-model="form.description"
            class="textarea"
            rows="2"
            maxlength="280"
            placeholder="说明策略目标、适用范围与例外情况。"
          />
        </label>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title">匹配范围</div>
      <div class="form-grid">
        <label class="field">
          <span class="field-label">证书模板</span>
          <select v-model="form.templateId" class="select">
            <option value="">所有模板</option>
            <option v-for="template in templateOptions" :key="template.id" :value="template.id">
              {{ template.name }}{{ template.enabled ? '' : '（已停用）' }}
            </option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">签发 CA</span>
          <select v-model="form.caId" class="select">
            <option value="">任何 CA</option>
            <option v-for="ca in caOptions" :key="ca.id" :value="ca.id">{{ ca.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">钥匙串</span>
          <select v-model="form.keychain" class="select">
            <option value="">任何钥匙串</option>
            <option v-for="keychain in KEYCHAINS" :key="keychain" :value="keychain">{{ keychain }}钥匙串</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">提前续期天数</span>
          <select v-model.number="form.renewBeforeDays" class="select">
            <option v-for="days in DAY_OPTIONS" :key="days" :value="days">到期前 {{ days }} 天</option>
          </select>
          <span class="field-hint">证书剩余天数小于等于该值时进入续期窗口；已过期证书也会被处理。</span>
        </label>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title">续期行为</div>
      <div class="policy-switch-row">
        <div class="policy-switch-text">
          <strong>到期时生成新密钥（重新签发）</strong>
          <span>关闭时沿用现有密钥继续续期；缺少私钥或密钥已退役的证书仍会自动生成新密钥。</span>
        </div>
        <ToggleSwitch v-model="form.autoReissue" label="到期时生成新密钥" />
      </div>
      <div class="policy-switch-row">
        <div class="policy-switch-text">
          <strong>启用策略</strong>
          <span>暂停后不会参与“运行全部已启用”，但仍可手动立即运行。</span>
        </div>
        <ToggleSwitch v-model="form.enabled" label="启用策略" />
      </div>
    </div>

    <div class="issue-preview">
      <div class="issue-preview-main">
        <div class="issue-preview-name">{{ form.name.trim() || '未命名策略' }}</div>
        <div class="issue-preview-sub">{{ scopeSummary }}</div>
      </div>
      <div class="issue-preview-tags">
        <span class="tag">匹配 {{ matchedCerts.length }} 张</span>
        <span class="tag" :class="{ 'is-warning': dueCerts.length > 0 }">当前窗口 {{ dueCerts.length }} 张</span>
        <span class="tag">{{ form.autoReissue ? '生成新密钥' : '沿用密钥' }}</span>
      </div>
    </div>

    <div class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <p>
        自动续期仅为本地模拟：不会发送 ACME / SCEP 请求或连接真实 CA。运行时会跳过已吊销、签发 CA
        不可用、模板已停用或私钥锁定且未开启重新生成密钥的证书，并把跳过原因写入执行结果与审计日志。
      </p>
    </div>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !canSubmit" @click="submit">
        <RefreshCw :size="13" :stroke-width="1.8" />{{ busy ? '正在保存…' : isEdit ? '保存更改' : '创建策略' }}
      </button>
    </template>
  </Modal>
</template>
