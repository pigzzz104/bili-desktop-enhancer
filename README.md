# Bili Desktop Enhancer

哔哩哔哩 Electron 客户端远程调试增强插件。零第三方依赖，不修改原版客户端，支持 macOS 与 Windows。

## 快速开始

### 方式一：直接下载安装包（推荐，无需 Node 环境）

前往 [Releases](https://github.com/pigzzz104/bili-desktop-enhancer/releases) 下载：

- **macOS（Apple Silicon & Intel 通用）**：`Bili-Enhancer-macos-universal.dmg`（打开后将 `哔哩哔哩 (增强).app` 拖入 `Applications`，直接双击启动）
- **Windows (x64)**：`Bili-Enhancer-windows-amd64.exe`（静默无黑框，双击即用）

> macOS 首次打开若提示「无法验证开发者」或「已损坏」，在终端执行一次：
> ```bash
> xattr -cr "/Applications/哔哩哔哩 (增强).app"
> ```
>
> Windows 未购置商业代码签名证书，首次运行若出现 SmartScreen「Windows 已保护你的电脑」提示，点击 **更多信息 -> 仍要运行** 即可（也可按 `SHA256SUMS.txt` 校验或直接运行源码版）。

### 方式二：Node.js 源码运行（需 Node >= 22）

```bash
git clone https://github.com/pigzzz104/bili-desktop-enhancer.git
cd bili-desktop-enhancer
node launcher.mjs --restart
```

- 如需日常从桌面或聚焦搜索直接启动：在插件 **「设置 -> 独立启动器」** 中一键创建外挂启动器（macOS 为 `~/Applications/哔哩哔哩 (增强).app`，Windows 为桌面快捷方式），原版客户端零改动。

### 打开插件面板

- 主窗口：客户端 **「设置」页右上角** 入口图标
- 播放器：右上角顶栏入口图标
- 全局快捷键：`Cmd + Shift + B`（macOS）/ `Ctrl + Shift + B`（Windows）

## 核心功能

### 1. 倍速增强
- **无极调节**：支持 `1.0x – 16.0x` 连续调节，突破客户端原生 `4x` 限制，同步嵌入原生倍速菜单。
- **双键独立高倍速**：键盘 `→` 与 `Space` 可分别设定长按倍速与触发延迟；短按保持快进 5 秒 / 暂停播放，松开自动恢复。
- **主页预览倍速**：主页悬停预览默认保持 `1.0x`，与播放器倍速互不干扰，可在倍速页单独设定。
- **步进快捷键**：`[` 减速、`]` 加速、`\` 恢复 `1.0x`。

### 2. 主页过滤与去广告
- 网络层与页面层双拦截，默认开启 **屏蔽后自动填充空位**，避免主页网格留白。
- 支持过滤广告、直播、游戏、番剧、横幅、竖屏、充电专属，以及时长/播放量阈值、标题关键词/正则（如 `/推广\d+/i`）、UP 主名称或 UID。

### 3. 客户端自动更新控制
在 **「设置 -> 客户端更新」** 中选择更新策略（无需修改原版应用，实时生效）：
- `不检查更新`（默认）
- `检查但不下载`
- `自动下载更新不安装`
- `保持默认行为`

### 4. 自定义增减页面元素

进入面板 **「页面元素」** 分页，包含 3 个子视图与可视化拾取器：

#### 隐藏元素（减法）
1. **隐藏预设**：直接开关客户端主窗口（侧栏入口、桌宠、客服、广告卡）及播放器（弹幕发送栏、播完推荐、工具栏、大会员角标、评论区、相关推荐）常用项。
2. **点选隐藏**：点击右上角 **「点选隐藏」**，鼠标悬停在目标区域高亮后左键点击即自动生成选择器并隐藏；按 `ESC` 或右键取消。
3. **手动规则与自定义 CSS**：在 **「自定义规则」** 中输入任意 CSS 选择器并指定作用范围（全部页面 / 主窗口 / 播放器），或在折叠栏 **「自定义 CSS」** 写入样式覆盖。

#### 新增元素（加法）
1. **内置组件**：在 **「新增元素」** 中一键开关播放器顶栏倍速胶囊（滚轮调速）、顶栏复制链接按钮、左侧栏刷新按钮。
2. **新建自定义元素**：展开 **「新建自定义元素」** 填写以下字段：
   - **名称**：规则标识
   - **目标选择器**：插入挂载点（见下表）
   - **作用范围与位置**：`容器内最前` / `容器内末尾` / `目标之前` / `目标之后`
   - **HTML 代码**：要注入的节点 HTML
   - **点击执行脚本（可选）**：点击该元素时执行的 JS，内置变量 `BDE`、`document`、`window`、`event`

**示例：在播放器顶栏添加一键 3 倍速按钮**
- 目标选择器：`.app_player--header-right`
- 作用范围：`播放器` ｜ 位置：`容器内最前`
- HTML：
  ```html
  <button style="height:24px;padding:0 8px;border-radius:6px;border:1px solid rgba(251,114,153,.4);background:transparent;color:#fb7299;font-size:12px;cursor:pointer;-webkit-app-region:no-drag">3x</button>
  ```
- 点击脚本：
  ```js
  BDE.modules.speed.setRate(3, { persist: true, showTip: true });
  ```

**常用挂载容器速查**

| 位置 | CSS 选择器 | 适用窗口 |
| :--- | :--- | :--- |
| 左侧栏底部图标区 | `.app_sidebar--settings` | 主窗口 |
| 左侧栏主导航区 | `.app_sidebar--pages-wrap` | 主窗口 |
| 播放器右上角顶栏 | `.app_player--header-right` | 播放器 |
| 播放器三连工具栏 | `.app_toolbar` | 播放器 |
| 全局页面根节点 | `body` | 全部页面 |

## 常用命令

```bash
# 重启客户端并注入（默认 CDP 9222 / Inspect 9229）
node launcher.mjs --restart

# 仅附加到已开启调试端口的客户端
node launcher.mjs --attach-only --port 9222

# 创建 / 移除独立外挂启动器
node launcher.mjs --create-launcher "哔哩哔哩 (增强)"
node launcher.mjs --remove-launcher

# 运行自动化测试
npm test
```

## 配置文件

用户配置自动保存在 `~/.bili-desktop-enhancer/config.json`，主窗口与播放器窗口实时同步，亦可在 **「设置 -> 配置备份与重置」** 中导入/导出 JSON。
