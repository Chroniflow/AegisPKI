<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { GitBranch, Info, Shield, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import { daysUntil, getCAStatus } from '@/lib/pki'
import type { CertificateAuthority, KeyAlgorithm } from '@/types'

const props = defineProps<{ caKind: 'root' | 'intermediate'; parentId?: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

type CAStorage = 'hsm' | 'encrypted' | 'system'

interface KeyOption {
  value: string
  algorithm: KeyAlgorithm
  keySize: number
  label: string
}

const KEY_OPTIONS: KeyOption[] = [
  { value: 'RSA:4096', algorithm: 'RSA', keySize: 4096, label: 'RSA 4096 · 推荐用于根 CA' },
  { value: 'RSA:3072', algorithm: 'RSA', keySize: 3072, label: 'RSA 3072' },
  { value: 'ECDSA:384', algorithm: 'ECDSA', keySize: 384, label: 'ECDSA P-384 · 推荐用于中间 CA' },
  { value: 'ECDSA:256', algorithm: 'ECDSA', keySize: 256, label: 'ECDSA P-256' },
]

const STORAGE_OPTIONS: { value: CAStorage; label: string; hint: string }[] = [
  { value: 'hsm', label: 'HSM（模拟）· 推荐', hint: 'PKCS#11 · 需双人授权' },
  { value: 'encrypted', label: '本地钥匙串（加密）', hint: '口令加密（模拟）' },
  { value: 'system', label: '系统钥匙串', hint: '系统密钥保护（模拟）' },
]

const eligibleParents = computed<CertificateAuthority[]>(() =>
  pki.data.cas.filter((ca) => {
    if (!ca.managed || ca.pathLen <= 0 || ca.offline) return false
    const status = getCAStatus(ca, now)
    if (status !== 'active' && status !== 'expiring') return false
    return ca.privateKeyState !== 'missing' && ca.privateKeyState !== 'external'
  }),
)

const parentId = ref(
  props.parentId && eligibleParents.value.some((ca) => ca.id === props.parentId)
    ? props.parentId
    : (eligibleParents.value[0]?.id ?? ''),
)
const selectedParent = computed(() => eligibleParents.value.find((ca) => ca.id === parentId.value) ?? null)

const maxYears = computed(() => {
  if (props.caKind === 'root') return 20
  const parent = selectedParent.value
  if (!parent) return 0
  return Math.max(0, Math.min(20, Math.floor(daysUntil(parent.notAfter, now) / 365)))
})
const yearOptions = computed(() => [1, 2, 3, 5, 8, 10, 15, 20].filter((year) => year <= maxYears.value))

const maxPathLen = computed(() => {
  if (props.caKind === 'root') return 3
  return selectedParent.value ? Math.max(0, selectedParent.value.pathLen - 1) : 0
})
const pathLenOptions = computed(() => Array.from({ length: maxPathLen.value + 1 }, (_, index) => index))

const templateOptions = computed(() => pki.data.templates.filter((template) => template.enabled))

const preferredYears = computed(() => (props.caKind === 'root' ? 10 : 3))
const initialYears = yearOptions.value.includes(preferredYears.value)
  ? preferredYears.value
  : (yearOptions.value[yearOptions.value.length - 1] ?? 1)

const form = ref({
  name: '',
  organization: 'Aegis Labs',
  country: 'CN',
  validityYears: initialYears,
  keySpec: props.caKind === 'root' ? 'RSA:4096' : 'ECDSA:384',
  storage: 'hsm' as CAStorage,
  pathLen: props.caKind === 'root' ? 2 : 0,
  templateIds: props.caKind === 'intermediate' ? templateOptions.value.slice(0, 2).map((template) => template.id) : [],
  description: '',
})

const selectedKey = computed<KeyOption>(() => KEY_OPTIONS.find((option) => option.value === form.value.keySpec) ?? KEY_OPTIONS[0]!)
const selectedStorage = computed(() => STORAGE_OPTIONS.find((option) => option.value === form.value.storage) ?? STORAGE_OPTIONS[0]!)
const busy = ref(false)
const error = ref('')

watch(parentId, () => {
  if (form.value.pathLen > maxPathLen.value) form.value.pathLen = maxPathLen.value
  if (!yearOptions.value.includes(form.value.validityYears)) {
    form.value.validityYears = yearOptions.value[yearOptions.value.length - 1] ?? 1
  }
  error.value = ''
})

const title = computed(() => (props.caKind === 'root' ? '新建根 CA' : '新建中间 CA'))
const subtitle = computed(() =>
  backend.isRemote
    ? props.caKind === 'root'
      ? '在 UCM 中创建自签名根 CA；私钥由 UCM 生成并保管。'
      : '由 UCM 中的父 CA 签发中间 CA；私钥由 UCM 生成并保管。'
    : props.caKind === 'root'
      ? '创建自签名信任锚，仅用于签发中间 CA。'
      : '由受管父 CA 签发，用于日常终端证书签发。',
)
const canSubmit = computed(() => {
  if (!form.value.name.trim() || !form.value.organization.trim()) return false
  if (props.caKind === 'intermediate' && (!selectedParent.value || yearOptions.value.length === 0)) return false
  return true
})

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  if (!form.value.name.trim()) {
    error.value = '请填写 CA 名称。'
    return
  }
  if (props.caKind === 'intermediate' && !selectedParent.value) {
    error.value = '请选择可用的父 CA。'
    return
  }
  if (props.caKind === 'intermediate' && yearOptions.value.length === 0) {
    error.value = '父 CA 的剩余有效期不足一年，无法创建中间 CA。'
    return
  }
  const key = selectedKey.value
  busy.value = true
  try {
    if (backend.isRemote) {
      const created = await backend.createCA({
        kind: props.caKind,
        name: form.value.name,
        organization: form.value.organization,
        country: form.value.country,
        validityYears: form.value.validityYears,
        keyAlgorithm: key.algorithm,
        keySize: key.keySize,
        storage: 'encrypted',
        pathLen: form.value.pathLen,
        parentId: props.caKind === 'intermediate' ? parentId.value : undefined,
        templateIds: [],
        description: '',
      })
      ui.closeDialog()
      ui.openCA(created.id)
      ui.notify({
        tone: 'success',
        title: props.caKind === 'root' ? 'UCM 已创建根 CA' : 'UCM 已创建中间 CA',
        detail: `「${created.name ?? form.value.name}」已加入 UCM，私钥由 UCM 生成并保管；后续签发与 CRL 由 UCM 执行。`,
      })
      return
    }
    const result = pki.createCA({
      kind: props.caKind,
      name: form.value.name,
      organization: form.value.organization,
      country: form.value.country,
      validityYears: form.value.validityYears,
      keyAlgorithm: key.algorithm,
      keySize: key.keySize,
      storage: form.value.storage,
      pathLen: form.value.pathLen,
      parentId: props.caKind === 'intermediate' ? parentId.value : undefined,
      templateIds: props.caKind === 'intermediate' ? form.value.templateIds : [],
      description: form.value.description,
    })
    ui.closeDialog()
    ui.openCA(result.caId)
    ui.notify({
      tone: 'success',
      title: props.caKind === 'root' ? '根 CA 已创建' : '中间 CA 已创建',
      detail: `「${result.name}」已加入受管 CA，并初始化 CRL #1 与 OCSP 响应器（模拟）。`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建 CA 失败，请检查参数后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    :title="title"
    :subtitle="subtitle"
    :icon="caKind === 'root' ? Shield : GitBranch"
    :width="700"
    :dismissable="!busy"
    @close="emit('close')"
  >
    <template v-if="caKind === 'root' || eligibleParents.length > 0">
      <div class="form-section">
        <div class="form-section-title">CA 身份</div>
        <div class="form-grid">
          <label v-if="caKind === 'intermediate'" class="field span-2">
            <span class="field-label">父 CA</span>
            <select v-model="parentId" class="select">
              <option v-for="parent in eligibleParents" :key="parent.id" :value="parent.id">
                {{ parent.name }} · 路径约束 {{ parent.pathLen }} · 剩余 {{ Math.floor(daysUntil(parent.notAfter, now) / 365) }} 年
              </option>
            </select>
            <span v-if="selectedParent" class="field-hint">
              新 CA 证书将由「{{ selectedParent.name }}」签发；有效期不能超过父 CA 的剩余有效期。
            </span>
          </label>

          <label class="field span-2">
            <span class="field-label">CA 名称（Common Name）</span>
            <input
              v-model="form.name"
              class="input"
              type="text"
              maxlength="80"
              :placeholder="caKind === 'root' ? 'Aegis Root CA 2027' : 'Aegis Engineering CA'"
              data-autofocus
            />
            <span class="field-hint">将写入 CA 证书 Subject 的 CN 字段，也会显示在 CA 树与签发者列表中。</span>
          </label>

          <label class="field">
            <span class="field-label">组织（O）</span>
            <input v-model="form.organization" class="input" type="text" maxlength="80" />
          </label>
          <label class="field">
            <span class="field-label">国家 / 地区（C）</span>
            <input v-model="form.country" class="input" type="text" maxlength="2" />
          </label>
          <label v-if="!backend.isRemote" class="field span-2">
            <span class="field-label">描述<span class="field-optional">可选</span></span>
            <textarea
              v-model="form.description"
              class="textarea"
              rows="2"
              maxlength="240"
              placeholder="说明此 CA 的用途、信任边界与运维要求。"
            />
          </label>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">{{ backend.isRemote ? '密钥与有效期' : '密钥、保护与有效期' }}</div>
        <div class="form-grid">
          <label class="field">
            <span class="field-label">密钥算法</span>
            <select v-model="form.keySpec" class="select">
              <option v-for="option in KEY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <span class="field-hint">密钥算法同时决定新 CA 证书的签名算法（子 CA 由父 CA 签名）。</span>
          </label>

          <label v-if="!backend.isRemote" class="field">
            <span class="field-label">私钥存储与保护</span>
            <select v-model="form.storage" class="select">
              <option v-for="option in STORAGE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <span class="field-hint">保护方式：{{ selectedStorage.hint }}。原型不会生成真实密钥材料。</span>
          </label>

          <label class="field">
            <span class="field-label">有效期</span>
            <select v-model.number="form.validityYears" class="select">
              <option v-for="year in yearOptions" :key="year" :value="year">{{ year }} 年</option>
            </select>
            <span class="field-hint">
              {{
                caKind === 'root'
                  ? '根 CA 建议使用较长有效期；轮换时会生成新的根 CA 并退役当前 CA。'
                  : '中间 CA 有效期不得超过父 CA 的剩余有效期。'
              }}
            </span>
          </label>

          <label v-if="!backend.isRemote" class="field">
            <span class="field-label">路径长度约束</span>
            <select v-model.number="form.pathLen" class="select">
              <option v-for="value in pathLenOptions" :key="value" :value="value">
                {{ value === 0 ? '0 · 仅签发终端证书' : `${value} · 可再签发 ${value} 级中间 CA` }}
              </option>
            </select>
            <span class="field-hint">写入 Basic Constraints 的 pathLen；0 表示不能再签发下级 CA。</span>
          </label>
        </div>
      </div>

      <div v-if="caKind === 'intermediate' && !backend.isRemote" class="form-section">
        <div class="form-section-title">允许的签发模板</div>
        <div class="check-grid">
          <label v-for="template in templateOptions" :key="template.id" class="check-row">
            <input v-model="form.templateIds" type="checkbox" :value="template.id" />
            <span>
              {{ template.name }}
              <span class="check-hint">{{ formatKeyAlgorithm(template.keyAlgorithm, template.keySize) }} · 默认 {{ template.defaultValidityDays }} 天</span>
            </span>
          </label>
        </div>
        <p class="field-hint template-hint">
          仅勾选的模板可在签发证书、续期与自动续期时使用；之后可在 CA 配置中调整授权。
        </p>
      </div>

      <div class="issue-preview">
        <div class="issue-preview-main">
          <div class="issue-preview-name">{{ form.name.trim() || '未命名 CA' }}</div>
          <div class="issue-preview-sub">
            {{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }} ·
            {{ backend.isRemote ? 'UCM 生成并托管私钥' : selectedStorage.hint }} · 有效期 {{ form.validityYears }} 年
          </div>
        </div>
        <div class="issue-preview-tags">
          <span class="tag">{{ caKind === 'root' ? '根 CA' : '中间 CA' }}</span>
          <span v-if="!backend.isRemote" class="tag">路径约束 {{ form.pathLen }}</span>
          <span v-if="caKind === 'intermediate' && !backend.isRemote" class="tag">{{ form.templateIds.length }} 个模板</span>
          <span v-if="backend.isRemote" class="tag">UCM 托管</span>
        </div>
      </div>

      <div class="notice is-info">
        <Info :size="14" :stroke-width="1.8" />
        <p v-if="backend.isRemote">
          创建请求经服务端网关提交给 UCM：由 UCM 生成 CA 密钥并签发 CA 证书，私钥保留在 UCM 服务端。
          路径约束、模板授权与 HSM 等存储选项请在 UCM 控制台中管理；本工作台不会接触私钥，也不会写入系统信任存储。
        </p>
        <p v-else>
          创建为本地模拟：会生成模拟 CA 证书与私钥元数据，并初始化 CRL #1、OCSP 响应器与审计记录。
          不会生成真实密钥，也不会写入系统信任存储。
        </p>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <template v-else>
      <div class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">没有可用的父 CA</div>
          <p>
            {{ backend.isRemote
              ? 'UCM 中没有可用作父 CA 的活动 CA；请先在 UCM 控制台或本工作台创建一个根 CA。'
              : '需要父 CA 处于活动状态、路径长度约束大于 0 且私钥可用。请先创建一个根 CA。' }}
          </p>
        </div>
      </div>
    </template>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !canSubmit" @click="submit">
        <component :is="caKind === 'root' ? Shield : GitBranch" :size="13" :stroke-width="1.8" />
        {{ busy ? '正在创建…' : title }}
      </button>
    </template>
  </Modal>
</template>
