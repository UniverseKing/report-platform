import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 加载环境变量
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] })
    ],
    server: {
      host: true,
      port: 5173,
      strictPort: true,
      cors: true,
      headers: {
        "Access-Control-Allow-Origin": "*",
      },
      // 🚀 配置代理：将插件 SDK 请求转发到 Docker 容器
      proxy: {
        '/onlyoffice-proxy': {
          target: env.VITE_ONLYOFFICE_API_URL,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/onlyoffice-proxy/, '')
        }
      }
    }
  }
})
