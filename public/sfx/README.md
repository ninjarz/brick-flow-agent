# 离线拟音音效目录 (`public/sfx/`)

当前内置的 27 个 `.mp3` 音效素材来自开源免费可商用的 **Kenney.nl** 真实拟音库（`Impact Sounds`、`RPG Audio`、`Interface Sounds`），协议为 **CC0 1.0 Universal (Public Domain)**，经 `scripts/fetch-kenney-cc0-sfx.py` 进行暖色低通去刺耳与 `-18 LUFS` 响度均衡处理，总计约 208 KB。

如需重新拉取/重新母带处理：

```bash
python3 scripts/fetch-kenney-cc0-sfx.py
node scripts/sync-sfx-manifest.mjs
```

如需替换成自己的 AI 生成音效（如 ElevenLabs / Stable Audio），只需将 `.mp3` / `.ogg` / `.wav` 按类别前缀（`brick-place`、`brick-break`、`sword`、`shield`、`arrow`、`spell`、`heal`、`catapult`、`explosion`）放入本目录，再运行 `node scripts/sync-sfx-manifest.mjs` 即可自动生效。
