# 工作区置顶 · DSH 插件

[English](README.md) | 简体中文

提供手动置顶功能，可以把常用的项目固定在 DSH 侧边栏最前面。
置顶状态存在 **Host 侧 profile**，不是某一个
浏览器的本地数据；置顶的工作区就摆在**原来的工作区列表里**，不额外复制一份列表。

![MIT](https://img.shields.io/badge/license-MIT-2f6fed.svg)
![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-1f6feb.svg)
![tests](https://img.shields.io/badge/tests-13%20passing-2ea44f.svg)

![DSH 工作区列表顶部的置顶分区](docs/preview.svg)

## 功能

- **配置由 Host 持久化**：`pinnedWorkspaceIds`、`groupExpanded` 与
  `unpinnedSort` 是 `workspace-pin` 这个 profile 条目的 `.volatile()` 配置项，走
  DSH 的 Settings / ConfigEditor 管道落盘。重启 DSH、换端口、换浏览器，置顶集合、
  展开态与排序方式都一致。
- **未置顶工作区按最近使用排序**：默认开启 `recent` 模式，未置顶工作区自动按最新
  有效会话活动时间降序排列，置顶工作区则严格保持顶部与手动顺序不变。顶栏支持一键
  切换「最近 / 手动」；在「最近」模式下手动拖拽未置顶项目会自动切为手动排序并弹出
  可撤销提示。
- **运行中 / 等待确认视觉提示**：工作区下有会话或子代理正在运行时，标题右侧显示
  12px 主题蓝细线旋转微环（多会话同时运行会附带计数）；若有会话等待审批、计划审阅
  或提问，则优先显示橙黄色呼吸脉冲点。置顶栏折叠或工作区树父节点折叠时也会自动向上
  透出运行状态。
- **就地形成的置顶分区**：置顶工作区上方是一条可折叠的「置顶工作区」标题栏
  （带数量），最后一个置顶工作区（含其展开的会话）下方有一条分隔线，每条置顶行
  右侧有一个淡色图钉标记。
- **点哪行就在哪行展开**：点击置顶工作区，就像点普通工作区一样就地展开/折叠它的
  会话；在「按工作区树」分组下，嵌套项目会先展开被折叠的祖先工作区。
- **悬停出快捷操作**：鼠标悬停或键盘聚焦置顶行时，宿主原生的 `...`、`+` 按钮旁会
  出现 **取消置顶** 按钮，取消后提示条可撤销。
- **顺序持久化**：置顶会调用 `workspaces.insertBefore` 写入 Host 工作区注册表。
  插件只约束「置顶的在上、未置顶的在下」，置顶区内部仍可随意拖动排序。
- **代理工具**：`workspace_pin`（`list` / `pin` / `unpin` / `set_sort`）与界面
  共用同一套持久化与排序逻辑，自动化操作与手动操作不会打架。
- **降级也有兜底**：环境里没有 `configForms` 时退回浏览器 `localStorage` 并跨标签页
  同步；`0.1.x` 时期存在浏览器里的置顶会在首次加载就绪时自动迁移到 Host 配置。

## 环境要求

- DeepSeek Harness **0.2.2-rc.5**（桌面版，或由同一批包组成的 Web / CLI profile）。
  Host 侧需要 `settings` 与 `configEditor` 才能持久化；客户端需要 `contextMenus`、
  `workspaces`、`slots`、`locale`。
- Node.js **22.15+**（自带测试使用 `module.registerHooks`）。

## 安装

### 桌面版（插件管理器）

1. 打开 **设置 → 插件 → 添加插件**。
2. 填仓库标识 `github:Snoooopy-git/dsh-workspace-pin`，或者直接选择本地这份目录。
3. 启用 `workspace-pin` 这一行，然后**重启一次 DSH**：Host 侧新增了插件 `Config`，
   它在条目启动时读取。

### CLI profile

```sh
dsh plugin --profile <name> add github:Snoooopy-git/dsh-workspace-pin
```

再确认该 profile 里的 `workspace-pin` bundle 已启用（`dsh --profile <name>
--dump-config` 可以看合并后的条目树）。

> `desktop` profile 由 Electron 应用独占管理，请用插件管理器，不要用 CLI。

## 怎么用

1. 在工作区标题行上右键（或点该行的 `...` 菜单），选 **置顶**。该行会移到顶部的
   置顶分区，提示条带 **撤销**。
2. 点「置顶工作区」标题栏可以整段折叠/展开；这个选择存在 Host 侧，换浏览器也跟着走。
3. 点任意置顶工作区，就地展开它的会话。
4. 悬停置顶行，点行尾的 **取消置顶**（或用右键菜单）即可取消；剩下的置顶工作区
   仍在未置顶区之上，提示条同样带 **撤销**。

## 实现方式

| 层次 | 机制 |
|---|---|
| 置顶集合 | `workspace-pin` 条目的 `.volatile()` `Config`，通过 `settings` / `configEditor` 写入 |
| 持久顺序 | 客户端工作区控制器的 `workspaces.insertBefore(workspaceId, anchorId)` |
| 降级持久化 | 没有 `configForms` 时用 `localStorage` + `storage` 事件，并一次性迁移进 Host 配置 |
| 侧边栏分区 | 原生列表上的标记：`[data-sidebar-list-area]`、`[data-row-key="workspace:<id>"]`、`--dsh-workspace-indent` |
| 视觉装饰 | 一份注入的样式表；不搬动、不替换 React 管理的节点 |
| 代理工具 | 在 Host `tools` 服务上注册 `workspace_pin` |

视觉部分全部由 CSS 完成：分区标记、图钉标记（用主题 caption 色做 mask）、分隔线、
悬停显示的取消按钮。插件不重建工作区行，所以原生展开/折叠、拖拽排序、悬停卡片、
右键菜单都照常工作。

## 配置项

```yaml
- id: workspace-pin
  name: dsh-workspace-pin
  config:
    pinnedWorkspaceIds: []   # 置顶的工作区 id，最近置顶的在前
    groupExpanded: true      # 置顶分区是否展开
    unpinnedSort: recent     # 未置顶排序方式：recent | manual
```

| 字段 | 类型 | 默认值 | 含义 |
|---|---|---|---|
| `pinnedWorkspaceIds` | `string[]` | `[]` | 置顶区里的工作区 id（有序） |
| `groupExpanded` | `boolean` | `true` | 置顶分区是否默认展开 |
| `unpinnedSort` | `'recent' \| 'manual'` | `'recent'` | 未置顶工作区排序方式（最近使用 / 手动） |

这两个字段刻意不进 Settings 自动表单（一串 UUID 当表单没意义），由插件页面和
侧边栏直接维护。

## 代理工具

`workspace_pin` 需要 `action`（`list` / `pin` / `unpin` / `set_sort`），置顶/取消置顶
用 `workspaceId` 或 `path` 指定目标，切换排序传 `unpinnedSort`（`recent` / `manual`）：

```json
{
  "tool": "workspace_pin",
  "args": { "action": "pin", "path": "D:/Projects/my-app" }
}
```

返回里包含是否发生变化以及当前置顶集合。路径匹配在 Windows 上忽略大小写，
POSIX 上精确匹配。

## 兼容性与限制

- **针对 DeepSeek Harness 0.2.2-rc.5 验证。** 侧边栏分区依赖宿主公开的集成标记
  （`data-sidebar-list-area`、`data-row-key`、`--dsh-workspace-indent`）。如果以后
  版本改了这些标记，分区装饰会静默消失，置顶、排序和右键菜单不受影响。
- **「按工作区树」分组**下，嵌套工作区仍跟随父工作区的位置，但图钉标记和悬停取消
  按钮照常显示。
- **权限**：没有 `workspace/insertBefore` 权限的连接看不到菜单项；Host 的授权判断
  始终优先。
- **置顶区内部顺序**不做锁定，在置顶块内拖动排序会保留。

## 开发

```sh
node --test "tests/*.test.mjs"
```

测试覆盖 Host 配置校验、排序与回滚、并发写入、撤销、迁移、就地分区 DOM、
视图模式守卫（Rail / 搜索 / 单列表）、悬停操作与语言切换。找不到 DSH 安装时，
Host 相关用例会自动跳过。

目录结构：

| 路径 | 作用 |
|---|---|
| `index.js` | Host 半：`Config`、持久化写入、`workspace_pin` 工具 |
| `client.js` | 客户端半：右键菜单、排序、就地分区 |
| `cordis.patch.yml` | bundle patch（条目 id 为 `workspace-pin`） |
| `locale/` | 插件管理器元数据（中/英） |
| `docs/` | 插件详情图（`DETAIL.md`、`DETAIL.zh.md`） |
| `tests/` | Node 测试 |

## 许可证

[MIT](LICENSE) © 2026 Snoooopy-git

---

### DSH 插件系列

- **dsh-workspace-pin**（本仓库）— 侧边栏工作区置顶
