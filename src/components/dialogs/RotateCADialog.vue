<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight, Info, RefreshCw, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import { CA_STATUS_META, daysUntil, getCAStatus } from '@/lib/pki'
import type { CertificateAuthority, KeyAlgorithm } from '@/types'

const props = defineProps<{ caId: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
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

const ca = computed(() => pki.data.cas.find((item) => item.id === props.caId) ?? null)

function resolveActiveParent(startId: string | undefined): CertificateAuthority | undefined {
  let cursor = startId
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const parent = pki.data.cas.find((item) => item.id === cursor)
    if (!parent) return undefined
    if (parent.retired && parent.supersededBy) {
      cursor = parent.supersededBy
      continue
    }
    return parent
  }
  return undefined
}

const activeParent = computed(() =>
  ca.value?.kind === 'intermediate' ? resolveActiveParent(ca.value.parentId) : undefined,
)
const maxYears = computed(() => {
  if (!ca.value) return 0
  if (ca.value.kind === 'root') return 20
  const parent = activeParent.value
  if (!parent) return 0
  return Math.max(0, Math.min(20, Math.floor(daysUntil(parent.notAfter, now) / 365)))
})
const yearOptions = computed(() => [1, 2, 3, 5, 8, 10, 15, 20].filter((year) => year <= maxYears.value))
const preferredYears = computed(() => (ca.value?.kind === 'root' ? 10 : 3))
const initialYears = yearOptions.value.includes(preferredYears.value)
  ? preferredYears.value
  : (yearOptions.value[yearOptions.value.length - 1] ?? 1)

const initialStorage: CAStorage = (ca.value?.keyStorage ?? '').includes('HSM')
  ? 'hsm'
  : (ca.value?.keyStorage ?? '').includes('系统')
    ? 'system'
    : 'encrypted'

const form = ref({
  validityYears: initialYears,
  keySpec: ca.value?.kind === 'root' ? 'RSA:4096' : 'ECDSA:384',
  storage: initialStorage,
})

const selectedKey = computed<KeyOption>(() => KEY_OPTIONS.find((option) => option.value === form.value.keySpec) ?? KEY_OPTIONS[0]!)
const selectedStorage = computed(() => STORAGE_OPTIONS.find((option) => option.value === form.value.storage) ?? STORAGE_OPTIONS[0]!)
const linkedTemplates = computed(() =>
  ca.value ? pki.data.templates.filter((template) => template.allowedCaIds.includes(ca.value!.id)) : [],
)
const newName = computed(() => (ca.value ? `${ca.value.name} · ${new Date().getFullYear()}` : '新 CA'))
const canRotate = computed(() =>
  Boolean(ca.value && ca.value.managed && !ca.value.retired && yearOptions.value.length > 0),
)
const busy = ref(false)
const error = ref('')

function submit(): void {
  if (busy.value || !ca.value) return
  error.value = ''
  if (!canRotate.value) {
    error.value = '当前 CA 不支持轮换：外部 CA 为只读，已退役 CA 不能再次轮换。'
    return
  }
  const key = selectedKey.value
  busy.value = true
  try {
    const result = pki.rotateCA({
      caId: ca.value.id,
      validityYears: form.value.validityYears,
      keyAlgorithm: key.algorithm,
      keySize: key.keySize,
      storage: form.value.storage,
    })
    ui.closeDialog()
    ui.openCA(result.caId)
    ui.notify({
      tone: 'success',
      title: 'CA 已轮换',
      detail: `新 CA「${result.name}」已生效；原 CA 已退役并保留用于验证既有证书。新 CA 的 CRL #1 与 OCSP 响应器已初始化。`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'CA 轮换失败，请检查参数后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="轮换 CA"
    :subtitle="ca ? ca.name : '未找到 CA'"
    :icon="RefreshCw"
    tone="warning"
    :width="680"
    :dismissable="!busy"
    @close="emit('close')"
  >
    <template v-if="ca && ca.managed && !ca.retired">
      <div class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">轮换会创建新 CA 并退役当前 CA</div>
          <p>
            新 CA 将拥有新的模拟密钥、证书、CRL 与 OCSP 配置。当前 CA 会被标记为“已退役”，其证书保留用于验证既有证书，但不再用于新签发。
            {{
              ca.kind === 'root'
                ? ' 新根 CA 将作为新的受管根 CA；既有中间 CA 仍挂在旧根 CA 下，可稍后由新根重新签发。'
                : ' 新中间 CA 将继承原 CA 的签发模板，并由当前有效的父 CA 签发。'
            }}
          </p>
        </div>
      </div>

      <div class="rotate-flow">
        <div class="rotate-node is-old">
          <div class="rotate-node-label">当前 CA · 将退役</div>
          <div class="rotate-node-name">{{ ca.name }}</div>
          <div class="rotate-node-meta">
            {{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }} · {{ CA_STATUS_META[getCAStatus(ca, now)].label }} · 路径约束
            {{ ca.pathLen }}
          </div>
        </div>
        <ArrowRight class="rotate-arrow" :size="16" :stroke-width="1.8" />
        <div class="rotate-node is-new">
          <div class="rotate-node-label">新 CA · 将生效</div>
          <div class="rotate-node-name">{{ newName }}</div>
          <div class="rotate-node-meta">
            {{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }} · 有效期 {{ form.validityYears }} 年 · 路径约束
            {{ ca.pathLen }}
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">新 CA 参数</div>
        <div class="form-grid">
          <label class="field">
            <span class="field-label">有效期</span>
            <select v-model.number="form.validityYears" class="select">
              <option v-for="year in yearOptions" :key="year" :value="year">{{ year }} 年</option>
            </select>
            <span class="field-hint">
              {{
                ca.kind === 'root'
                  ? '新根 CA 的有效期可独立设置；旧根 CA 到期时间保持不变。'
                  : `不能超过父 CA「${activeParent?.name ?? '—'}」的剩余有效期。`
              }}
            </span>
          </label>
          <label class="field">
            <span class="field-label">新密钥算法</span>
            <select v-model="form.keySpec" class="select">
              <option v-for="option in KEY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <span class="field-hint">当前 CA 密钥为 {{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }}；旧密钥版本将标记为已退役。</span>
          </label>
          <label class="field span-2">
            <span class="field-label">新私钥存储与保护</span>
            <select v-model="form.storage" class="select">
              <option v-for="option in STORAGE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
            <span class="field-hint">保护方式：{{ selectedStorage.hint }}。原型不会生成或导出真实密钥材料。</span>
          </label>
        </div>
      </div>

      <div class="rotate-facts">
        <div><span>继承配置</span><strong>路径长度约束 {{ ca.pathLen }} · 最大有效期 {{ ca.maxValidityDays }} 天</strong></div>
        <div><span>签发模板</span><strong>{{ linkedTemplates.length }} 个（{{ linkedTemplates.map((template) => template.name).join('、') || '无' }}）</strong></div>
        <div><span>历史吊销</span><strong>旧 CA 的 CRL / OCSP 保留；新 CA 从 CRL #1 开始</strong></div>
      </div>

      <div class="notice is-info">
        <Info :size="14" :stroke-width="1.8" />
        <p>
          轮换为本地模拟：不会在 HSM 中生成真实密钥，也不会修改系统信任存储。操作完成后会自动切换到新 CA
          的详情页，并在审计日志中记录轮换关系。
        </p>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <template v-else>
      <div class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <p>当前 CA 不支持轮换：外部 CA 为只读参考，已退役的 CA 不能再次轮换。</p>
      </div>
    </template>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !canRotate" @click="submit">
        <RefreshCw :size="13" :stroke-width="1.8" />{{ busy ? '正在轮换…' : '轮换 CA' }}
      </button>
    </template>
  </Modal>
</template>
