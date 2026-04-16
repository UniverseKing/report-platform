# Repository Guidelines

## 项目结构与模块组织
本仓库是基于 Vite、React、TypeScript 的前端项目。业务代码位于 `src/`：组件在 `src/components`，通用 Hook 在 `src/hooks`，类型声明在 `src/types`，工具函数在 `src/utils`。打包参与的静态资源放在 `src/assets`，直接对外提供的资源放在 `public/`。OnlyOffice 插件相关文件位于 `public/plugins/data-agent/`。方案文档与阶段计划在 `docs/` 和 `src/docs/`。构建产物输出到 `dist/`，不要手动修改。

## 构建、测试与开发命令
使用 `pnpm install` 安装依赖。使用 `pnpm dev` 启动本地开发服务器并开启 HMR。使用 `pnpm build` 先执行 TypeScript 构建检查，再生成生产包到 `dist/`。使用 `pnpm preview` 本地预览生产构建结果。提交前运行 `pnpm lint`，确保 ESLint 检查通过。

## 代码风格与命名约定
优先使用 TypeScript/TSX 编写 React 代码。遵循现有代码风格：使用分号、单引号，以及 4 空格缩进。组件和页面文件使用 `PascalCase`，例如 `Editor.tsx`；Hook 使用 `use` 前缀，例如 `useConnector`；工具模块优先使用语义明确的 `camelCase` 文件名。与插件通信相关的配置、消息名和协议字段应保持显式，尽量靠近对应功能维护。

## 测试要求
当前仓库尚未配置独立的自动化测试框架，因此 `pnpm lint` 和 `pnpm build` 是每次改动的基础校验。若修改插件交互、编辑器行为或标签同步流程，请在 PR 中补充手动验证步骤，例如：启动页面、连接 OnlyOffice 插件、插入标签、修改参数并确认同步成功。

## 提交与 Pull Request 规范
现有提交记录采用简短前缀风格，如 `feat:`、`refactor:`、`init`；后续提交请延续这一模式，并确保主题描述具体。PR 应包含变更摘要、用户可见影响、手动验证步骤；涉及界面或插件行为变更时，附上截图或录屏。若变更对应 `docs/` 中的某个阶段方案，请一并关联相关文档。
