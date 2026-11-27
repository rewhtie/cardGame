# CardFire

Vue 3 + TypeScript + Tauri 2 + UnoCSS 的杀戮尖塔类卡牌游戏（最简 demo）。

## 开发

```bash
pnpm install                      # 首次：装依赖
pnpm tauri icon <1024x1024.png>   # 首次：生成 src-tauri/icons
pnpm dev                          # 浏览器运行，打开 http://localhost:1420
pnpm dev:app                      # 桌面窗口运行（Tauri）
```

## 常用脚本

| 命令              | 说明                                 |
| ----------------- | ------------------------------------ |
| `pnpm dev`        | 浏览器开发（HMR，端口 1420）         |
| `pnpm dev:app`    | 桌面开发窗口（Tauri dev）            |
| `pnpm start`      | 同上，`dev:app` 的别名               |
| `pnpm build`      | Web 打包到 `dist/`（含类型检查）     |
| `pnpm build:app`  | 桌面安装包（MSI/NSIS 等）            |
| `pnpm preview`    | 预览 `dist/` 打包结果                |
| `pnpm check`      | 一次跑类型检查 + lint + 测试         |
| `pnpm test`       | Vitest 引擎单元测试                  |
| `pnpm lint`       | ESLint（`pnpm lint:fix` 自动修复）   |
| `pnpm typecheck`  | vue-tsc 类型检查                     |
| `pnpm format`     | Prettier 格式化                      |
| `pnpm tauri ...`  | 直通 Tauri CLI（如 `tauri icon`）    |

## 结构

- `src/engine`：纯 TS 引擎，禁止依赖 Vue / Tauri（ESLint 强制）
  - `battle.ts`：战斗，`dispatch(state, action) -> { state, events }`
  - `map.ts`：按种子生成地图（15 层 + Boss，2–4 条路径）
  - `run.ts`：一局流程（选节点、战斗、休息、结算），`dispatchRun`
  - `seed.ts`：种子工具，`deriveSeed(seed, label)` 派生互不干扰的随机流
- `src/data`：卡牌与敌人数据
- `src/ui`、`src/composables`：Vue 界面与桥接层
- `src-tauri`：Tauri 壳

## 数值规则

- 所有数值增伤（百分比修正）的结果，没有特定说明时一律**四舍五入**。需要向下取整的，必须在状态或卡牌文案里写明。
- 实现上：新增的百分比类状态要在 `Mod` 里带 `round: true`（见 `src/engine/statuses.ts`）。
- 已有状态（易伤、虚弱、脆弱）沿用向下取整，这条规则从新增内容开始生效。

## 种子

开始游戏时可输入种子，留空则随机生成。同一个种子得到相同的地图与战斗；游戏内左上角可复制种子分享。

目前可玩：战斗、精英、Boss、休息。商店、事件、宝箱为占位房间。

设计文档见 `docs/superpowers/specs/`。
