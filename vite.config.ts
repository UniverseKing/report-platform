import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  server: {
    host: true,    // 必须！让 Vite 监听 192.166.0.84
    port: 5173,
    strictPort: true,
    cors: true,    // 开启跨域
    headers: {
      "Access-Control-Allow-Origin": "*", // 显式注入头
    }
  }
})
