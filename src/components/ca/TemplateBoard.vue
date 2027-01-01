<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Plus, Power, SquarePen } from 'lucide-vue-next'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import ContextMenu from '@/components/ui/ContextMenu.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import {
  EKU_OIDS,
  KEY_USAGE_OIDS,
  TEMPLATE_CATEGORY_LABELS,
  formatEkuList,
  formatKeyAlgorithm,
  formatKeyUsageList,
} from '@/lib/certFactory'
import { getTemplateUsage } from '@/lib/pki'
import type { MenuItem } from '@/lib/menu'
import type { CertTemplate } from '@/types'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const templates = computed(() => pki.data.templates)
const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

function allowedCANames(template: CertTemplate): string {
  const names = template.allowedCaIds
    .map((id) => pki.data.cas.find((ca) => ca.id === id)?.name ?? id)
    .filter(Boolean)
  return names.length > 0 ? names.join('、') : '未授权'
}

function usageCount(template: CertTemplate): number {
  return getTemplateUsage(template.id, pki.data.certificates)
}

function toggleTemplate(template: CertTemplate, enabled: boolean): void {
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: '模板由 UCM 管理',
      detail: '请在 UCM 控制台启停模板，然后在“后端连接”中同步数据。',
    })
    return
  }
  try {
    pki.setTemplateEnabled(template.id, enabled)
    ui.notify({
      tone: 'success',
      title: enabled ? '模板已启用' : '模板已停用',
      detail: enabled
        ? `「${template.name}」可用于新的签发与续期。`
        : `「${template.name}」不再用于新的签发，自动续期会跳过使用此模板的证书。`,
    })
  } catch (err) {
    ui.notify({
      tone: 'danger',
      title: '更新模板状态失败',
      detail: err instanceof Error ? err.message : '请稍后重试。',
    })
  }
}

function editTemplate(template: CertTemplate): void {
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: '模板由 UCM 管理',
      detail: '请在 UCM 控制台编辑模板，然后重新同步。本工作台不会写入模拟模板。',
    })
    return
  }
  ui.openDialog({ kind: 'template', templateId: template.id })
}

function copyName(template: CertTemplate): void {
  void copyText(template.name).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? '已复制模板名称' : '复制失败',
      detail: ok ? template.name : '浏览器未授予剪贴板权限。',
    })
  })
}

function onContext(template: CertTemplate, event: MouseEvent): void {
  menu.value = {
    x: event.clientX,
    y: event.clientY,
    items: [
      { section: template.name },
      {
        id: 'edit',
        label: '编辑模板…',
        icon: SquarePen,
        disabled: backend.isRemote,
        description: backend.isRemote ? '请在 UCM 控制台编辑模板' : undefined,
        onSelect: () => editTemplate(template),
      },
      {
        id: 'toggle',
        label: template.enabled ? '停用模板' : '启用模板',
        icon: Power,
        disabled: backend.isRemote,
        description: backend.isRemote ? '请在 UCM 控制台启停模板' : undefined,
        onSelect: () => toggleTemplate(template, !template.enabled),
      },
      { separator: true },
      { id: 'copy', label: '复制模板名称', icon: Copy, onSelect: () => copyName(template) },
    ],
  }
}
</script>

<template>
  <div class="board-panel">
    <div class="subpanel-head">
      <div>
        <h3 class="subpanel-title">签发模板</h3>
        <p class="subpanel-desc">
          <template v-if="backend.isRemote">
            模板由 UCM 管理，共 {{ templates.length }} 个；此页只读。请在 UCM 控制台创建、编辑或启停模板，然后同步数据。
          </template>
          <template v-else>
            定义证书的密钥用法、默认有效期与允许使用的中间 CA。共 {{ templates.length }} 个模板；右键模板可编辑或切换状态。
          </template>
        </p>
      </div>
      <button
        type="button"
        class="btn btn-sm btn-primary"
        :disabled="backend.isRemote"
        :title="backend.isRemote ? 'UCM 模式下请在 UCM 控制台创建模板' : undefined"
        @click="ui.openDialog({ kind: 'template' })"
      >
        <Plus :size="13" :stroke-width="1.9" />新建模板
      </button>
    </div>

    <div class="table-scroll-panel">
      <table class="data-table template-table">
        <colgroup>
          <col style="width: 236px" />
          <col style="width: 88px" />
          <col style="width: 82px" />
          <col style="width: 100px" />
          <col style="width: 160px" />
          <col style="width: 150px" />
          <col style="width: 196px" />
          <col style="width: 64px" />
          <col style="width: 56px" />
          <col style="width: 64px" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">模板名称</th>
            <th scope="col">用途</th>
            <th scope="col">默认有效期</th>
            <th scope="col">密钥算法</th>
            <th scope="col">密钥用法</th>
            <th scope="col">扩展密钥用法</th>
            <th scope="col">允许的 CA</th>
            <th scope="col">已签发</th>
            <th scope="col">状态</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="template in templates"
            :key="template.id"
            :class="{ 'is-disabled-row': !template.enabled }"
            @contextmenu.prevent="onContext(template, $event)"
          >
            <td>
              <div class="template-name">
                <span class="truncate">{{ template.name }}</span>
                <span v-if="template.builtin" class="tag">内置</span>
              </div>
              <div class="template-desc" :title="template.description">{{ template.description || '—' }}</div>
            </td>
            <td class="cell-muted">{{ TEMPLATE_CATEGORY_LABELS[template.category] }}</td>
            <td class="tabular">{{ template.defaultValidityDays }} 天</td>
            <td class="cell-muted">{{ formatKeyAlgorithm(template.keyAlgorithm, template.keySize) }}</td>
            <td class="wrap-cell">
              <span>{{ formatKeyUsageList(template.keyUsage) }}</span>
              <span class="template-oids">{{ template.keyUsage.map((item) => KEY_USAGE_OIDS[item]).filter(Boolean).join(' · ') }}</span>
            </td>
            <td class="wrap-cell">
              <span>{{ formatEkuList(template.eku) }}</span>
              <span v-if="template.eku.length > 0" class="template-oids">{{ template.eku.map((item) => EKU_OIDS[item]).filter(Boolean).join(' · ') }}</span>
            </td>
            <td class="wrap-cell">{{ allowedCANames(template) }}</td>
            <td class="tabular">{{ usageCount(template) }}</td>
            <td>
              <ToggleSwitch
                :model-value="template.enabled"
                :label="`${template.enabled ? '停用' : '启用'}模板 ${template.name}`"
                :disabled="backend.isRemote"
                @update:model-value="(value) => toggleTemplate(template, value)"
              />
            </td>
            <td>
              <button type="button" class="mini-btn" :disabled="backend.isRemote" :title="backend.isRemote ? 'UCM 模式下请在 UCM 控制台编辑模板' : undefined" @click="editTemplate(template)">编辑</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="board-footnote">
      <template v-if="backend.isRemote">
        当前模板与启用状态来自 UCM，在本工作台只读。修改模板或启停模板不会作用于 UCM；请前往 UCM 控制台操作后重新同步。
      </template>
      <template v-else>
        内置模板可以编辑与停用；停用不会改动已签发证书，但自动续期会跳过使用该模板的证书。修改模板只会影响之后的签发与续期。
      </template>
    </p>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
