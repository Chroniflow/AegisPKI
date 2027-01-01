<script setup lang="ts">
import { computed, ref } from 'vue'
import { Info, SlidersHorizontal, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import {
  EKU_LABELS,
  KEY_USAGE_LABELS,
  TEMPLATE_CATEGORY_LABELS,
  formatKeyAlgorithm,
} from '@/lib/certFactory'
import { CA_STATUS_META, getCAStatus } from '@/lib/pki'
import type { CertTemplate, CreateTemplateArgs, KeyAlgorithm, TemplateCategory } from '@/types'

const props = defineProps<{ templateId?: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const now = Date.now()

interface KeyOption {
  value: string
  algorithm: KeyAlgorithm
  keySize: number
  label: string
}

const KEY_OPTIONS: KeyOption[] = [
  { value: 'ECDSA:256', algorithm: 'ECDSA', keySize: 256, label: 'ECDSA P-256' },
  { value: 'ECDSA:384', algorithm: 'ECDSA', keySize: 384, label: 'ECDSA P-384' },
  { value: 'RSA:2048', algorithm: 'RSA', keySize: 2048, label: 'RSA 2048' },
  { value: 'RSA:3072', algorithm: 'RSA', keySize: 3072, label: 'RSA 3072' },
  { value: 'RSA:4096', algorithm: 'RSA', keySize: 4096, label: 'RSA 4096' },
  { value: 'Ed25519:256', algorithm: 'Ed25519', keySize: 256, label: 'Ed25519' },
]

const CATEGORY_OPTIONS: { value: TemplateCategory; label: string }[] = (
  Object.keys(TEMPLATE_CATEGORY_LABELS) as TemplateCategory[]
).map((value) => ({ value, label: TEMPLATE_CATEGORY_LABELS[value] }))

const USAGE_OPTIONS = Object.entries(KEY_USAGE_LABELS).map(([value, label]) => ({ value, label }))
const EKU_OPTIONS = Object.entries(EKU_LABELS).map(([value, label]) => ({ value, label }))

const CATEGORY_PRESETS: Record<
  TemplateCategory,
  { keyUsage: string[]; eku: string[]; keySpec: string; defaultValidityDays: number }
> = {
  'tls-server': {
    keyUsage: ['digitalSignature', 'keyEncipherment'],
    eku: ['serverAuth'],
    keySpec: 'ECDSA:256',
    defaultValidityDays: 365,
  },
  'tls-client': {
    keyUsage: ['digitalSignature'],
    eku: ['clientAuth'],
    keySpec: 'ECDSA:256',
    defaultValidityDays: 365,
  },
  smime: {
    keyUsage: ['digitalSignature', 'keyEncipherment'],
    eku: ['emailProtection'],
    keySpec: 'RSA:2048',
    defaultValidityDays: 365,
  },
  'code-signing': {
    keyUsage: ['digitalSignature'],
    eku: ['codeSigning'],
    keySpec: 'Ed25519:256',
    defaultValidityDays: 365,
  },
  custom: {
    keyUsage: ['digitalSignature'],
    eku: [],
    keySpec: 'ECDSA:256',
    defaultValidityDays: 365,
  },
}

const existing = computed<CertTemplate | undefined>(() =>
  props.templateId ? pki.data.templates.find((template) => template.id === props.templateId) : undefined,
)
const isEdit = computed(() => Boolean(props.templateId))

const allowedCAs = computed(() => pki.data.cas.filter((ca) => ca.managed && ca.kind === 'intermediate'))
const defaultAllowedCAId = computed(() => {
  const active = allowedCAs.value.find((ca) => {
    const status = getCAStatus(ca, now)
    return status === 'active' || status === 'expiring'
  })
  return active?.id ?? allowedCAs.value[0]?.id ?? ''
})

const existingKeySpec = existing.value ? `${existing.value.keyAlgorithm}:${existing.value.keySize}` : ''
const initialPreset = CATEGORY_PRESETS[existing.value?.category ?? 'tls-server']

const form = ref({
  name: existing.value?.name ?? '',
  description: existing.value?.description ?? '',
  category: (existing.value?.category ?? 'tls-server') as TemplateCategory,
  keySpec: KEY_OPTIONS.some((option) => option.value === existingKeySpec) ? existingKeySpec : initialPreset.keySpec,
  defaultValidityDays: existing.value?.defaultValidityDays ?? 365,
  keyUsage: existing.value ? [...existing.value.keyUsage] : [...initialPreset.keyUsage],
  eku: existing.value ? [...existing.value.eku] : [...initialPreset.eku],
  allowedCaIds: existing.value
    ? existing.value.allowedCaIds.filter((id) => allowedCAs.value.some((ca) => ca.id === id))
    : defaultAllowedCAId.value
      ? [defaultAllowedCAId.value]
      : [],
  enabled: existing.value?.enabled ?? true,
})

const busy = ref(false)
const error = ref('')

const selectedKey = computed<KeyOption>(() => KEY_OPTIONS.find((option) => option.value === form.value.keySpec) ?? KEY_OPTIONS[0]!)
const title = computed(() => (isEdit.value ? '编辑签发模板' : '新建签发模板'))
const subtitle = computed(() =>
  isEdit.value
    ? '修改仅影响之后的签发、续期与自动续期，不会改动已签发证书。'
    : '定义密钥用法、扩展密钥用法与允许使用的中间 CA。',
)

const canSubmit = computed(() =>
  Boolean(
    form.value.name.trim() &&
      form.value.keyUsage.length > 0 &&
      form.value.allowedCaIds.length > 0 &&
      Number.isInteger(Number(form.value.defaultValidityDays)) &&
      Number(form.value.defaultValidityDays) >= 1,
  ),
)

function onCategoryChange(): void {
  if (isEdit.value) return
  const preset = CATEGORY_PRESETS[form.value.category]
  form.value.keyUsage = [...preset.keyUsage]
  form.value.eku = [...preset.eku]
  form.value.keySpec = preset.keySpec
  form.value.defaultValidityDays = preset.defaultValidityDays
}

function submit(): void {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    const key = selectedKey.value
    const args: CreateTemplateArgs = {
      name: form.value.name,
      description: form.value.description,
      category: form.value.category,
      keyUsage: [...form.value.keyUsage],
      eku: [...form.value.eku],
      defaultValidityDays: Number(form.value.defaultValidityDays),
      keyAlgorithm: key.algorithm,
      keySize: key.keySize,
      allowedCaIds: [...form.value.allowedCaIds],
      enabled: form.value.enabled,
    }
    if (isEdit.value && existing.value) {
      pki.updateTemplate(existing.value.id, args)
      ui.closeDialog()
      ui.notify({ tone: 'success', title: '签发模板已更新', detail: `「${args.name}」的参数已保存，后续签发将使用新的默认配置。` })
    } else {
      const created = pki.createTemplate(args)
      ui.closeDialog()
      ui.openTemplates()
      ui.notify({ tone: 'success', title: '签发模板已创建', detail: `「${created.name}」已添加到签发模板列表。` })
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存签发模板失败，请检查参数。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal :title="title" :subtitle="subtitle" :icon="SlidersHorizontal" :width="700" :dismissable="!busy" @close="emit('close')">
    <div class="form-section">
      <div class="form-section-title">模板信息</div>
      <div class="form-grid">
        <label class="field span-2">
          <span class="field-label">模板名称</span>
          <input
            v-model="form.name"
            class="input"
            type="text"
            maxlength="60"
            placeholder="例如：内部设备服务器证书"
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
            placeholder="说明此模板的用途、适用对象与审批要求。"
          />
        </label>
        <label class="field">
          <span class="field-label">用途</span>
          <select v-model="form.category" class="select" @change="onCategoryChange">
            <option v-for="option in CATEGORY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <span class="field-hint">用途决定签发后证书在列表中的类型与默认建议。</span>
        </label>
        <label class="field">
          <span class="field-label">密钥算法</span>
          <select v-model="form.keySpec" class="select">
            <option v-for="option in KEY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <span class="field-hint">签发与自动续期时会按此算法生成模拟密钥元数据。</span>
        </label>
        <label class="field">
          <span class="field-label">默认有效期（天）</span>
          <input v-model.number="form.defaultValidityDays" class="input" type="number" min="1" max="3650" step="1" />
          <span class="field-hint">新建证书与自动续期的默认有效期，最终仍受签发 CA 的最大有效期限制。</span>
        </label>
        <div class="field">
          <span class="field-label">模板状态</span>
          <div class="form-row switch-row">
            <ToggleSwitch v-model="form.enabled" label="启用模板" />
            <span>{{ form.enabled ? '已启用，可用于签发与续期' : '已停用，不再用于新的签发与续期' }}</span>
          </div>
          <span class="field-hint">停用不会影响已签发证书，但自动续期会跳过使用此模板的证书。</span>
        </div>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title">密钥用法（Key Usage）</div>
      <div class="check-grid is-three">
        <label v-for="option in USAGE_OPTIONS" :key="option.value" class="check-row">
          <input v-model="form.keyUsage" type="checkbox" :value="option.value" />
          <span>{{ option.label }}</span>
        </label>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title">扩展密钥用法（Extended Key Usage）</div>
      <div class="check-grid is-three">
        <label v-for="option in EKU_OPTIONS" :key="option.value" class="check-row">
          <input v-model="form.eku" type="checkbox" :value="option.value" />
          <span>{{ option.label }}</span>
        </label>
      </div>
      <p class="field-hint template-hint">
        {{
          form.category === 'custom'
            ? '自定义模板可以不选择 EKU；如用于特定协议，请按需添加。'
            : 'TLS、S/MIME 与代码签名模板至少需要选择一项 EKU。'
        }}
      </p>
    </div>

    <div class="form-section">
      <div class="form-section-title">允许的中间 CA</div>
      <div v-if="allowedCAs.length > 0" class="check-grid">
        <label v-for="ca in allowedCAs" :key="ca.id" class="check-row">
          <input v-model="form.allowedCaIds" type="checkbox" :value="ca.id" />
          <span>
            {{ ca.name }}
            <span class="check-hint">
              {{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }} · 路径约束 {{ ca.pathLen }} ·
              {{ CA_STATUS_META[getCAStatus(ca, now)].label }}
            </span>
          </span>
        </label>
      </div>
      <div v-else class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <p>当前没有可授权的中间 CA。请先创建中间 CA，再回来配置模板。</p>
      </div>
    </div>

    <div class="issue-preview">
      <div class="issue-preview-main">
        <div class="issue-preview-name">{{ form.name.trim() || '未命名模板' }}</div>
        <div class="issue-preview-sub">
          {{ TEMPLATE_CATEGORY_LABELS[form.category] }} · {{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }} · 默认
          {{ form.defaultValidityDays || 0 }} 天
        </div>
      </div>
      <div class="issue-preview-tags">
        <span class="tag">{{ form.allowedCaIds.length }} 个 CA</span>
        <span class="tag">{{ form.eku.length }} 项 EKU</span>
        <span class="tag" :class="{ 'is-warning': !form.enabled }">{{ form.enabled ? '启用' : '停用' }}</span>
      </div>
    </div>

    <div class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <p>模板只定义签发参数，不包含任何密钥或 CA 私钥材料。保存后会记录到审计日志，并立即用于后续签发与续期。</p>
    </div>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !canSubmit" @click="submit">
        <SlidersHorizontal :size="13" :stroke-width="1.8" />{{ busy ? '正在保存…' : isEdit ? '保存更改' : '创建模板' }}
      </button>
    </template>
  </Modal>
</template>
