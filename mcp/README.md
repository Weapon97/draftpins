# draftpins-mcp

让 AI 助手对照 [DraftPins](https://github.com/Weapon97/draftpins) 的实时截图和页面结构审阅原型，在控件、原文或框选区域旁提问。你可以在浏览器里接着回复，双方的消息保留版本和时间。

## 连接客户端

在同一台电脑上安装 [Node.js](https://nodejs.org/) 22 或更新版本和 [DraftPins 浏览器扩展](https://github.com/Weapon97/draftpins#安装)。自动连接需要扩展和 MCP 均为 0.8.1 或更新版本。使用全文批注、按章阅读、标签页诊断和 Markdown 批注时，请将两者更新到 0.8.8 或更高版本。更新扩展后刷新目标页，重启客户端的 MCP 进程。

打开 **DraftPins → Agent 协作**，选择客户端并复制配置。使用 [Magpie](#magpie) 时只需复制一次启动命令。也可以分别配置客户端：[Codex](#codex) · [Cursor](#cursor) · [Claude Code](#claude-code) · [VS Code](#vs-code)。客户端通过 stdio 启动 MCP，无需密钥。保存后[检查连接](#检查连接)。下方示例中，`~` 表示你的用户主目录。

**请只在可信的电脑上使用。** 连接后可以读写所有分组中已加入 DraftPins 的页面，也可以通过分组管理工具保存指定网址。普通浏览记录和未加入的页面不会出现在列表中。扩展只连接本机回环地址；多客户端通过本机进程间通信共享连接，不再对 TCP 开放工具转发。本机连接无法区分同一系统用户运行的不同程序。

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

插件显示「已连接」就可以开始了。「等待客户端连接」表示当前没有连接，不影响手动批注。浏览器和客户端可以按任意顺序启动。首次调用或断线后调用时，MCP 最多等待 8 秒。若提示暂时不可用，打开安装了 DraftPins 的浏览器，确认扩展和 MCP 已启动即可。

**从旧版升级**：重新加载扩展，刷新原型页，重启各客户端的 MCP。已经使用上方的 `@latest` 启动命令的客户端无需重新配置。旧版的单页、分组和读写限制不再生效，保留原 Agent 身份。若仍配置了 `DRAFTPINS_KEY`，可移除。

**运行仓库中的版本**：在仓库根目录执行 `npm ci --prefix mcp`，将客户端配置中的 `command` 改为 `node`，`args` 改为只包含 `mcp/index.js` 绝对路径的数组，然后重启该 MCP。

### 官方审阅 Skill

[DraftPins 审阅指南](https://github.com/Weapon97/draftpins/tree/main/skills/draftpins)是可选的本地 Skill，负责核对需求、定位证据和组织批注。MCP 负责连接浏览器，两者分开安装、更新。只配置 MCP 也能使用全部工具。

打开扩展的 **Agent 协作 → 官方审阅 Skill**，选择实际运行 Agent 的客户端，复制安装命令。用 Magpie 等网关连接时，请选网关背后的客户端。也可以用 [Skills CLI](https://github.com/vercel-labs/skills) 在项目根目录运行 `npx skills add Weapon97/draftpins`，按提示选择；或直接指定客户端：

```sh
# 选一种。当前项目的 Codex
npx skills add Weapon97/draftpins --skill draftpins -a codex -p

# 当前项目的 Claude Code
npx skills add Weapon97/draftpins --skill draftpins -a claude-code -p
```

要在所有项目生效，把 `-p` 换成 `-g`。不要在两个范围重复安装。安装后新开对话，Codex 输入 `$draftpins`，Claude Code 输入 `/draftpins`，随后写明分组和目标，例如“核对取件规则与原型，先给我问题清单，不写批注”。确认后再指定要写入的条目和位置。只要求审阅时，指南要求 Agent 在对话中给出结果；这不会改变 MCP 的实际读写权限。

**更新**：用 `npx skills check` 检查更新，`npx skills update draftpins` 更新此项。要限定范围，在命令末尾加 `-p` 或 `-g`。如果客户端找不到 Skill，先在对应项目运行 `npx skills list`（全局用 `npx skills list -g`），核对安装范围和客户端。

**试用本地源码**：把安装命令中的 `Weapon97/draftpins` 换成本机 DraftPins 仓库的绝对路径，在要使用 Skill 的项目里运行。更新本地副本时重新执行该命令。

### 同时连接多个客户端

每个客户端或网关会话都可以通过 stdio 启动自己的 DraftPins 进程。分别调用 `list_pages`，确认每个客户端都能看到已加入的页面。

- **共享身份**：各客户端可以互相编辑由 Agent 创建且未经你改写的首条批注。要停止协作，请在各客户端或网关中停用 DraftPins MCP。
- **自动接管**：第一个实例负责连接扩展，其他实例通过本机连接转发请求。负责连接的实例退出时，剩余实例自动接管；最后一个退出时释放端口。断线时未收到结果的写入不会自动重发，重试前先查保存结果。
- **端口冲突**：若 `127.0.0.1:39127` 已被不支持共享的旧实例或其他程序占用，新版 MCP 和扩展会使用 `127.0.0.1:39128`。这两个端口用于本机 WebSocket 通信，不是 MCP 客户端要填写的 HTTP 地址。两个端口都被不兼容的程序占用时，请先确认占用进程。

## 让 Agent 审阅原型

> 读这份 PRD，把里面的原型链接去重后在后台打开。检查退款流程，在对应按钮旁批注缺少的规则。完成后只关这次新开的页。

Agent 用已有的文档工具提取链接。只要连接了本机 MCP，就可以开关标签页，无需额外授权。

- **打开**：对每个链接调用 `open_tab({url})`，使用完整的 HTTP(S) 地址，保留查询参数和路由片段。返回的 `tabId` 标识新开的后台页，不代表页面已经加载。
- **核对**：当 `list_projects.tabDiagnostics` 为 `true` 时，用 `list_pages({groupId, tabId, waitMs: 3000})` 等待就绪（最多 8000 毫秒）。`open_tab` 和指定 `tabId` 的 `list_pages` 都返回 `tabStatus`。`state` 为 `ready` 后，用实际匹配的 `pageId` 和 `tabId` 查看并批注。打开新网页或启用网站入口不会自动加入 DraftPins。若加载后仍未匹配，核对实际网址。只有用户明确要求加入目标组时才用 `add_group_pages`，也可以请用户在插件弹窗里点「分组」加入。加入后只启用指定页面，手动停用设置优先。然后重新核对，勿反复开页。
- **关闭**：按用户要求调用 `close_tab({tabId})`。沿用打开时的分组，只关闭本任务新开且 `tabStatus.managed` 为 `true` 的页面。`active` 表示是否为窗口的活动标签页。用户切入或固定后，即使再次切回后台，管理权也不会恢复。

`items` 为空时先看 `tabStatus.reason` 和 `retryable`。加载中（`loading`）、扩展初始化中（`initializing`）或暂时查不到标签页（`lookup_failed`），用同一个 `tabId` 等待重试，不要重复开页。扩展持续无响应（`unresponsive`）请用户刷新页面。网址或分组不符（`url_mismatch`、`group_mismatch`）先核对跳转及分组，暂停（`suspended`）需用户激活。浏览器已关闭（`closed`）或替换（`replaced`）标签页时，停止使用旧编号，用 `list_pages({groupId})` 重新核对。替换后的标签页不会自动继承原来的管理权限。

如果 `tabState` 或 `tabStatus.state` 为 `paused`，表示用户已在 DraftPins 中停用该页面或网站的批注。不要尝试唤醒或重复开页。已有批注和版本记录仍可查阅；如需查看实时页面，请用户在插件弹窗中重新启用批注。

### 唤醒已卸载的标签页

如果 `list_pages` 显示 `tabState: "unavailable"`，而新开的同网址页面又马上关闭，不要反复开副本。用户同意重新加载旧页后，先用 `list_projects` 确认 `extensionVersion` 和 `mcpVersion` 均为 0.8.9 或以上、`resumeDiscarded: true`，再调用：

```js
const { tabId } = await open_tab({ groupId, url, resumeDiscarded: true });
const { tabStatus } = await list_pages({ groupId, tabId, waitMs: 5000 });
```

这只会重新加载当前窗口中同组、同网址且唯一的已卸载用户后台页。返回 `reused: true`，状态为 `ready` 后可读取正文和批注。原页仍归用户，不能自动点击、滚动或关闭。仅冻结但未卸载、已固定或无法唯一匹配时，请用户激活目标页，不会改为新开副本。

排查新页意外关闭时，`tabStatus.elapsedMs` 表示从申请新开到浏览器报告关闭或替换的毫秒数；`isWindowClosing` 表示是否随窗口关闭。浏览器不提供关闭者的身份。

### 用 Agent 管理分组

> 在 DraftPins 新建「退款改版」组，把这份 PRD 设为需求文档，把里面的原型链接去重后一起加入。先不用打开页面。

需要扩展和 MCP 均为 0.8.6 或更新版本。先调用 `list_projects({})` 核对组名和 `groupManagement: true`。如果只有 `groups: true`，可以按已有分组审阅，但不能管理分组。更新后重新加载扩展，再[重启 MCP](#检查连接)。

Agent 用文档工具从指定的 PRD 提取链接。调用 `create_group` 时可只传组名，也可以一次加入文档和原型：

```json
{
  "name": "退款改版",
  "pages": [
    { "url": "https://demo.example/docs/refund", "title": "退款 PRD", "role": "document" },
    { "url": "https://demo.example/orders#/refund", "title": "申请退款" }
  ]
}
```

返回的 `groupId` 可直接用于后续操作。`pages` 中每项包含 `pageId`、网址、标题、组内角色和本次是否新增（`added`）。加入分组不会打开标签页，也不会切换其他标签页正在查看的组。

- **补充页面或更改角色**：`add_group_pages({groupId, pages})`。每项传完整 HTTP(S) 网址或已保存的 `pageId`。`title` 仅在首次保存网址时生效。`role` 可选 `document`（需求文档）或 `page`（原型页面）；省略时保留原角色，新页面默认 `page`。
- **改名**：`rename_group({groupId, name})`。名称为 1 至 100 字，不能与已有分组重名。改名后 ID 不变。
- **移出页面**：`remove_group_pages({groupId, pageIds})`。先用 `list_pages({groupId})` 核对页面。移出不删除评审记录，重新加入原组即可恢复。有跨页批注时须先取消关联。
- **删除空组**：`delete_group({groupId, name})`，需提供当前完整组名。组内仍有页面，或保留了批注、复查记录、备忘录或草稿时不能删除。系统的「未分组」不能改名或删除。

每批最多 100 项，任一项校验失败时整批不保存。相同网址只加入一次；忽略普通页内锚点和以 1 或 2 开头的 13 位 `t` 时间戳，保留其他查询参数和 `#/`、`#!/` 路由。已单独收录的旧链接优先匹配原记录，不自动合并。仅在用户明确要求时改变分组，打开或审阅网页不会自动加组。

### 迁移未分组记录

> 把「未分组」里的订单详情和退款申请两页连同历史批注、备忘录迁移到「退款改版」。保留目标组已有记录，告诉我哪些批注换了编号。

迁移需要扩展和 MCP 均为 0.8.7 或更新版本。仅加入页面时用 `add_group_pages`，原记录留在原组。用户明确要求把历史记录移走时，按以下步骤操作：

1. 用 `list_projects({})` 核对目标组 ID 和 `groupMigration: true`。新组可先用 `create_group({name})` 建立。
2. 用 `list_pages({groupId: "personal"})` 按网址核对来源页，按 `nextOffset` 翻页。调用 `migrate_ungrouped_pages({groupId, pageIds})` 时，`groupId` 是**目标组**，每批最多 100 页。页面已加入目标组也可以迁移。
3. 查看返回的 `pages`。每页列出迁入的批注数 `comments`、本页备忘录数 `memos`、复查记录数 `reviews`，以及 `renumbered` 中的旧号 `from` 和新号 `to`。后续按目标组和新号读取。

迁移后页面从「未分组」移出。原截图、回复、解决记录、复查状态、便签位置和备忘录关联随记录迁移，目标组原有内容和其他分组不变。若页面已移走，或同页两边都有未保存的新备忘录草稿，整批不写入。先核对页面或保存其中一份草稿，再重试。

### 只审阅一个分组

需要扩展和 MCP 均为 0.8.5 或更新版本。

> 只审阅 DraftPins 的「退款改版」组。对照组内的需求文档检查原型，把疑问直接批注在对应控件上。

1. 调用 `list_projects({})`。确认 `groups: true`，从 `projects` 按名称取唯一的 `id`，作为本任务的 `groupId`。同名时先核对页面，不要猜。
2. 调用 `list_pages({groupId})`，按 `nextOffset` 翻页。`role: "document"` 是需求文档，`role: "page"` 是其他页面。每行包含完整网址、版本、本组批注数和本组可用的标签页。
3. 每次调用都带同一个 `groupId`，包括 `open_tab({groupId, url})`、`list_pages({groupId, tabId})`、查看、写入、搜索及 `close_tab({groupId, tabId})`。指定组后只能打开已经加入该组的网址。若同一网页在另一组打开，请为本组另开一页。
4. 用 `search_comments({groupId, query: "#1"})` 在组内查找。用结果中的 `groupId`、`pageId` 和 `number` 调用 `get_comment`，检查正文后再回复或修改。

组名用于找组，操作依据是 ID。分组是任务范围，不是授权。多个客户端不会互相切换分组。不指定组的 `list_pages` 按页面和组的组合列出记录；同一网址可出现多行。单一归属的页面仍支持原调用方式。页面有多份评审记录时，省略 `groupId` 会报错。页面版本共享，批注、复查和备忘录分开保存。

### 查看和批注

1. 先用 `list_projects` 查看分组和可用功能。`scope: "all"` 表示所有 DraftPins 页面，`background: true` 表示可以查看后台页。按 `list_pages` 的 `nextOffset` 翻页，根据标题和分组选取 `pageId`，无需限定 `current: true`。
2. [批注原文](#跨章节批注原文)优先用 `find_text`，查控件用 `find_element`。需要核对布局或框选时，对 `tabState` 为 `current` 或 `background` 的页面调用 `inspect_page`，读取当前视口的文字、控件状态和坐标。弹窗打开时只返回弹窗内容。后台不截屏，默认请求会在 `screenshotError` 中说明原因，仍可直接批注。传 `includeScreenshot: false` 可仅请求结构。需要截图时将页面切到前台，如缺少截图权限再点一次工具栏里的 DraftPins。
3. 写批注时传入页面的 `pageId` 和最新 `version`。控件用 `create_comment` 和 `targetId`；当前视口原文也可用 `create_text_comment`、`viewId`、`textId` 和片段内唯一的 `exact`；框选用 `create_area_comment`、`viewId` 和 `x,y,width,height`。坐标以视口左上角为原点，单位为 CSS 像素，范围须在 `bounds` 内。若截图缩放过，按 `viewport` 与 `imageSize` 的宽高比换算。目标页滚动、切换前后台、打开弹窗或重新查询后，请使用最新视图。

同一页面可能开了多份，各自显示不同的表单或弹窗。`list_pages` 的 `tabIds` 列出可用实例；`inspect_page`、`list_targets` 和三种新建批注工具都可指定 `tabId`。指定后不会切换到同地址的其他页。未指定时优先前台，其次是唯一可用的后台页；`multiple` 时请明确指定。`closed` 表示页面未打开，`unavailable` 时先激活被浏览器暂停的标签页。查历史、回复和管理备忘录无需打开原型。

### 跨章节批注原文

当 `list_projects.fullText` 为 `true`，文档和普通原型都能在现有标签页跨视口检索，无需新开副本。先用 `list_sections` 看标题层级，再把选中的 `sectionId` 传给 `read_section`，读取该节的正文、子章节和表格。已知原文时直接用 `find_text`。三者都接受 `pageId`、`groupId`、`tabId`，把 `nextOffset` 作为下一次的 `offset`，直到返回 `null`。

例如，两行推送设置的默认时段相同，可以按章节、行名和列名缩小范围。各条件按包含匹配，须同时满足：

```js
find_text({
  groupId, pageId, tabId,
  query: "默认开、08:00-20:00",
  where: { section: "3.3", row: "推送余额预警", column: "关键说明" }
})
```

核对结果的 `section`、`row`、`column`、`prefix` 和 `suffix`。确认目标后，沿用返回的 `tabId`、`version` 和该条的 `matchId`：

```js
create_text_comment({
  groupId, pageId, tabId, version, matchId, color: "purple",
  body: "22:00 预扣触发余额预警时，短信是跳过还是顺延到次日 08:00？"
})
```

可以先查齐再连续或并发提交。滚动、切换标签页、重新查找或写入其他批注都不影响原匹配。刷新、版本变化、原文改变或位置不唯一时，请重新查找。不要把 `matchId` 和 `viewId + textId + exact` 混用。

只查当前层已渲染的内容，不展开折叠区、不触发懒加载、不读取输入框。`inViewport` 表示原文是否在可见区域。按 `matchId` 批注不滚动、不切页，只有前台可见的位置才尝试截图。没有截图时返回 `hasScreenshot: false` 和 `screenshotError`，可在 `get_comment` 的 `documentContext` 或侧栏详情中核对原文。

### 用 Markdown 写批注

当 `list_projects.commentFormats` 包含 `markdown`，且客户端的工具参数里有 `format` 时，三种新建批注工具、`reply_comment` 和 `update_comment` 都能指定排版。以下示例在已确认的分组和批注下回复：

```js
await client.callTool({
  name: 'reply_comment',
  arguments: {
    groupId, pageId, number, version, format: 'markdown',
    body: [
      '每晚 **22:00** 预扣时，已超出默认推送时段 **08:00–20:00**。', '',
      '- 若余额达到预警值或降至 0 元，不发送还是顺延至次日 **08:00**？',
      '- 若顺延，期间业主已充值且不再满足通知条件，是否取消发送？'
    ].join('\n')
  }
});
```

新消息省略 `format` 时按纯文本显示；编辑时省略则沿用原格式。可只改 `format`（`plain` 或 `markdown`），仍需传入原消息的 `at` 和最新 `revision`。列表和搜索返回可读摘要；编辑前从 `get_comment` 返回的 `messages` 取正文原文和格式。

支持标题（1–3 级）、段落、加粗、删除线、列表、引用、表格、行内代码和多行代码块。[查看表格示例](../README.md#给长批注排版)。HTML 和外链图片语法按文字展示，附图仍使用 `images`。

### 按优先级标色

例如：「审阅退款流程，按优先级标色。」未另行指定配色时，高用红色 `red`、中用黄色 `yellow`、低用绿色 `green`。也可指定蓝色 `blue`、橙色 `orange` 或紫色 `purple`。黄色需要扩展和 MCP 均为 0.8.4 或更新版本，已有橙色批注保留原色。

三种新建批注工具都接受可选的 `color`，省略时仍为蓝色。`list_projects` 的 `commentColors` 列出支持的颜色，批注列表、搜索结果和详情都返回当前 `color`。

```js
await client.callTool({
  name: 'create_comment',
  arguments: { pageId, tabId, version, targetId, color: 'red', body: '已结算订单还能退款吗？' }
});
```

已有的 Agent 批注可以单独改色。例如「把 #12 调整为中优先级」。先用 `get_comment` 核对内容和首条消息，再调用：

```js
const { at, revision } = thread.messages[0];
await client.callTool({
  name: 'update_comment',
  arguments: { pageId: thread.pageId, number: thread.number, version: thread.version, at, revision, color: 'yellow' }
});
```

单独改色不改变正文、附图或消息修订号。只改正文会保留原色。人工改写的首条批注不能由 Agent 编辑，人工选择的颜色也不能由 Agent 覆盖。跨页关联的同一条批注共享颜色。

### 定位同名控件和操作原型

例如要编辑 102 房间，先在 `inspect_page` 返回的 `controls` 中确认表头和卡片标题，再按名称和同行数据查找：

```js
await client.callTool({
  name: 'find_element',
  arguments: {
    pageId, tabId, query: '编辑',
    where: { card: '在住房间', column: '操作', row: { 房间号: '102' } }
  }
});
```

`query` 按控件标签包含的文字查找。`where` 中的条件须同时精确匹配，可指定 `type`、`dialog`、`section`、`card`、`form`、`group`、`field`、`column` 和 `row`。表头不可见时，按返回的列名（如「第1列」）查找。仅查询当前可见区域；弹窗打开时只查当前弹窗。检查 `items`，用 `nextOffset` 翻页。缺少 `targetId` 表示无法唯一锚定，改用可确认的原文或区域批注，不按顺序猜测。

**进入弹窗**：当 `list_projects` 返回 `interactions: true`时，可操作 `open_tab` 新开、用户还未切到或固定过的后台原型。每一步都传相同的 `pageId`、`tabId`，执行动作时附最新的 `version`。

1. 用 `click_element` 和上一步确认的 `targetId` 点击「编辑」。结果 `dispatched: true` 仅表示发送了点击。
2. 调用 `wait_for_element`，传 `query: '是否计费'` 和 `where: { dialog: '修改收费' }`。结果格式同 `find_element`，默认等 3 秒，`timeoutMs` 范围为 100–8000。根据返回的 `checked` 判断是否需要切换。
3. 用 `hover_element` 和最新的 `targetId` 触发悬停菜单。需要滚动时，先调用 `inspect_page`，将 `viewId` 和距离（如 `deltaY: 400`）传给 `scroll_page`。滚动内部列表时附 `scrolls` 中的 `scrollId`，避免滚动底层页面。
4. 每次动作后重新查找再批注。发生跳转就用 `list_pages({tabId})` 核对新页面。操作结果不明时先核对状态，不要重放点击。

**仅在可测试的原型中操作**。新页沿用浏览器登录状态，网页事件可能写入真实数据。工具不支持直接提交或重置表单、选择文件或操作密码框。模拟悬停适用于监听鼠标或指针事件的菜单，不能强制触发纯 CSS `:hover`。

如已安装 `ego-browser`，需要真实指针交互或截图时，优先按该 Skill 在独立任务 Space 中操作。对比打开前后的 `list_pages`，仅在目标页面能唯一匹配新增实例时用其 `tabId` 读取和批注。Ego 的页面标识不能直接用于 DraftPins。

## 管理备忘录

例如告诉助手：「把第 6 条批注的结论整理成本页备忘录，列出待确认的文案。」Agent 可以编辑用户和 Agent 写的备忘录，草稿仅在浏览器里可见。

从 `list_pages` 取得 `pageId` 和 `memoScopes`。以下操作均传 `pageId`，`scope` 默认为 `page`。传 `groupId` 后，`page` 只访问该组当前页的备忘录；若 `memoScopes` 包含 `group`，可传 `scope: "group"` 访问本组共享的备忘录。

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
- `get_memo_image`：传 `memoId`、`revision` 和从 1 开始的 `index`，读取当前修订的一张 WebP。
- `delete_memo`：仅在用户明确要求且备忘录由 Agent 创建、用户从未修改过时，传 `memoId` 和最新的 `revision`，永久删除该备忘录、历史和图片。关联批注保留。遇到修订冲突，先重读最新内容再决定是否继续。

## 删除批注

例如：「删除订单详情页上 Agent 重复写的 #12，保留 #8。」扩展和 MCP 均需 0.8.2 或更新版本。无需打开目标网页。

仅在用户明确要求删除时，用 `get_comment` 核对页面、编号和内容。`canDelete: true` 表示这条批注由本机 Agent 创建，没有人工改写、移动、改色、回复、跨页关联或解决记录。多个本机客户端共享 Agent 身份。其他批注和单条回复请在插件中处理。

```js
const result = await client.callTool({ name: 'get_comment', arguments: { pageId, number: 12 } });
const thread = JSON.parse(result.content[0].text);
if (thread.canDelete) {
  const { at, revision } = thread.messages[0];
  await client.callTool({
    name: 'delete_comment',
    arguments: { pageId, number: thread.number, version: thread.version, at, revision }
  });
}
```

成功时返回 `{ pageId, number, deleted: true }`。删除会永久移除该批注、修改历史、位置截图和附图，保留关联备忘录。其他批注不改号。若页面版本或对话已变化，先重新读取并核对，不要自动重试。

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

- **读取**：`get_comment` 的每条消息都有 `imageCount`。调用 `get_comment_image`，传 `pageId`、`number`、该消息的 `at`、`revision` 和从 1 开始的 `index`，逐张读取当前版本的 WebP。关联页共享消息图片。`get_screenshot` 仍只返回当前页的位置截图。

## 读写边界

- 同一命名分组内批注编号唯一，未分组的页面各自编号。可用 `search_comments` 搜索 `#12`，再用返回的 `groupId`、`pageId` 和 `number` 读取批注。跨页关联的对话只返回一次，`locations` 只列 DraftPins 中的位置。对话和解决状态共享；读取位置截图、核对版本和复查记录时，请指定对应的页面。

- Agent 可以用回复提出建议，只有用户能采纳、撤销方案、标记全部已解决或重新打开。`list_comments` 返回方案摘要和 `status`（`open` 未解决、`partial` 部分解决、`resolved` 已解决）。只有全部解决时，`resolved` 才为 `true`。
- 用 `get_comment` 的 `solutions` 读取当前所有方案及各自的版本、时间和原回复引用（如有）。重新打开不会清空方案。`search_comments` 也会匹配历史文字，整理需求时请区分当前方案和 `resolutionHistory` 中的撤销、重新打开记录。
- 实时截图不写入批注或备份；客户端可能按其设置将读取的内容发送给模型，请先收起敏感内容。
- 后台查看仅限已加入 DraftPins 的普通标签页，不访问隐身窗口。回复已有批注无需打开页面。
- Agent 只能编辑由 Agent 创建且未经你改写的首条批注。[删除批注](#删除批注)还要求没有回复、跨页关联或解决记录。
