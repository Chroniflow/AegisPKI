<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Info, RotateCcw, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { allSystemTrust } from '@/lib/certFactory'
import {
  EFFECTIVE_TRUST_META,
  TRUST_POLICIES,
  TRUST_POLICY_LABELS,
  TRUST_PURPOSES,
  formatDateTime,
  getEffectiveTrust,
} from '@/lib/pki'
import type { Certificate, TrustPolicy, TrustPurpose } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()
const readOnly = computed(() => backend.isRemote)

type TrustSettings = Record<TrustPurpose, TrustPolicy>

function cloneSettings(settings: TrustSettings): TrustSettings {
  return { ...settings }
}

const draft = ref<TrustSettings>(cloneSettings(props.cert.trustSettings))
const baseline = ref<TrustSettings>(cloneSettings(props.cert.trustSettings))

watch(
  () => props.cert.trustSettings,
  (value) => {
    const next = cloneSettings(value)
    baseline.value = next
    draft.value = cloneSettings(next)
  },
  { deep: true },
)

const trustMeta = computed(() => EFFECTIVE_TRUST_META[getEffectiveTrust(props.cert, now)])
const baselineLabel = computed(() =>
  props.cert.trustBase === 'trusted' ? '受信任' : props.cert.trustBase === 'untrusted' ? '不受信任' : '尚未评估',
)
const changedPurposes = computed(() => TRUST_PURPOSES.filter((purpose) => draft.value[purpose.key] !== baseline.value[purpose.key]))
const changedLabels = computed(() =>
  changedPurposes.value.map(
    (purpose) => `${purpose.label}：${TRUST_POLICY_LABELS[baseline.value[purpose.key]]} → ${TRUST_POLICY_LABELS[draft.value[purpose.key]]}`,
  ),
)
const isDirty = computed(() => changedPurposes.value.length > 0)
const canRestoreDefaults = computed(() => TRUST_PURPOSES.some((purpose) => draft.value[purpose.key] !== 'system'))
const expectedEffectiveLabel = computed(() => {
  const values = Object.values(draft.value)
  if (values.includes('never')) return '不受信任（存在“从不信任”策略）'
  if (values.includes('always')) return '受信任（管理员覆盖）'
  return baselineLabel.value
})

function setPolicy(purpose: TrustPurpose, policy: TrustPolicy): void {
  if (readOnly.value) return
  draft.value = { ...draft.value, [purpose]: policy }
}

function discardDraft(): void {
  draft.value = cloneSettings(baseline.value)
}

function restoreDefaults(): void {
  draft.value = allSystemTrust()
}

function applyChanges(): void {
  if (readOnly.value) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式下信任状态只读',
      detail: '信任状态由 UCM 证书链与吊销记录决定，本工作台不会在 UCM 模式下应用本地信任覆盖。',
    })
    return
  }
  if (!isDirty.value) return
  const currentDraft = cloneSettings(draft.value)
  const labels = [...changedLabels.value]
  const hasNever = Object.values(currentDraft).includes('never')
  const details: { label: string; value: string }[] = [
    { label: '证书', value: props.cert.name },
    { label: '策略变更', value: labels.join('；') },
    { label: '预期生效状态', value: expectedEffectiveLabel.value },
  ]
  ui.requestConfirm({
    title: '应用信任设置',
    message: '将更新此证书的信任策略。更改仅影响本工作台的模拟校验，不会写入系统信任存储。',
    details,
    tone: hasNever ? 'warning' : 'default',
    confirmLabel: '应用更改',
    onConfirm: () => {
      const result = pki.applyTrustSettings(props.cert.id, currentDraft)
      if (result.changed.length === 0) {
        ui.notify({ tone: 'info', title: '没有需要应用的更改' })
        return
      }
      baseline.value = cloneSettings(currentDraft)
      draft.value = cloneSettings(currentDraft)
      const override = Object.values(currentDraft).some((value) => value !== 'system')
      ui.notify({
        tone: 'success',
        title: '信任设置已应用',
        detail: `已更新 ${result.changed.length} 项信任策略，策略来源：${override ? '管理员覆盖' : '系统策略'}。`,
      })
    },
  })
}
</script>

<template>
  <div class="detail-tab trust-tab">
    <div v-if="readOnly" class="notice is-info detail-notice">
      <Info :size="14" :stroke-width="1.8" />
      <p>
        当前信任状态来自 UCM 的证书链评估（受管 CA、吊销与有效期），在该模式下只读。本工作台不会把“始终信任 / 从不信任”等本地覆盖写入
        UCM，也不会修改系统信任存储。
      </p>
    </div>
    <div class="trust-summary">
      <div class="trust-summary-item">
        <span class="preview-label">当前生效</span>
        <span class="status-pill" :class="`tone-${trustMeta.tone}`"><span class="status-dot" />{{ trustMeta.label }}</span>
      </div>
      <div class="trust-summary-item">
        <span class="preview-label">策略来源</span>
        <span class="tag" :class="cert.trustSource === '管理员覆盖' ? 'is-accent' : ''">{{ cert.trustSource }}</span>
      </div>
      <div class="trust-summary-item">
        <span class="preview-label">系统基线</span>
        <span>{{ baselineLabel }}</span>
      </div>
      <div class="trust-summary-item">
        <span class="preview-label">变更历史</span>
        <span>{{ cert.trustHistory.length }} 条记录</span>
      </div>
    </div>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>信任用途</h3>
        <span class="detail-section-hint">
          {{ readOnly ? 'UCM 模式下信任用途由服务端链评估决定，本页只读。' : '为每个用途选择系统默认、始终信任或从不信任；任一用途设为“从不信任”会使证书整体不受信任。' }}
        </span>
      </div>
      <div class="trust-purpose-list">
        <div v-for="purpose in TRUST_PURPOSES" :key="purpose.key" class="trust-purpose-row">
          <div class="trust-purpose-text">
            <div class="trust-purpose-title">
              {{ purpose.label }}
              <span v-if="draft[purpose.key] !== 'system'" class="tag is-accent">已覆盖</span>
            </div>
            <p>{{ purpose.description }}</p>
          </div>
          <div class="segmented is-small trust-choice" role="group" :aria-label="`${purpose.label} 信任策略`">
            <button
              v-for="choice in TRUST_POLICIES"
              :key="choice.value"
              type="button"
              :class="{ 'is-active': draft[purpose.key] === choice.value }"
              :disabled="readOnly"
              @click="setPolicy(purpose.key, choice.value)"
            >
              {{ choice.label }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <div class="trust-actions-bar" :class="{ 'is-dirty': isDirty }">
      <div class="trust-actions-status">
        <TriangleAlert v-if="isDirty" :size="14" :stroke-width="1.8" />
        <span>{{ isDirty ? `${changedPurposes.length} 项更改尚未应用` : '当前设置已与已保存策略一致' }}</span>
      </div>
      <div class="trust-actions-buttons">
        <button v-if="isDirty" type="button" class="btn btn-sm btn-ghost" @click="discardDraft">放弃更改</button>
        <button type="button" class="btn btn-sm" :disabled="!canRestoreDefaults || readOnly" @click="restoreDefaults">
          <RotateCcw :size="13" :stroke-width="1.8" />恢复默认
        </button>
        <button type="button" class="btn btn-sm btn-primary" :disabled="!isDirty || readOnly" @click="applyChanges">
          <ShieldCheck :size="13" :stroke-width="1.8" />应用信任设置
        </button>
      </div>
    </div>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>策略变更记录</h3>
        <span class="detail-section-hint">共 {{ cert.trustHistory.length }} 条 · 最新在前</span>
      </div>
      <div class="trust-history">
        <div v-for="entry in cert.trustHistory" :key="entry.id" class="history-row">
          <div class="history-time mono">{{ formatDateTime(entry.at) }}</div>
          <div class="history-body">
            <div class="history-head">
              <strong>{{ entry.action }}</strong>
              <span class="tag" :class="entry.source === '管理员覆盖' ? 'is-accent' : ''">{{ entry.source }}</span>
              <span class="history-actor">{{ entry.actor }}</span>
            </div>
            <p>{{ entry.summary }}</p>
          </div>
        </div>
      </div>
    </section>

    <div class="notice is-info detail-notice">
      <Info :size="14" :stroke-width="1.8" />
      <p v-if="readOnly">
        UCM 模式下本页展示服务端评估结果；证书签发、吊销与 CRL 已由 UCM 管理，本地不改写信任策略。
      </p>
      <p v-else>信任设置仅影响本工作台的模拟校验与信任状态，不会写入系统信任存储，也不会生成真实策略文件。</p>
    </div>
  </div>
</template>
