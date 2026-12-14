# draftpins-mcp

让 AI 助手对照 [DraftPins](https://github.com/Weapon97/draftpins) 的实时截图和页面结构审阅原型，在控件、原文或框选区域旁提问。你可以在浏览器里接着回复，双方的消息保留版本和时间。

## 连接客户端

在同一台电脑上安装 [Node.js](https://nodejs.org/) 22 或更新版本和 [DraftPins 浏览器扩展](https://github.com/Weapon97/draftpins#安装) 0.6.0 或更新版本。客户端会通过 `npx` 自动启动 MCP 服务，不用手动运行命令或关联项目文件夹。

1. 在已启用批注的原型页，点 **DraftPins → Agent 协作**，选择要授权的页面。新授权默认勾选查看页面、写批注和回复、读取位置截图及消息图片。只查批注和版本时，取消这四项。备忘录权限单独选择。
2. 点「开启本机协作」，展开「连接 AI 客户端」。已有授权可直接复制配置，或点「调整权限」。
3. 使用 [Magpie](#magpie) 管理 MCP 时，只需复制一次启动命令。也可以分别配置客户端：[Codex](#codex) · [Cursor](#cursor) · [Claude Code](#claude-code) · [VS Code](#vs-code)。保存后[检查连接](#检查连接)。

**请仅在可信的电脑上开启。** DraftPins 只监听 `127.0.0.1`，不再使用密钥。能连接本机端口的程序都可以使用你授予的权限。下方示例中，`~` 表示你的用户主目录。

使用 JSON 的客户端，选好名称后按文件内容操作：

- **新文件**：点「复制新配置」，整段粘贴并保存。
- **已有配置**：复制原文件全文，在插件里展开「已有配置？合并后复制」，粘贴到输入框。看到「已合并并复制」后，将剪贴板里的完整配置粘贴回原文件并保存。插件只在本机处理标准 JSON，更新 `mcpServers.draftpins`，保留其他设置。

### Magpie

在插件中选「Magpie → 复制命令」。打开 Magpie 的「资源库 → MCP 服务器」，编辑或添加 `draftpins`，使用 stdio 启动：

```sh
npx -y --prefer-online draftpins-mcp@latest
```

如果原来用的是 `npx` 的绝对路径，保留该路径。保存后在 Magpie 窗口里只关闭再开启 `draftpins`，让运行中的网关采用新命令。仅写 `-y draftpins-mcp@latest` 时，[Magpie 可能复用旧安装](https://github.com/yetone/magpie/blob/main/docs/subsystems/library.md#L202-L203)。保留包名前的 `--prefer-online`，让 `npx` 在启动时检查更新。

### Codex

选「Codex」，点「复制配置」，粘贴到 [Codex 用户配置](https://developers.openai.com/codex/mcp/) `~/.codex/config.toml` 末尾。如果已经配过 DraftPins，替换原配置，不要重复添加。

```toml
[mcp_servers.draftpins]
command = "npx"
args = ["-y", "--prefer-online", "draftpins-mcp@latest"]
```

### Cursor

选「Cursor」，打开或新建 [Cursor 全局配置](https://cursor.com/docs/context/mcp) `~/.cursor/mcp.json`。保存后在 Cursor 的 MCP 设置里确认 `draftpins` 已启用。

```json
{
  "mcpServers": {
    "draftpins": {
      "command": "npx",
      "args": ["-y", "--prefer-online", "draftpins-mcp@latest"]
    }
  }
}
```

### Claude Code

选「Claude Code」。格式与 [Cursor 示例](#cursor)相同，文件位置不同：

1. 退出 Claude Code，打开[用户配置](https://code.claude.com/docs/en/mcp) `~/.claude.json`，不是 `~/.claude/settings.json`。
2. 文件有内容时，用「已有配置？合并后复制」，再把合并结果粘贴回去。不要用「复制新配置」覆盖已有设置。
3. 重新启动 Claude Code，输入 `/mcp`，查看 `draftpins` 的连接状态。这份配置对当前用户的所有项目生效。

### VS Code

选「VS Code · Copilot」，插件会自动填好 `type` 和 `tools`。保存到 [Copilot 全局配置](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) `~/.copilot/mcp-config.json`。如果设置过 `COPILOT_HOME`，改用该目录下的 `mcp-config.json`。

```json
{
  "mcpServers": {
    "draftpins": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--prefer-online", "draftpins-mcp@latest"],
      "tools": ["*"]
    }
  }
}
```

保存后打开命令面板，运行 `MCP: List Servers`，找到并启动 `draftpins`。

## 检查连接

保持浏览器打开，重启所选客户端，发一句：

> 用 DraftPins 列出你能访问的页面和版本号，先不要写批注。

插件显示「已连接」且返回了你授权的页面，就可以开始了。如果一直显示「待连接」，确认客户端已启动 `draftpins`，再点插件里的「重新连接」。

**从旧版本升级**：扩展和 MCP 都需更新到 0.6.0 或更高版本。按上面的示例更新启动参数，移除 `draftpins` 中的 `DRAFTPINS_KEY` 环境变量，重启该 MCP。重新加载扩展、刷新原型页后，请核对原有权限并点「开启本机协作」。旧授权不会自动生效。

**运行仓库中的版本**：在仓库根目录执行 `npm ci --prefix mcp`，将客户端配置中的 `command` 改为 `node`，`args` 改为只包含 `mcp/index.js` 绝对路径的数组，然后重启该 MCP。

### 同时连接多个客户端

每个客户端或网关会话都可以通过 stdio 启动自己的 DraftPins 进程。分别调用 `list_pages`，确认每个客户端都能看到授权页面。

- **共享授权**：客户端共用一份浏览器授权和 Agent 身份。允许写入时，各客户端可以互相编辑本次授权下创建且未经你改写的首条批注。调整权限或撤销授权会同时影响所有客户端。
- **自动接管**：第一个实例负责连接扩展，其他实例通过本机连接转发请求。负责连接的实例退出时，剩余实例自动接管；最后一个退出时释放端口。断线时未收到结果的写入不会自动重发，重试前先查保存结果。
- **端口冲突**：若 `127.0.0.1:39127` 已被不支持共享的旧实例或其他程序占用，新版 MCP 和扩展会使用 `127.0.0.1:39128`。这两个端口用于本机 WebSocket 通信，不是 MCP 客户端要填写的 HTTP 地址。两个端口都被不兼容的程序占用时，请先确认占用进程。

## 让 Agent 审阅原型

把原型切到浏览器当前标签页，打开要讨论的弹窗，再告诉 Agent：「检查这个页面，看看哪些操作缺少规则说明。把疑问标在对应的按钮、原文或区域上。」

1. 用 `list_pages` 找到 `current: true` 的页面。调用 `inspect_page` 获取当前视口的文字、控件状态、坐标和截图，传 `includeScreenshot: false` 可只读结构。如果浏览器没有授予临时截图权限，点击一次工具栏中的 DraftPins 再试。
2. 使用返回的 `pageId`（来自页面列表）和 `version` 写入。控件用 `create_comment` 和 `targetId`；原文用 `create_text_comment`、`viewId`、`textId` 和片段内唯一的 `exact`；框选用 `create_area_comment`、`viewId` 和 `x,y,width,height`。
3. 框选坐标以视口左上角为原点，单位为 CSS 像素，须在 `bounds` 内。如果截图缩放过，按 `viewport` 与 `imageSize` 的宽高比换算。切换页面、滚动、打开弹窗或重新查询后，请使用最新视图。

## 管理备忘录

在 **DraftPins → Agent 协作 → 备忘录权限** 选择只读、读写或含删除的读写权限。默认关闭，独立于批注写入权限。读写权限可编辑用户和 Agent 写的备忘录；草稿仅在浏览器里可见。

例如告诉助手：「把第 6 条批注的结论整理成本页备忘录，列出待确认的文案。」先用 `list_projects` 查看 `memos` 权限，再从 `list_pages` 取得 `pageId` 和 `memoScopes`。以下操作均传 `pageId`，`scope` 默认为 `page`。只有授权分组覆盖整个原型及其全部页面，才能传 `prototype`，从其中任意一页访问同一批备忘录。

```js
await client.callTool({
  name: 'create_memo',
  arguments: {
    pageId, title: '提交前检查', body: '- [ ] 校对按钮文案', commentNumbers: [6], pinned: true
  }
});
```

- `list_memos`：可传 `query` 搜索标题和正文，按置顶和更新时间排序，传 `offset` 续查。用 `get_memo` 和 `memoId` 读取全文、关联编号、`imageCount` 和 `revision`。关联批注的 `get_comment` 也会返回可见的备忘录。
- `create_memo`：标题（最多 120 字）、正文（最多 10000 字）和图片至少提供一项。无需打开原型页或传页面版本。
- `update_memo`：传 `memoId` 和最新的 `revision`，只修改指定字段。`commentNumbers` 替换关联编号，传 `[]` 解除全部关联。`images` 按下方格式追加图片，`keepImageIndexes` 指定要保留的原图序号（从 1 开始），省略则保留全部原图。编辑保留修改记录。
- `get_memo_image`：另需允许读取消息图片。传 `memoId`、`revision` 和从 1 开始的 `index`，读取当前修订的一张 WebP。
- `delete_memo`：仅在用户明确要求且允许删除时，传 `memoId` 和最新的 `revision`，永久删除该备忘录、历史和图片。关联批注保留。遇到修订冲突，先重读最新内容再决定是否继续。

## 给批注加图

- **写入**：三种新建批注工具、`reply_comment` 和 `update_comment` 都接受 `images` 数组。每项为 `data:image/png;base64,…` 形式的完整数据 URL，也支持 `image/jpeg` 和 `image/webp`，不读取文件路径或外部链接。单张原图最多 5 MB，每条消息合计最多 9 张。新建和回复可不传 `body`，只发图片。
- **编辑时追加**：先用 `get_comment` 读取最新对话。对自己有权修改的首条消息，传原始时间 `at` 和最新 `revision`。下例只追加图片，保留原文和原图；同时传 `body` 可改写正文。版本冲突时请重读对话。

```js
const first = thread.messages[0];
await client.callTool({
  name: 'update_comment',
  arguments: {
    pageId: thread.pageId, number: thread.number, version: thread.version,
    at: first.at, revision: first.revision, images: [dataUrl]
  }
});
```

- **读取**：`get_comment` 的每条消息都有 `imageCount`。在「Agent 协作」单独勾选「允许读取消息图片」后，调用 `get_comment_image`，传 `pageId`、`number`、该消息的 `at`、`revision` 和从 1 开始的 `index`，逐张读取当前版本的 WebP。关联页共享消息图片。`get_screenshot` 仍只返回当前页的位置截图。

## 读写边界

- 同一原型内批注编号唯一。可用 `search_comments` 搜索 `#12`，再用返回的 `pageId` 和 `number` 读取批注。跨页关联的对话只返回一次，`locations` 只列授权范围内的位置。对话和解决状态共享；读取位置截图、核对版本和复查记录时，请指定对应的页面。

- Agent 可以用回复提出建议，只有用户能采纳、撤销方案、标记全部已解决或重新打开。`list_comments` 返回方案摘要和 `status`（`open` 未解决、`partial` 部分解决、`resolved` 已解决）。只有全部解决时，`resolved` 才为 `true`。
- 用 `get_comment` 的 `solutions` 读取当前所有方案及各自的版本、时间和原回复引用（如有）。重新打开不会清空方案。`search_comments` 也会匹配历史文字，整理需求时请区分当前方案和 `resolutionHistory` 中的撤销、重新打开记录。
- 查看当前页面、写入批注和读取已有附图分别授权。实时截图不写入批注或备份；客户端可能按其设置将读取的内容发送给模型，请先收起敏感内容。
- 只能查看授权范围内的当前标签页，弹窗打开时只审阅弹窗。回复已有批注无需打开原型页，也不需要允许查看当前页面。
- Agent 只能编辑本次授权下自己创建且未经你改写的首条批注，不能删除消息。点「撤销授权」会断开所有本机客户端。
