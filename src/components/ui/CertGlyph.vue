<script setup lang="ts">
import { computed, type Component } from 'vue'
import { FileSignature, FileText, GitBranch, Laptop, Mail, Server, ShieldCheck } from 'lucide-vue-next'
import type { Certificate } from '@/types'

const props = defineProps<{ cert: Certificate; size?: number }>()

const icon = computed<Component>(() => {
  if (props.cert.certKind === 'root') return ShieldCheck
  if (props.cert.certKind === 'intermediate') return GitBranch
  if (props.cert.type === 'TLS 服务器') return Server
  if (props.cert.type === 'TLS 客户端') return Laptop
  if (props.cert.type === 'S/MIME') return Mail
  if (props.cert.type === '代码签名') return FileSignature
  return FileText
})
</script>

<template>
  <component :is="icon" :size="size ?? 16" :stroke-width="1.7" aria-hidden="true" />
</template>
