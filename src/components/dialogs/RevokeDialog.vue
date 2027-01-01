<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Ban, Info, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { certCanBeRevoked, formatDate, REVOCATION_REASONS } from '@/lib/pki'

const props = defineProps<{ certIds: string[] }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const certs = computed(() =>
  props.certIds
    .map((id) => pki.data.certificates.find((cert) => cert.id === id))
    .filter((cert): cert is NonNullable<typeof cert> => Boolean(cert)),
)
const revocable = computed(() => certs.value.filter(certCanBeRevoked))
const skippedCount = computed(() => certs.value.length - revocable.value.length)

const step = ref<1 | 2>(1)
const reasonCode = ref('')
const note = ref('')
const acknowledged = ref(false)
const busy = ref(false)
const error = ref('')

const selectedReason = computed(() => REVOCATION_REASONS.find((reason) => reason.code === reasonCode.value) ?? null)
const canContinue = computed(() => Boolean(selectedReason.value && revocable.value.length > 0))

watch(step, () => {
  error.value = ''
})

function goNext(): void {
  if (!canContinue.value) return
  step.value = 2
}

function back(): void {
  step.value = 1
  acknowledged.value = false
}

async function submit(): Promise<void> {
  if (busy.value || !acknowledged.value) return
  error.value = ''
  busy.value = true
  try {
    const reason = selectedReason.value
    if (!reason) throw new Error('请选择吊销原因。')
    if (backend.isRemote) {
      const result = await backend.revokeCertificates(
        revocable.value.map((cert) => cert.id),
        reason.code,
        reason.label,
      )
      if (result.revoked === 0) {
        throw new Error(
          result.failures[0]?.message ?? '没有证书被吊销。所选证书可能已被吊销，或在 UCM 中不允许吊销。',
        )
      }
      ui.closeDialog()
      ui.notify({
        tone: result.failures.length > 0 ? 'warning' : 'success',
        title: `UCM 已吊销 ${result.revoked} 张证书`,
        detail: `原因：${reason.label}。吊销已在 UCM 中生效；记录将出现在该 CA 的 CRL 与 OCSP 中，可在 CA 管理中生成新一版 CRL。${
          result.failures.length > 0
            ? ` ${result.failures.length} 张失败：${result.failures.map((item) => item.name).join('、')}。`
            : ''
        }`,
      })
      return
    }
    const result = pki.revokeCertificates({
      certIds: revocable.value.map((cert) => cert.id),
      reasonCode: reason.code,
      reasonLabel: reason.label,
      note: note.value,
    })
    if (result.revoked === 0) {
      throw new Error('没有证书被吊销。所选证书可能已被吊销，或为不可吊销的 CA 证书。')
    }
    ui.closeDialog()
    ui.notify({
      tone: 'success',
      title: `已吊销 ${result.revoked} 张证书`,
      detail: `原因：${reason.label}。状态已更新为“已吊销”，关联密钥已标记为退役，待发布到签发 CA 的下一版 CRL。${
        result.skipped > 0 ? ` ${result.skipped} 张证书被跳过。` : ''
      }`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '吊销失败，请重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="吊销证书"
    :subtitle="revocable.length > 0 ? `已选择 ${revocable.length} 张可吊销证书` : '没有可吊销的证书'"
    :icon="Ban"
    tone="danger"
    :width="600"
    :dismissable="!busy"
    @close="emit('close')"
  >
    <template v-if="revocable.length > 0">
      <div class="revoke-steps" aria-label="吊销步骤">
        <span class="revoke-step" :class="{ 'is-active': step === 1, 'is-done': step === 2 }">
          <span class="revoke-step-index">1</span>选择原因
        </span>
        <span class="revoke-step-line" />
        <span class="revoke-step" :class="{ 'is-active': step === 2 }">
          <span class="revoke-step-index">2</span>确认吊销
        </span>
      </div>

      <template v-if="step === 1">
        <div class="notice is-danger">
          <TriangleAlert :size="14" :stroke-width="1.8" />
          <div>
            <div class="notice-title">吊销会立即使证书失效</div>
            <p v-if="backend.isRemote">
              吊销会通过服务端网关立即在 UCM 中生效。UCM 将记录吊销时间与原因，并把该证书纳入签发 CA 的 CRL 与 OCSP
              状态。此操作不可撤销；如证书已无法继续使用，只能重新签发。
            </p>
            <p v-else>
              吊销后，证书在列表与验证结果中显示为“已吊销”，关联的模拟密钥会标记为退役。此操作在原型环境中不可撤销，
              并会在下一次生成 CRL 时发布到吊销列表。
            </p>
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">待吊销证书</div>
          <div class="revoke-cert-list">
            <div v-for="cert in revocable" :key="cert.id" class="revoke-cert-row">
              <CertGlyph class="cell-name-icon" :cert="cert" :size="14" />
              <div class="revoke-cert-main">
                <div class="revoke-cert-name">{{ cert.name }}</div>
                <div class="revoke-cert-meta">{{ cert.type }} · 到期 {{ formatDate(cert.notAfter) }}</div>
              </div>
              <span class="tag">{{ cert.keychain }}</span>
            </div>
          </div>
          <div v-if="skippedCount > 0" class="notice is-warning revoke-skipped">
            <Info :size="14" :stroke-width="1.8" />
            <p>{{ skippedCount }} 张所选证书不可吊销（CA 证书或已吊销证书），将被自动跳过。</p>
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">吊销原因</div>
          <div class="form-grid">
            <label class="field span-2">
              <span class="field-label">原因代码</span>
              <select v-model="reasonCode" class="select">
                <option value="" disabled>请选择吊销原因…</option>
                <option v-for="reason in REVOCATION_REASONS" :key="reason.code" :value="reason.code">
                  {{ reason.label }}（{{ reason.code }}）
                </option>
              </select>
              <span class="field-hint">{{ selectedReason ? selectedReason.hint : '选择最符合当前情况的 RFC 5280 原因代码。' }}</span>
            </label>
            <label v-if="!backend.isRemote" class="field span-2">
              <span class="field-label">备注<span class="field-optional">可选</span></span>
              <textarea
                v-model="note"
                class="textarea"
                rows="3"
                maxlength="240"
                placeholder="记录事件编号、处理人或后续操作，例如：INC-2026-014，等待密钥轮换完成后关闭。"
              />
            </label>
          </div>
        </div>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      </template>

      <template v-else>
        <div class="notice is-warning">
          <TriangleAlert :size="14" :stroke-width="1.8" />
          <div>
            <div class="notice-title">请再次确认</div>
            <p v-if="backend.isRemote">以下证书将立即在 UCM 中被吊销，并记录到审计与 CRL / OCSP 状态中。吊销后无法恢复，只能重新签发新证书。</p>
            <p v-else>以下证书将立即被标记为已吊销。吊销后无法在当前原型环境中恢复，只能重新签发新证书。</p>
          </div>
        </div>

        <dl class="confirm-details revoke-summary">
          <div class="confirm-detail-row">
            <dt>吊销数量</dt>
            <dd>{{ revocable.length }} 张证书{{ skippedCount > 0 ? `（跳过 ${skippedCount} 张）` : '' }}</dd>
          </div>
          <div class="confirm-detail-row">
            <dt>吊销原因</dt>
            <dd>{{ selectedReason?.label }} <span class="mono muted">（{{ selectedReason?.code }}）</span></dd>
          </div>
          <div v-if="!backend.isRemote && note.trim()" class="confirm-detail-row">
            <dt>备注</dt>
            <dd>{{ note.trim() }}</dd>
          </div>
          <div class="confirm-detail-row">
            <dt>立即影响</dt>
            <dd v-if="backend.isRemote">UCM 将证书标记为已吊销；CRL 与 OCSP 状态随之更新；该证书的链验证将失败。</dd>
            <dd v-else>证书状态变为“已吊销”；关联模拟密钥标记为退役；证书链验证将失败。</dd>
          </div>
          <div class="confirm-detail-row">
            <dt>CRL 发布</dt>
            <dd v-if="backend.isRemote">UCM 将吊销记录纳入对应 CA 的下一版 CRL；可在 CA 管理中执行“生成 CRL”立即发布新一版。</dd>
            <dd v-else>吊销记录进入待发布队列，需在对应 CA 中生成下一版 CRL 后标记为已发布。</dd>
          </div>
        </dl>

        <div class="form-section">
          <div class="form-section-title">将吊销的证书</div>
          <div class="revoke-cert-list is-compact">
            <div v-for="cert in revocable" :key="cert.id" class="revoke-cert-row">
              <CertGlyph class="cell-name-icon" :cert="cert" :size="14" />
              <div class="revoke-cert-main">
                <div class="revoke-cert-name">{{ cert.name }}</div>
                <div class="revoke-cert-meta">{{ cert.type }} · 序列号 {{ cert.serial.slice(0, 17) }}…</div>
              </div>
            </div>
          </div>
        </div>

        <label class="check-row revoke-ack">
          <input v-model="acknowledged" type="checkbox" />
          <span>我已确认吊销以上 {{ revocable.length }} 张证书，并了解该操作{{ backend.isRemote ? '会在 UCM 中立即生效且' : '在当前原型环境中' }}不可撤销。</span>
        </label>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      </template>
    </template>

    <template v-else>
      <div class="notice is-warning">
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <div>
          <div class="notice-title">没有可吊销的证书</div>
          <p>CA 证书需要在 CA 管理中使用“轮换 CA”，已吊销的证书不能重复吊销。请关闭对话框并选择终端实体证书。</p>
        </div>
      </div>
    </template>

    <template #footer>
      <template v-if="revocable.length === 0">
        <button type="button" class="btn" @click="emit('close')">关闭</button>
      </template>
      <template v-else-if="step === 1">
        <button type="button" class="btn" @click="emit('close')">取消</button>
        <button type="button" class="btn btn-primary" :disabled="!canContinue" @click="goNext">继续确认</button>
      </template>
      <template v-else>
        <button type="button" class="btn" :disabled="busy" @click="back">返回修改</button>
        <button type="button" class="btn btn-danger" :disabled="!acknowledged || busy" @click="submit">
          <Ban :size="13" :stroke-width="1.8" />{{ busy ? '正在吊销…' : `确认吊销 ${revocable.length} 张证书` }}
        </button>
      </template>
    </template>
  </Modal>
</template>
