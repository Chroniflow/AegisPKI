<script setup lang="ts">
import { Keyboard } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'

const emit = defineEmits<{ close: [] }>()

const groups = [
  {
    title: '全局',
    items: [
      { keys: ['⌘ / Ctrl', 'F'], desc: '聚焦搜索；在其他视图会先返回证书库' },
      { keys: ['⌘ / Ctrl', 'I'], desc: '显示或隐藏证书信息预览面板' },
      { keys: ['⌘ / Ctrl', 'N'], desc: '新建：证书 / 密钥 / 策略随当前视图切换' },
      { keys: ['/'], desc: '聚焦搜索（未在输入框中时）' },
      { keys: ['?'], desc: '打开本快捷键帮助' },
      { keys: ['Esc'], desc: '关闭弹层或对话框；在详情页返回列表' },
    ],
  },
  {
    title: '证书列表',
    items: [
      { keys: ['↑', '↓'], desc: '在可见证书之间移动选择' },
      { keys: ['Shift', '↑ / ↓'], desc: '从当前锚点扩展连续选择' },
      { keys: ['Home', 'End'], desc: '跳到列表首项 / 末项' },
      { keys: ['PageUp', 'PageDown'], desc: '每次移动约 10 项' },
      { keys: ['⌘ / Ctrl', 'A'], desc: '全选当前列表中的证书' },
      { keys: ['⌘ / Ctrl', '单击'], desc: '添加或移除单个证书的多选状态' },
      { keys: ['Shift', '单击'], desc: '连续选择两个证书之间的范围' },
      { keys: ['Enter'], desc: '打开当前锚点证书的完整详情' },
      { keys: ['双击'], desc: '打开证书完整详情' },
      { keys: ['右键'], desc: '打开与证书类型、选中状态相关的上下文菜单' },
    ],
  },
  {
    title: '详情与对话框',
    items: [
      { keys: ['Tab', 'Shift + Tab'], desc: '在对话框与表单控件之间移动焦点' },
      { keys: ['Enter', 'Space'], desc: '激活当前聚焦的按钮、开关或页签' },
      { keys: ['Esc'], desc: '关闭最上层对话框，不会关闭其下的窗口' },
      { keys: ['Tab', 'Enter'], desc: '在详情页切换页签并打开证书控制操作' },
    ],
  },
]
</script>

<template>
  <Modal
    title="键盘快捷键"
    subtitle="Aegis PKI 的桌面式操作以鼠标、键盘与右键菜单共同完成。"
    :icon="Keyboard"
    :width="620"
    @close="emit('close')"
  >
    <div class="shortcut-group" v-for="group in groups" :key="group.title">
      <div class="form-section-title">{{ group.title }}</div>
      <div class="shortcut-table">
        <div class="shortcut-row" v-for="item in group.items" :key="item.desc">
          <span class="shortcut-desc">{{ item.desc }}</span>
          <span class="shortcut-keys">
            <template v-for="(key, index) in item.keys" :key="key">
              <span v-if="index > 0" class="shortcut-plus">+</span>
              <span class="kbd">{{ key }}</span>
            </template>
          </span>
        </div>
      </div>
    </div>

    <p class="field-hint shortcut-hint">
      快捷键在文本输入框中不会触发（⌘/Ctrl+F 与 Esc 除外）。在 macOS 上使用 ⌘，在 Windows / Linux 上使用 Ctrl。
    </p>

    <template #footer>
      <button type="button" class="btn" data-autofocus @click="emit('close')">关闭</button>
    </template>
  </Modal>
</template>
