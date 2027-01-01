<script setup lang="ts">
import { computed } from 'vue'
import { RefreshCw, ShieldCheck } from 'lucide-vue-next'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import {
  CA_STATUS_META,
  OCSP_STATUS_META,
  daysUntil,
  formatDate,
  getCAStatus,
  getPendingRevocations,
} from '@/lib/pki'
import type { CertificateAuthority } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const now = Date.now()

const cas = computed(() => pki.data.cas)
const revokedTotal = computed(() => pki.data.certificates.filter((cert) => cert.revoked).length)
const pendingTotal = computed(
  () => pki.data.certificates.filter((cert) => cert.revoked && !cert.revoked.published).length,
)
const responders = computed(() => pki.data.cas.filter((ca) => ca.managed && ca.ocsp.enabled).length)
const staleCrls = computed(
  () => pki.data.cas.filter((ca) => ca.managed && !ca.retired && daysUntil(ca.crl.nextUpdateAt, now) < 0).length,
)

function statusMeta(ca: CertificateAuthority) {
  return CA_STATUS_META[getCAStatus(ca, now)]
}

function ocspMeta(ca: CertificateAuthority) {
  return OCSP_STATUS_META[ca.ocsp.status]
}

function pendingFor(ca: CertificateAuthority): number {
  return getPendingRevocations(pki.data.certificates, ca.id).length
}

function crlNextLabel(ca: CertificateAuthority): string {
  const days = daysUntil(ca.crl.nextUpdateAt, now)
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `${days} 天后更新`
}

function openCA(ca: CertificateAuthority): void {
  ui.setSelectedCAId(ca.id)
  ui.setCaTab('authorities')
}

function openOcsp(ca: CertificateAuthority): void {
  ui.openDialog({ kind: 'ocsp', caId: ca.id })
}

function confirmGenerateCRL(ca: CertificateAuthority): void {
  const pending = pendingFor(ca)
  ui.requestConfirm({
    title: '生成 CRL',
    message: '将立即发布新一版证书吊销列表，待发布的吊销记录会标记为已发布。',
    details: [
      { label: 'CA', value: ca.name },
      { label: 'CRL 编号', value: `#${ca.crl.number} → #${ca.crl.number + 1}` },
      { label: '待发布吊销', value: `${pending} 条` },
      { label: '下次更新', value: '生成后 7 天' },
    ],
    tone: 'warning',
    confirmLabel: '生成 CRL',
    onConfirm: () => {
      const result = pki.generateCRL(ca.id)
      ui.notify({
        tone: 'success',
        title: `已生成 CRL #${result.number}`,
        detail: `${result.caName} · 新发布 ${result.entries} 条吊销记录；下次更新 ${formatDate(result.nextUpdateAt, true)}。`,
      })
    },
  })
}
</script>

<template>
  <div class="board-panel">
    <div class="board-summary-strip">
      <div class="board-summary-cell"><span>已吊销证书</span><strong>{{ revokedTotal }}</strong></div>
      <div class="board-summary-cell"><span>待发布吊销记录</span><strong :class="{ 'text-warning': pendingTotal > 0 }">{{ pendingTotal }}</strong></div>
      <div class="board-summary-cell"><span>OCSP 响应器启用</span><strong>{{ responders }} <small>/ {{ cas.filter((ca) => ca.managed).length }} 受管 CA</small></strong></div>
      <div class="board-summary-cell"><span>CRL 已超过更新时间</span><strong :class="{ 'text-danger': staleCrls > 0 }">{{ staleCrls }}</strong></div>
    </div>

    <div class="subpanel-head">
      <div>
        <h3 class="subpanel-title">CRL 与 OCSP 总览</h3>
        <p class="subpanel-desc">集中查看各 CA 的吊销列表发布时间、待发布记录与 OCSP 响应器状态。生成 CRL 与测试 OCSP 均为本地模拟。</p>
      </div>
    </div>

    <div class="table-scroll-panel">
      <table class="data-table crl-table">
        <colgroup>
          <col style="width: 240px" />
          <col style="width: 86px" />
          <col style="width: 112px" />
          <col style="width: 190px" />
          <col style="width: 82px" />
          <col style="width: 214px" />
          <col style="width: 166px" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">CA</th>
            <th scope="col">类型</th>
            <th scope="col">CRL 编号</th>
            <th scope="col">最近生成 / 下次更新</th>
            <th scope="col">待发布</th>
            <th scope="col">OCSP</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ca in cas" :key="ca.id">
            <td>
              <button type="button" class="crl-ca-link link-button" @click="openCA(ca)">{{ ca.name }}</button>
              <div class="crl-ca-meta">
                <span class="status-pill" :class="`tone-${statusMeta(ca).tone}`"><span class="status-dot" />{{ statusMeta(ca).label }}</span>
                <span>{{ ca.managed ? '受管 CA' : '外部信任锚 · 只读' }}</span>
              </div>
            </td>
            <td class="cell-muted">{{ ca.kind === 'root' ? '根 CA' : '中间 CA' }}</td>
            <td class="tabular">#{{ ca.crl.number }}</td>
            <td>
              <div class="crl-date-main">{{ formatDate(ca.crl.lastGeneratedAt, true) }}</div>
              <div class="crl-date-sub" :class="daysUntil(ca.crl.nextUpdateAt, now) < 0 ? 'text-danger' : ''">{{ crlNextLabel(ca) }} · {{ formatDate(ca.crl.nextUpdateAt) }}</div>
            </td>
            <td class="tabular">
              <span v-if="ca.managed" :class="{ 'text-warning': pendingFor(ca) > 0 }">{{ pendingFor(ca) }} 条</span>
              <span v-else class="muted">外部维护</span>
            </td>
            <td>
              <span class="status-pill" :class="`tone-${ocspMeta(ca).tone}`"><span class="status-dot" />{{ ocspMeta(ca).label }}</span>
              <div class="crl-ocsp-url mono" :title="ca.ocsp.url">{{ ca.ocsp.url }}</div>
            </td>
            <td>
              <div class="row-action-group">
                <button
                  type="button"
                  class="mini-btn"
                  :disabled="!ca.managed || ca.retired"
                  :title="ca.managed ? (ca.retired ? '已退役 CA 不能生成 CRL' : '发布新一版 CRL') : '外部 CA 的 CRL 由签发者维护'"
                  @click="confirmGenerateCRL(ca)"
                >
                  <RefreshCw :size="11" :stroke-width="1.8" />生成 CRL
                </button>
                <button
                  type="button"
                  class="mini-btn"
                  :disabled="!ca.managed"
                  :title="ca.managed ? '测试本地 OCSP 响应' : '外部 CA 不支持本地 OCSP 测试'"
                  @click="openOcsp(ca)"
                >
                  <ShieldCheck :size="11" :stroke-width="1.8" />测试 OCSP
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="board-footnote">
      “待发布”表示吊销已生效但尚未包含在已生成的 CRL 中；生成 CRL 会将这些记录标记为已发布，并把下次更新时间设为 7 天后。OCSP 响应由本地模拟生成。
    </p>
  </div>
</template>
