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
