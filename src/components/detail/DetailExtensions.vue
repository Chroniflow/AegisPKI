<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Info } from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import type { Certificate } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const ui = useUiStore()
const backend = useBackendStore()

type RawView = 'extensions' | 'asn1' | 'pem'
const view = ref<RawView>('extensions')

const rawText = computed(() => (view.value === 'asn1' ? props.cert.asn1 : props.cert.pem))
const rawLabel = computed(() => (view.value === 'asn1' ? 'ASN.1' : 'PEM'))

function copyRaw(): void {
  void copyText(rawText.value).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? `已复制 ${rawLabel.value}` : '复制失败',
      detail: ok
        ? backend.isRemote
          ? `${rawLabel.value} 文本已复制到剪贴板。`
          : `${rawLabel.value} 模拟文本已复制到剪贴板。`
        : '浏览器未授予剪贴板权限，请手动选择文本复制。',
    })
  })
}
</script>

<template>
  <div class="detail-tab">
    <div class="detail-toolbar">
      <div class="segmented" role="tablist" aria-label="扩展信息视图">
        <button type="button" role="tab" :aria-selected="view === 'extensions'" :class="{ 'is-active': view === 'extensions' }" @click="view = 'extensions'">
          X.509 v3 扩展 <span class="seg-count">{{ cert.extensions.length }}</span>
        </button>
        <button type="button" role="tab" :aria-selected="view === 'asn1'" :class="{ 'is-active': view === 'asn1' }" @click="view = 'asn1'">ASN.1</button>
        <button type="button" role="tab" :aria-selected="view === 'pem'" :class="{ 'is-active': view === 'pem' }" @click="view = 'pem'">PEM</button>
      </div>
      <button v-if="view !== 'extensions'" type="button" class="btn btn-sm" @click="copyRaw">
        <Copy :size="13" :stroke-width="1.8" />复制 {{ rawLabel }}
      </button>
    </div>

    <template v-if="view === 'extensions'">
      <div class="ext-table-wrap">
        <table class="data-table ext-table">
          <colgroup>
            <col style="width: 208px" />
            <col style="width: 156px" />
            <col style="width: 84px" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">扩展</th>
              <th scope="col">OID</th>
              <th scope="col">关键性</th>
              <th scope="col">值</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ext in cert.extensions" :key="`${ext.oid}-${ext.name}`">
              <td class="ext-name">{{ ext.name }}</td>
              <td class="cell-mono">{{ ext.oid }}</td>
              <td>
                <span class="status-pill" :class="ext.critical ? 'tone-warning' : 'tone-muted'">
                  <span class="status-dot" />{{ ext.critical ? '关键' : '非关键' }}
                </span>
              </td>
              <td class="ext-value">{{ ext.value }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="notice is-info detail-notice">
        <Info :size="14" :stroke-width="1.8" />
        <p v-if="backend.isRemote">
          扩展列表来自 UCM 返回的真实 X.509 v3 证书并由服务端解析；OID、关键性与值均取自证书编码。
        </p>
        <p v-else>扩展列表由模拟证书生成器根据 Basic Constraints、Key Usage、EKU、SAN 等字段生成；OID 与结构遵循常见 X.509 v3 约定，但证书本身并非真实编码。</p>
      </div>
    </template>

    <template v-else>
      <div class="raw-head">
        <div class="raw-head-title">
          <span>{{ backend.isRemote ? (rawLabel === 'ASN.1' ? 'ASN.1 解析文本' : 'PEM 编码') : rawLabel === 'ASN.1' ? 'ASN.1 结构示意' : 'PEM 编码（模拟）' }}</span>
          <span class="tag" :class="backend.isRemote ? '' : 'is-warning'">{{ backend.isRemote ? '真实证书' : '模拟数据' }}</span>
        </div>
        <span class="raw-head-hint">{{
          backend.isRemote
            ? rawLabel === 'ASN.1'
              ? '由服务端 OpenSSL 解析 X.509 证书得到'
              : 'UCM 返回的真实 PEM 编码'
            : rawLabel === 'ASN.1'
              ? '人类可读的 ASN.1 结构示意'
              : '包含说明横幅与占位 Base64 内容'
        }}</span>
      </div>
      <pre class="code-block raw-code">{{ rawText || (backend.isRemote && view === 'asn1' ? '服务端未提供 ASN.1 文本（可能缺少 OpenSSL）。' : '') }}</pre>
      <div class="notice is-info detail-notice">
        <Info :size="14" :stroke-width="1.8" />
        <p v-if="backend.isRemote">
          {{ rawLabel === 'ASN.1' ? '以上 ASN.1 文本由服务端 OpenSSL 解析真实证书得到；' : '以上 PEM 是 UCM 返回的真实 X.509 证书；' }}<strong>其中不包含任何私钥材料。</strong>
          PEM 可直接用于支持 X.509 的工具，但本工作台不提供真实私钥。
        </p>
        <p v-else>
          {{ rawLabel === 'ASN.1' ? '以上 ASN.1 为模拟结构文本，' : '以上 PEM 由模拟数据生成，' }}不是真实 X.509 编码，不能用于生产环境或导入真实系统。<strong>其中不包含任何私钥材料。</strong>
        </p>
      </div>
    </template>
  </div>
</template>
