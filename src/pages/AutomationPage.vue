<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleCheck, Info, Play, Plus, RefreshCw, SquarePen, TriangleAlert, X } from 'lucide-vue-next'
import EmptyState from '@/components/ui/EmptyState.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  daysUntil,
  formatDate,
  formatDateTime,
  getIssuingCA,
  getPolicyCerts,
  getPolicyScopeLabel,
  getUpcomingCerts,
} from '@/lib/pki'
import type { Certificate, PolicyRunResult, RenewalPolicy } from '@/types'

type ResultItem = PolicyRunResult & { key: string }

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const results = ref<ResultItem[]>([])
let resultSeq = 0

const policies = computed(() => pki.data.policies)
const activePolicies = computed(() => policies.value.filter((policy) => policy.enabled))
const upcoming = computed(() => getUpcomingCerts(pki.data.certificates, now))

const scopedCerts = computed(() => {
  const map = new Map<string, Certificate>()
  for (const policy of activePolicies.value) {
    for (const cert of getPolicyCerts(policy, pki.data.certificates)) map.set(cert.id, cert)
  }
  return Array.from(map.values())
})

const dueCerts = computed(() => {
  const map = new Map<string, Certificate>()
  for (const policy of activePolicies.value) {
    for (const cert of getPolicyCerts(policy, pki.data.certificates)) {
      if (cert.revoked) continue
      if (daysUntil(cert.notAfter, now) <= policy.renewBeforeDays) map.set(cert.id, cert)
    }
  }
  return Array.from(map.values())
})

const lastRunLabel = computed(() => {
  const times = policies.value
    .map((policy) => policy.lastRunAt)
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())
  return times[0] ? formatDateTime(times[0]) : '尚未运行'
})

function scopeLabel(policy: RenewalPolicy): string {
  return getPolicyScopeLabel(policy, pki.data.templates, pki.data.cas)
}

function matchedCount(policy: RenewalPolicy): number {
  return getPolicyCerts(policy, pki.data.certificates).length
}

function pendingCount(policy: RenewalPolicy): number {
  return getPolicyCerts(policy, pki.data.certificates).filter((cert) => {
    if (cert.revoked) return false
    return daysUntil(cert.notAfter, now) <= policy.renewBeforeDays
  }).length
}

function pushResults(items: PolicyRunResult[]): void {
  const wrapped = items.map((item) => ({ ...item, key: `result-${(resultSeq += 1)}` }))
  results.value = [...wrapped, ...results.value].slice(0, 3)
}

function resultTone(result: PolicyRunResult): 'success' | 'warning' | 'muted' {
  if (result.skipped.length > 0) return 'warning'
  if (result.renewed.length > 0) return 'success'
  return 'muted'
}

function resultIcon(result: PolicyRunResult) {
  const tone = resultTone(result)
  if (tone === 'success') return CircleCheck
  if (tone === 'warning') return TriangleAlert
  return Info
}

function dismissResult(key: string): void {
  results.value = results.value.filter((item) => item.key !== key)
}

function runPolicy(policy: RenewalPolicy): void {
  try {
    const result = pki.runPolicy(policy.id)
    pushResults([result])
    ui.notify({
      tone: resultTone(result) === 'warning' ? 'warning' : result.renewed.length > 0 ? 'success' : 'info',
      title: '策略运行完成',
      detail: `${policy.name}：续期 ${result.renewed.length} 张，跳过 ${result.skipped.length} 张。`,
    })
  } catch (err) {
    ui.notify({
      tone: 'danger',
      title: '策略运行失败',
      detail: err instanceof Error ? err.message : '请检查策略配置后重试。',
    })
  }
}

function runAll(): void {
  if (activePolicies.value.length === 0) {
    ui.notify({ tone: 'info', title: '没有已启用的策略', detail: '请先启用至少一个续期策略，再运行全部已启用策略。' })
    return
  }
  try {
    const collected: PolicyRunResult[] = []
    for (const policy of activePolicies.value) collected.push(pki.runPolicy(policy.id))
    pushResults(collected)
    const renewed = collected.reduce((sum, item) => sum + item.renewed.length, 0)
    const skipped = collected.reduce((sum, item) => sum + item.skipped.length, 0)
    ui.notify({
      tone: skipped > 0 ? 'warning' : 'success',
      title: '已运行全部启用策略',
      detail: `${collected.length} 个策略：续期 ${renewed} 张，跳过 ${skipped} 张。`,
    })
  } catch (err) {
    ui.notify({
      tone: 'danger',
      title: '运行策略失败',
      detail: err instanceof Error ? err.message : '请检查策略配置后重试。',
    })
  }
}

function togglePolicy(policy: RenewalPolicy): void {
  try {
    const enabled = pki.togglePolicy(policy.id)
    ui.notify({
      tone: 'success',
      title: enabled ? '续期策略已启用' : '续期策略已暂停',
      detail: enabled
        ? `「${policy.name}」将在下一次调度时处理续期窗口内的证书。`
        : `「${policy.name}」不再参与“运行全部已启用”，仍可手动立即运行。`,
    })
  } catch (err) {
    ui.notify({
      tone: 'danger',
      title: '更新策略状态失败',
      detail: err instanceof Error ? err.message : '请稍后重试。',
    })
  }
}

function editPolicy(policy: RenewalPolicy): void {
  ui.openDialog({ kind: 'policy', policyId: policy.id })
}

function upcomingDayLabel(cert: Certificate): string {
  const days = daysUntil(cert.notAfter, now)
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `剩余 ${days} 天`
}

function upcomingDayClass(cert: Certificate): string {
  const days = daysUntil(cert.notAfter, now)
  return days < 0 ? 'is-danger' : days <= 30 ? 'is-warning' : ''
}

function upcomingMeta(cert: Certificate): string {
  const issuer = getIssuingCA(cert, pki.data.cas)
  return `${cert.type} · ${issuer?.name ?? '未知签发者'}`
}
</script>

<template>
  <div class="page automation-page">
    <header class="toolbar page-toolbar">
      <div class="toolbar-heading">
        <h1 class="toolbar-title">自动续期</h1>
        <span class="toolbar-sub">在到期前自动续期符合条件的证书，并把每次执行写入审计日志</span>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="btn btn-sm" @click="ui.openDialog({ kind: 'policy' })">
          <Plus :size="13" :stroke-width="1.9" />新建策略
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          :disabled="activePolicies.length === 0"
          :title="activePolicies.length === 0 ? '没有已启用的续期策略' : '依次运行全部已启用的策略'"
          @click="runAll"
        >
          <Play :size="13" :stroke-width="1.9" />运行全部已启用
        </button>
      </div>
    </header>

    <template v-if="!backend.isRemote">
    <div class="ops-security-strip">
      <RefreshCw :size="14" :stroke-width="1.8" />
      <span><strong>自动续期为本地模拟。</strong>不会发送 ACME / SCEP 请求，也不会连接真实 CA；续期只更新本浏览器中的模拟证书、密钥元数据与审计记录。</span>
    </div>

    <div class="ops-stat-strip">
      <div class="ops-stat-cell"><span>已启用策略</span><strong>{{ activePolicies.length }} <small>/ {{ policies.length }} 个</small></strong><small>暂停的策略不参与“运行全部”</small></div>
      <div class="ops-stat-cell"><span>适用证书</span><strong>{{ scopedCerts.length }}</strong><small>已启用策略匹配的终端证书（去重）</small></div>
      <div class="ops-stat-cell"><span>续期窗口内待处理</span><strong :class="{ 'text-warning': dueCerts.length > 0 }">{{ dueCerts.length }}</strong><small>即将到期或已过期，且未吊销</small></div>
      <div class="ops-stat-cell"><span>上次运行</span><strong class="is-text">{{ lastRunLabel }}</strong><small>包含手动立即运行</small></div>
    </div>

    <div class="automation-layout">
      <div class="policy-column">
        <div
          v-for="result in results"
          :key="result.key"
          class="policy-result"
          :class="`tone-${resultTone(result)}`"
        >
          <div class="policy-result-head">
            <component :is="resultIcon(result)" :size="15" :stroke-width="1.8" />
            <strong>策略「{{ result.policyName }}」运行完成</strong>
            <span class="policy-result-time">{{ formatDateTime(result.ranAt) }}</span>
            <button type="button" class="icon-btn policy-result-close" title="关闭运行结果" aria-label="关闭运行结果" @click="dismissResult(result.key)">
              <X :size="13" :stroke-width="1.8" />
            </button>
          </div>
          <div class="policy-result-body">
            <p v-if="result.renewed.length === 0 && result.skipped.length === 0" class="policy-result-empty">
              没有证书进入当前续期窗口，本次运行未做任何变更。
            </p>
            <div v-if="result.renewed.length > 0" class="result-line">
              <span class="result-label">已续期</span>
              <div class="result-values">
                <div v-for="item in result.renewed" :key="item.certId">
                  {{ item.name }} <span class="muted">→ 新到期日 {{ formatDate(item.notAfter) }}</span>
                </div>
              </div>
            </div>
            <div v-if="result.skipped.length > 0" class="result-line">
              <span class="result-label">已跳过</span>
              <div class="result-values">
                <div v-for="item in result.skipped" :key="item.certId">
                  {{ item.name }} <span class="muted">— {{ item.reason }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <template v-if="policies.length > 0">
          <article
            v-for="policy in policies"
            :key="policy.id"
            class="policy-card"
            :class="{ 'is-paused': !policy.enabled }"
          >
            <div class="policy-card-head">
              <div class="policy-title-group">
                <h3 class="policy-name">{{ policy.name }}</h3>
                <span class="status-pill" :class="policy.enabled ? 'tone-success' : 'tone-muted'">
                  <span class="status-dot" />{{ policy.enabled ? '已启用' : '已暂停' }}
                </span>
              </div>
              <ToggleSwitch
                :model-value="policy.enabled"
                :label="`${policy.enabled ? '暂停' : '启用'}策略 ${policy.name}`"
                @update:model-value="togglePolicy(policy)"
              />
            </div>

            <p class="policy-desc">{{ policy.description || '未填写策略描述。' }}</p>

            <div class="policy-meta-grid">
              <div class="is-span-2"><span class="preview-label">适用范围</span><span>{{ scopeLabel(policy) }}</span></div>
              <div><span class="preview-label">提前续期</span><span>到期前 {{ policy.renewBeforeDays }} 天</span></div>
              <div><span class="preview-label">到期动作</span><span>{{ policy.autoReissue ? '生成新密钥并重新签发' : '沿用现有密钥续期' }}</span></div>
              <div><span class="preview-label">最近运行</span><span>{{ policy.lastRunAt ? formatDateTime(policy.lastRunAt) : '尚未运行' }}</span></div>
              <div><span class="preview-label">下次运行</span><span>{{ formatDateTime(policy.nextRunAt) }}</span></div>
            </div>

            <div class="policy-card-foot">
              <div class="policy-counts">
                <span>匹配 <strong>{{ matchedCount(policy) }}</strong> 张</span>
                <span :class="{ 'text-warning': pendingCount(policy) > 0 }">到期窗口 <strong>{{ pendingCount(policy) }}</strong> 张</span>
              </div>
              <div class="policy-actions">
                <button type="button" class="btn btn-sm btn-ghost" @click="editPolicy(policy)">
                  <SquarePen :size="13" :stroke-width="1.8" />编辑
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  title="手动运行不受暂停状态影响"
                  @click="runPolicy(policy)"
                >
                  <Play :size="12" :stroke-width="1.9" />立即运行
                </button>
              </div>
            </div>
          </article>
        </template>
        <EmptyState
          v-else
          :icon="RefreshCw"
          title="尚未创建续期策略"
          description="创建策略后，可定义匹配范围、提前续期窗口以及到期时是否生成新密钥。"
        >
          <button type="button" class="btn btn-sm btn-primary" @click="ui.openDialog({ kind: 'policy' })">
            <Plus :size="13" :stroke-width="1.9" />新建策略
          </button>
        </EmptyState>
      </div>

      <aside class="upcoming-panel" aria-label="续期窗口内证书">
        <div class="upcoming-head">
          <div>
            <h3>续期窗口内证书</h3>
            <p>即将到期或已过期的终端证书，已吊销证书除外。</p>
          </div>
          <span class="tag">{{ upcoming.length }} 张</span>
        </div>

        <div v-if="upcoming.length > 0" class="upcoming-list">
          <button
            v-for="cert in upcoming"
            :key="cert.id"
            type="button"
            class="upcoming-item"
            :title="`打开 ${cert.name} 的详情`"
            @click="ui.openCertDetail(cert.id)"
          >
            <div class="upcoming-item-top">
              <span class="upcoming-name truncate">{{ cert.name }}</span>
              <span class="upcoming-days" :class="upcomingDayClass(cert)">{{ upcomingDayLabel(cert) }}</span>
            </div>
            <div class="upcoming-meta">{{ upcomingMeta(cert) }}</div>
            <div v-if="cert.privateKey === 'missing'" class="upcoming-tags">
              <span class="tag is-warning">缺少私钥</span>
            </div>
          </button>
        </div>
        <EmptyState
          v-else
          compact
          :icon="CircleCheck"
          title="当前没有待处理证书"
          description="没有即将到期或已过期的终端证书。"
        />

        <div class="upcoming-foot">
          到期前 30 天进入“即将到期”。“立即运行”会按策略的匹配范围、提前天数与密钥处理方式执行，并跳过已吊销或签发 CA 不可用的证书。
        </div>
      </aside>
    </div>
    </template>

    <div v-else class="page-body">
      <div class="page-content-pad automation-remote-panel">
        <div class="notice is-warning">
          <TriangleAlert :size="14" :stroke-width="1.8" />
          <div>
            <div class="notice-title">UCM 模式下自动续期由 UCM 管理</div>
            <p>
              本页的本地续期策略与“立即运行”在 UCM 模式下不可用，以免对真实证书执行未经 UCM 记录的续期。请在 UCM 控制台的
              Auto-Renewal 设置中启用并配置服务端自动续期；续期结果会出现在 UCM 的证书、CRL 与审计日志中。
            </p>
          </div>
        </div>

        <div class="notice is-info">
          <Info :size="14" :stroke-width="1.8" />
          <div>
            <div class="notice-title">同步数据中的到期提醒</div>
            <p>
              当前从 UCM 同步的证书中，有 <strong>{{ upcoming.length }}</strong> 张将在 30 天内到期或已过期。
              你可以打开这些证书查看详情，或在 UCM 中手动续期。
            </p>
          </div>
        </div>

        <div class="inline-actions">
          <button type="button" class="btn btn-sm" @click="ui.navigate('backend')">
            <RefreshCw :size="13" :stroke-width="1.8" />打开后端连接
          </button>
          <a v-if="backend.baseUrl" class="btn btn-sm" :href="backend.baseUrl" target="_blank" rel="noopener noreferrer">
            打开 UCM 控制台
          </a>
        </div>

        <div v-if="upcoming.length > 0" class="automation-remote-upcoming">
          <div v-for="cert in upcoming" :key="cert.id" class="automation-remote-cert">
            <button type="button" class="link-button" @click="ui.openCertDetail(cert.id)">{{ cert.name }}</button>
            <span class="muted">{{ cert.type }} · {{ upcomingDayLabel(cert) }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
