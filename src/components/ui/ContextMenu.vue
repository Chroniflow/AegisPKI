<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { MenuItem } from '@/lib/menu'
import MenuList from './MenuList.vue'

const props = defineProps<{ x: number; y: number; items: MenuItem[] }>()
const emit = defineEmits<{ close: [] }>()
const root = ref<HTMLElement | null>(null)
const position = reactive({ left: props.x, top: props.y })

function close(): void {
  emit('close')
}

function onPointerDown(event: PointerEvent): void {
  const element = root.value
  if (element && !element.contains(event.target as Node)) close()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    return
  }
  if (!root.value) return
  const items = Array.from(root.value.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'))
  if (items.length === 0) return
  const current = items.indexOf(document.activeElement as HTMLElement)
  let next = -1
  if (event.key === 'ArrowDown') next = (current + 1 + items.length) % items.length
  else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = items.length - 1
  else if (event.key === 'Tab') {
    close()
    return
  }
  if (next >= 0) {
    event.preventDefault()
    items[next]?.focus()
  }
}

function onViewportChange(): void {
  close()
}

onMounted(() => {
  void nextTick(() => {
    const element = root.value
    if (element) {
      const rect = element.getBoundingClientRect()
      position.left = Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8))
      position.top = Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8))
      ;(element.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])') ?? element).focus()
    }
  })
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('blur', onViewportChange)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('blur', onViewportChange)
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="context-menu"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
      role="menu"
      tabindex="-1"
      @contextmenu.prevent
    >
      <MenuList :items="items" @select="close" />
    </div>
  </Teleport>
</template>
