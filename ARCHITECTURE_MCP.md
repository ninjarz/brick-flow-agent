# AI 建筑：语义方案和本地 MCP

这一版把「决定盖什么」和「把砖搭起来」分开。模型只需确定建筑原型、尺度和配色，
建筑编译器用项目已有的地基、墙体、柱、开口和屋顶能力生成可查验的积木方案。
不要求模型逐块猜零件 ID 和坐标，也不会把无法识别的指令悄悄替换成相近建筑。

## 在积流工坊内使用

- **手动搭建**：打开「作品与素材 → 建筑工坊」，选原型、尺寸和配色，预览后再加入现有世界。
  也可以把模型生成的意图 JSON 粘到「AI / MCP 参数」，不用传输整份零件清单。
- **文本 AI 搭建**：配置 LEGO 逐步搭建模式，试试「造一座小型青瓦凉亭」。第一轮规划可以选择语义方案。
  匹配时，本地一次编译；不匹配时仍走逐步搭建。参考图和不受支持的定制建筑继续走原来的路径。
  文本生成仍产出新的完整作品；要在当前世界加盖，请使用建筑工坊。
  内置语义原型和本地 MCP 不需要模型密钥；只有在应用中调用模型做文本规划时才需要配置供应商。

## 用本地 MCP 客户端调用

在项目目录运行 `npm ci`，使用 Node.js 22 或更新版本。开发时可用
`npm run --silent mcp:architecture` 启动；MCP 客户端直接用 Node 调用同一个入口即可。
在支持 stdio MCP 的客户端中填入以下参数（路径换成你本机的 checkout）：

```toml
[mcp_servers.brick_architecture]
command = "node"
args = ["/absolute/path/to/brick-flow-agent/server/architecture-mcp.mjs"]
```

推荐给模型的工作流：

1. 用 `search_architecture` 查询语义库。先核对原型是否符合请求，不要自动替换用户明确指定的建筑。
2. 用 `validate_architecture` 检查规格，并先拿小结果核对尺寸、零件数量和结构状态。
3. 要加到现有场景时，把通过验证的规格粘进建筑工坊并预览。要把整个建筑交给别的工具时，
   再用 `compile_architecture` 请求完整方案。把结果里的 `plan` 保存为 JSON，即可用积流工坊的
   JSON 导入打开。全量 JSON 导入会替换当前画布，建议先切到空白项目。

示例规格：`{"intent":"pavilion","scale":"compact","palette":"jade"}`。
可用尺度：`compact`、`standard`、`grand`；可用配色：`vermilion`、`jade`、`sandstone`。
省略时分别使用 `standard` 和 `vermilion`。先用搜索了解本版本支持的原型与别名。
MCP 进程不监听网络，不读取当前项目，也不能改动画布；本地导入是显式操作。
结构校验通过表示满足数字编辑器的规则，不等同于真实积木的承重测试。

### 自定义建筑：先验零件配色

建筑主题（如 `jade`）和单个零件实际支持的颜色不是一回事。写逐砖搭建代码时，对不确定的颜色先用
`search_architecture` 查询，例如：

```json
{"paletteCheck":{"partId":"plate-2x8","requestedColor":"lego-72"}}
```

只传 `paletteCheck` 时只返回该零件的检查结果。上例会显示 `match:"fallback"` 和
`placedColorId:"red"`：这款长板没有深灰 `lego-72`，搭建器原本会退回红色。
从 `availableColors`（ID、色值、不透明度）中显式选一个合适的 ID，再用原来的搭建流程。
`exact` 表示支持所请求的颜色 ID，`equivalent` 表示搭建器选用该零件的同义色号。
这只是检查，不会摆放砖件或改变已有项目。只传 `query` 的语义库搜索不变。

同一建筑有多个待选色槽时，可单独传 `paletteChecks`（1–16 对），无需逐个发请求。例如翠云山承露庭的长短墙砖：

```json
{"paletteChecks":[{"partId":"brick-2x4","requestedColor":"lego-72"},{"partId":"brick-2x8","requestedColor":"lego-72"},{"partId":"brick-2x4","requestedColor":"lego-28"},{"partId":"brick-2x8","requestedColor":"lego-28"}]}
```

结果按输入顺序返回，只有 `fallback` 附带该零件的可用色号。上例中短砖不支持深灰，长砖不支持暖石色；不要只检查一种砖就给整面墙配色。输入错误会指出下标，不返回部分结果，也不修改场景。

## 剧情场景：从现有场景扩建或重建

同一个 MCP 进程也支持《奥德赛》和《西游记》。生成的是带剧情、地图、人物和机关的**完整场景**，不是一堆独立的砖。

1. `list_scene_architecture`：列出现有场景及可选版本。
2. `inspect_scene_architecture`：传 `{"scene":"odyssey"}` 或 `{"scene":"journey-west"}`，查看两个版本的范围、结构、剧情点，以及 `report.rebuildTargets` 中可单独重建的地标。
3. 不确定坐标时，先用 `suggest_scene_sites` 选址。将**一个**方案的 `spec` 传给 `preview_scene_architecture`，检查规范化参数、砖数、结构和动线报告。已有完整参数也可直接预览。
4. 保存预览返回的 `structuredContent.project` 为小型 JSON，在「作品与素材 → 当前作品 → 导入 JSON / LDraw」导入。编辑器用同一份参数重建场景。如果需要保存所有砖件、避免今后模板变化影响结果，则用 `compile_scene_architecture` 保存 `structuredContent.scene` 完整场景 JSON。两种格式都会在替换当前作品前确认；想留档请先导出当前项目。不要只保存 `scene.plan`，否则剧情会丢失。

```json
{"scene":"odyssey","edition":"expanded"}
```

`expanded` 默认应用人工设计并校验过的重建；`classic` 使用原版建筑，适合比较或自己试着在空地扩。两者保留现有剧情资产。以下例子在经典版的外围另加一座已知可放置的凉亭：

```json
{
  "scene": "odyssey",
  "edition": "classic",
  "additions": [
    {"id":"outlook","intent":"pavilion","scale":"compact","palette":"sandstone","x":60,"z":-30,"rotation":1}
  ]
}
```

- `x/z` 为旋转后的包围盒最小 X/Z，单位为格。朝向以 +Z 为 0，每次 90°；放置以整个占地为准。
- 一次最多添加八个模块。不能覆盖已有砖或隐藏机关、挤进保留的剧情点，或离场景边界太远。
- 可切换指定地标的现成设计，也可用语义模块扩建空地。MCP 不支持输入任意逐砖程序、改剧情图、替换任意现有房间，也不会直接写文件或覆盖编辑器。
- 浏览器私有预览支持选场景和导入，但本地 stdio MCP 由本机工具启动。返回的完整场景较大；Agent 先看预览，确认方案后再导出。

扩建版动线报告包括特洛伊残城门至桨船甲板、风神岛王厅至望海台、白虎岭驿舍与东崖石龛、摩云洞议事厅，以及火焰山火墙未熄/已熄两种状态。报告检查的是建筑、地面和机关在指定状态下能否通行，不等于每条剧情分支或每种 NPC 行为都已试玩。要体验本轮修好的西游完整路线，请选扩建版；经典版保留了原有布局和剧情行为。

### 只重建一处地标，保留其余场景

`edition` 决定整张地图的底版和剧情，默认 `expanded`。`rebuild` 只把一处地标切换到另一套几何设计。先传给 `preview_scene_architecture`：

```json
{
  "scene": "odyssey",
  "edition": "expanded",
  "rebuild": {"target":"struct-troy-shore","variant":"classic"}
}
```

这个例子保留扩建版的独眼巨人岛、喀耳刻岛和伊塔卡，只把特洛伊换回经典几何。整军沙滩和搁浅的黑船取代栈桥与可登船甲板，岸外一对水面标记随之移动。后续航行用的黑船是另一座结构，不会被替换。

反过来，也可以在《西游记》经典版里单独搭出双角门、玉屏、火塘和可揭顶的摩云洞，连同洞外两盏铜灯及接路板：

```json
{
  "scene": "journey-west",
  "edition": "classic",
  "rebuild": {"target":"struct-moyun-cave","variant":"expanded"}
}
```

**这不是升级整个战役。** 角色、剧情图、触发区和机关状态沿用底版。经典版仍有已知的剧情行走问题，想体验修正后的路线请选择 `edition:"expanded"`。混合布局的 `report.rebuild` 列出底版、实际几何版本、受影响的搭建步骤与本地动线 ID；`brickCount` 只统计地标本体，整图砖数看 `report.brickCount`。动线检查按实际几何执行，经典几何不检查不存在的甲板或议事厅。

目前每张地图只允许以上对应的一个地标，且 `variant` 必须与 `edition` 不同。把返回的 `spec` 原样带入后续选址、预览或导出。要还原，删除整个 `rebuild` 字段再预览；如果已在腾出的空地加盖，先重新选址以免冲突。旧的 `brick-flow-scene-spec/v1` 文件无需修改。含 `rebuild` 的新配方请用支持此字段的编辑器导入；跨版本留档优先保存完整的 `scene`。

### 先看改造前后差异，再在编辑器中局部应用

调用 `preview_scene_renovation`，传两份 **v1 配方的 `spec`**，不是项目外壳或全量场景。下面把扩建版特洛伊换成经典几何；对调 `before` 和 `after` 就能检查反向改造：

```json
{
  "before": {"scene":"odyssey","edition":"expanded"},
  "after": {
    "scene":"odyssey","edition":"expanded",
    "rebuild":{"target":"struct-troy-shore","variant":"classic"}
  }
}
```

两边的地图、战役版本和加盖列表（含顺序、朝向）必须一致，只能增删一个合法的 `rebuild`。摩云洞同理，用 `journey-west` 和 `struct-moyun-cave`。如果现有加盖挡住要恢复的码头，请先重新选址，不要从一侧删掉加盖绕过检查。

- `report.before/after` 分列地标本体、屋顶子集、附属零件、整图砖数和动线。`added/removed/moved` 也包括外海标记或洞外接路；同一 ID 换了模具或颜色算拆旧、添新，只有位姿不同才算移动。
- 检查前后两版的剧情锚点、结构外引用和预设通路，额外双向检查这处地标的步行路线，改造后再做编辑器几何校验。`blockingCount: 0` 表示没有阻断错误，`issueCount` 仍可含多栋独立建筑的连通性提示。这不是 NPC 实跑或全战役通关证明。
- MCP **不读取或改动当前画布**。`beforeProject` 和 `afterProject` 都是可单独导入的完整场景配方，导入会替换作品，并非补丁。只想改当前地标时，**不要再导入 `afterProject`**。
- 在同版本编辑器中，从「当前作品」导入原始 MCP 场景 JSON 或小配方，保持编辑、暂停、未运行。进入「作品与素材 → 建筑工坊 → 局部改造」，点「生成对比」，核对后再点「应用改造」。编辑器从当前作品独立复核并生成另一种地标，保留人物、剧情、作品标题和提示词，一次撤销可还原。未改动的配方加盖可以保留；拼接、重编号、手动改砖、运行中的剧情或过期预览不会自动覆盖。请先撤销冲突改动或另存后重新导入原始配方。

### 例：在伊塔卡王宫附近加一座青瓦凉亭

先用 `inspect_scene_architecture` 找到王宫的结构 ID，再调用 `suggest_scene_sites`：

```json
{
  "scene": "odyssey",
  "edition": "expanded",
  "additions": [],
  "building": {"id":"tea","intent":"pavilion","scale":"compact","palette":"jade"},
  "near": "struct-ithaca-palace"
}
```

返回的 `structuredContent.suggestions` 最多包含三个**互为替代**的位置。选一个，将其 `spec` 原样传给
`preview_scene_architecture`。例如，以下是本版的一个可用结果：

```json
{
  "scene": "odyssey",
  "edition": "expanded",
  "additions": [
    {"id":"tea","intent":"pavilion","scale":"compact","palette":"jade","x":60,"z":0,"rotation":1}
  ]
}
```

要继续加盖，把选中的 `spec` 作为下次选址的底图，保留其 `additions`，再加上新的 `building` 和可选的
`near`。不要合并同一轮的候选，也不要把 `building` 或 `near` 传给预览。服务不读取编辑器，已有加盖必须随请求传入，最多七个，给新建筑留一个位置。

- `building` 只必填 `intent`。省略 `id` 时分配未使用的编号；省略 `rotation` 时优先让正面朝向目标。不要填写 `x/z`。
- `near` 可传当前版本的结构、保护点、动线检查点 ID 或坐标（如 `{"x":42,"z":28}`）。省略时以原地图中心为目标。可用顶层 `maxDistanceStuds` 限制正面边缘中点到目标的直线距离（大于 0 且不超过 512 格）。返回空数组时，可放宽距离、取消固定朝向或改用小型建筑。
- 只在地面空地上选址，避开已占用区域、隐藏机关与剧情点，检查入口余地，并按预览的规则复核已有剧情动线。`routeChecksPerSite` 为 0 表示该版本没有预设动线可检查。有限搜索不保证找到全部位置，也不模拟 NPC 寻路。

### 预览显示

「显示效果」集中控制描边模式和可选光影，编辑和游玩时都可操作。光影默认关闭，不写入项目，也不改变建筑、剧情或碰撞。打开后能看到暖阳、冷色天光、远景雾，以及墙脚、檐下和水边的接触阴影。大地图以地面投影和有大小上限的光照贴图近似遮光，只在可见建筑变化时更新，不增加整屏渲染步骤。结构 X 光和体素继续用检查色，不套用光影。这是游戏内预设，不需要下载材质包。

预览地址可加 `landmark` 直接从指定地标开始看；它只移动镜头，不移动角色或触发剧情。相对地址示例：

| 场景 | 地标 | 查询参数 |
| --- | --- | --- |
| 西游记 | 白虎岭驿舍与崖窟 | `?scenario=scenario-journey-west-flaming-mountain&landmark=struct-baihu-ridge` |
| 西游记 | 照月井 | `?scenario=scenario-journey-west-flaming-mountain&landmark=struct-xy-moonwell` |
| 西游记 | 摩云洞 | `?scenario=scenario-journey-west-flaming-mountain&landmark=struct-moyun-cave` |
| 西游记 | 火焰山口 | `?scenario=scenario-journey-west-flaming-mountain&landmark=struct-flaming-mountain-north` |
| 奥德赛 | 特洛伊海岸 | `?scenario=scenario-odyssey-nostos&landmark=struct-troy-shore` |
| 奥德赛 | 喀耳刻岛 | `?scenario=scenario-odyssey-nostos&landmark=struct-aeaea` |

看完可从「地标导览」返回全景，或按「开始试演」走剧情。零件细节还在加载时，预览会先显示简模；「退出并还原」不更改原工程。
