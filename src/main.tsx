import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'antd'
import './index.css'
import App from './App'
import { runDiagnostics } from './utils/diagnostics'

// 启动 TDD 模式下的自检程序
runDiagnostics();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider wave={{ disabled: true }}>
      <App />
    </ConfigProvider>
  </StrictMode>,
)
