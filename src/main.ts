import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/shell.css'
import './styles/workspace.css'
import './styles/dialogs.css'
import './styles/detail.css'
import './styles/ca.css'
import './styles/ops.css'
import './styles/backend.css'

const app = createApp(App)

app.use(createPinia())
app.mount('#app')
