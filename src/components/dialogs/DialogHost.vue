<script setup lang="ts">
import { computed } from 'vue'
import { useUiStore } from '@/stores/ui'
import ImportDialog from './ImportDialog.vue'
import ExportDialog from './ExportDialog.vue'
import RenewDialog from './RenewDialog.vue'
import RevokeDialog from './RevokeDialog.vue'
import VerifyDialog from './VerifyDialog.vue'
import OcspDialog from './OcspDialog.vue'
import IssueDialog from './IssueDialog.vue'
import NewCADialog from './NewCADialog.vue'
import TemplateDialog from './TemplateDialog.vue'
import RotateCADialog from './RotateCADialog.vue'
import NewKeyDialog from './NewKeyDialog.vue'
import PolicyDialog from './PolicyDialog.vue'
import PreferencesDialog from './PreferencesDialog.vue'
import ShortcutsDialog from './ShortcutsDialog.vue'

const ui = useUiStore()
const dialog = computed(() => ui.dialog)
</script>

<template>
  <template v-if="dialog">
    <ImportDialog v-if="dialog.kind === 'import'" @close="ui.closeDialog()" />
    <ExportDialog v-else-if="dialog.kind === 'export'" :cert-ids="dialog.certIds" @close="ui.closeDialog()" />
    <RenewDialog v-else-if="dialog.kind === 'renew'" :cert-ids="dialog.certIds" @close="ui.closeDialog()" />
    <RevokeDialog v-else-if="dialog.kind === 'revoke'" :cert-ids="dialog.certIds" @close="ui.closeDialog()" />
    <VerifyDialog v-else-if="dialog.kind === 'verify'" :cert-id="dialog.certId" @close="ui.closeDialog()" />
    <OcspDialog v-else-if="dialog.kind === 'ocsp'" :cert-id="dialog.certId" :ca-id="dialog.caId" @close="ui.closeDialog()" />
    <IssueDialog v-else-if="dialog.kind === 'issue'" :ca-id="dialog.caId" :template-id="dialog.templateId" @close="ui.closeDialog()" />
    <NewCADialog v-else-if="dialog.kind === 'new-ca'" :ca-kind="dialog.caKind" :parent-id="dialog.parentId" @close="ui.closeDialog()" />
    <TemplateDialog v-else-if="dialog.kind === 'template'" :template-id="dialog.templateId" @close="ui.closeDialog()" />
    <RotateCADialog v-else-if="dialog.kind === 'rotate-ca'" :ca-id="dialog.caId" @close="ui.closeDialog()" />
    <NewKeyDialog v-else-if="dialog.kind === 'new-key'" @close="ui.closeDialog()" />
    <PolicyDialog v-else-if="dialog.kind === 'policy'" :policy-id="dialog.policyId" @close="ui.closeDialog()" />
    <PreferencesDialog v-else-if="dialog.kind === 'preferences'" @close="ui.closeDialog()" />
    <ShortcutsDialog v-else-if="dialog.kind === 'shortcuts'" @close="ui.closeDialog()" />
  </template>
</template>
