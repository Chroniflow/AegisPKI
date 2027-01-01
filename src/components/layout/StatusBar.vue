<script setup lang="ts">
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<template>
  <footer class="status-bar">
    <div class="status-left">
      <span class="status-bar-env"><span class="status-dot-static" />本地模拟环境</span>
      <span class="status-sep" />
      <span class="status-message">所有操作仅影响本浏览器，不连接真实 CA、HSM 或目录服务</span>
    </div>
    <div class="status-right">
      <span class="status-message">⌘F 搜索 · ⌘I 信息面板</span>
      <button type="button" class="status-link" @click="ui.openDialog({ kind: 'shortcuts' })">
        快捷键
        <span class="kbd">?</span>
      </button>
    </div>
  </footer>
</template>
