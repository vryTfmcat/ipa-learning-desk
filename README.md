# 个人 Unicode 音素机 v0.5

本地原型，独立于旧音素试听台。Python 3.10+；浏览器建议 Chrome/Edge。无 npm 安装、无外部 CDN；参考音频存本机。

## 从 GitHub 恢复到新电脑

本工程的核心服务只需 Python 3.10+，无 npm 安装步骤。进入仓库目录运行：

```text
python launch.py
```

打开 <http://127.0.0.1:8788/>；普通话模式是 <http://127.0.0.1:8788/#mandarin>。Windows 的 `.cmd` 当前按已有 Miniforge 安装位置启动；其他 Python 安装方式可直接使用上述命令。Git 属性保留 `.cmd` 的原始 CRLF（也适用于 GitHub ZIP 下载），不要手工改成 LF。

英语语音合成使用内置音素引擎和本机 eSpeak NG。普通话合成依赖 Windows 已安装的中文 SAPI 音色，沿用现有 Windows 课程。

`config.json`、`user-data/`、`test-results/`、日志及本地环境均不提交。GitHub 恢复的是源码和参考素材，不包含私人录音与练习进度；后者通过学习台导出 ZIP，按现有备份规则保存和恢复。不要把私人导出包加进仓库。

第三方音频的许可与署名见 `ATTRIBUTION.md` 和 `data/catalog.json`；未给这些素材重新授权，也未为本项目代码新增开源许可证。当前测试脚本使用本次 ThinkBook 的 Playwright/Chrome 路径，在其他电脑上需调整测试运行环境；这不影响服务的 Python 标准库运行方式。

## 启动

双击 `启动IPA学习台.cmd`，后台启动并打开 <http://127.0.0.1:8788/>；关闭启动窗口不停止服务，重复启动复用原进程。重启电脑后需重新启动，不设置开机自启。日志在 `user-data/server.log`。也可手动运行 `python server.py`（这种前台模式需保持终端）。录音正在进行或未保存时，先保存再关页面。

## 能做什么

- 探索 197 个条目，默认常用 114 项；完整基础元辅音和常见组合、附加符、重音/声调等标记。支持分类、搜索和码位复制，音标区可滚动。
- 已收录 37 段通用 IPA 真人参考，另有 10 段普通话真人例字；只有已支持的条目提供英语机械合成，其他明确标示待补音频或转写标记。
- i/y 双向对照、循环；在同一音标页录音、显式保存、回听及参考→本人 A/B。
- 已保存录音与备注刷新后恢复，记录当时的音标和示范样本 ID。
- i/y 两选一：先听再选择，服务端记录一次答案；固定样本，不推断口语能力或发音正确率。
- 音素组合使用本工程自带的英语音素引擎；可复制 IPA。未自动写入已有 Unicode 发音档案。
- ZIP 导出/合并恢复。合并不覆盖已有同 ID 记录；导出包含自己的录音，保存位置由浏览器下载设置决定。恢复包上限 24 MiB、解压后 64 MiB、最多 500 个成员；这是一版小样本原型，超限需另做分批导出。

## 保存与边界

`user-data/state.json` 保存记录，`user-data/recordings/` 保存真实音频，默认忽略 Git。导出包包含私人声音，不默认进入 Vault 或云端。录音使用浏览器实际支持的 WebM/Ogg/MP4 格式，未做 WAV 转码。最多单次录制 60 秒、保存 12 MiB；拒绝麦克风权限时仍可听参考和做听辨。

音频波形与声谱图使用原生 Canvas + Web Audio 绘制；首版没有引入 Wavesurfer，减少依赖。没有裁剪、自动发音评分、变速变调或多说话人训练；声谱图仅作声学观察辅助。新程序只调用本工程内置英语合成模块，Mac 验收已通过本机合成和隔离单元测试。

## 素材

详见 `ATTRIBUTION.md` 和 `data/catalog.json`。37 段通用 IPA 录音均按单文件 CC BY-SA 3.0 使用；公共副本须以 SHA-1 核对与 Commons 当前原件一致，旧版本不一致的副本未收入。保留来源、作者、时间戳/页面版本、字节数及 SHA-256；未裁剪或转码，未经专家实听审定。日常使用无需运行收集脚本。`collect_common_audio.py` 为开发时联网收集工具，使用当前本机已有 requests；它不是服务运行依赖。`build_catalog.py` 重新生成目录但保留已有样本和 ID。

## 检查

`python -m unittest discover -s tests -p 'test_*.py'` 检查持久化、恢复和无效输入。`node tests/browser.cjs` 使用本机已有 Playwright/Chrome、隔离临时目录与模拟麦克风做浏览器验收，不写真实 `user-data`。浏览器测试中的运行库绝对路径只适用本次 ThinkBook 环境。

2026-10-21：Python 检查 6/6、浏览器检查 14 项通过（含所有音频解码、目录搜索与标记处理）；生成 `test-results/desktop.png`、`mobile.png`、`browser.json`。复验以这些输出为准。新媒体没有自动进入仅含 i/y 的听辨题库。


2026-10-21 波形修复：停止录音后直接读取 Blob 解码，修复未保存录音因 CSP 拦截 `fetch(blob:)` 无波形的问题。显示时长、峰值 dBFS 及显示放大倍数（最多 8 倍、不改变声音），很弱信号另提示；录音期间尚无实时波形。6 项 Python、15 项 Chrome 检查通过，新增未保存/保存/刷新恢复的实际波形像素检查和 CSP 检查。旧页面先保存草稿再刷新。四项 WorkBuddy 工具只读参考，复用取舍保存在 Vault 现有实施方案第 8 节。


## v0.3 选段循环与对照

原入口 <http://127.0.0.1:8788/>；旧页先保存草稿再刷新。上下波形共用秒轴，可鼠标/触控拖选和拖动边界，或输入起止秒数（至少 0.020 秒）。分别播放/循环/暂停/清除；“选段对照”可交替播放两段并设置 0—10 秒间隔。短音频之后留空，不对齐、不拉伸、不变速、不改文件。麦克风授权/录制中拒绝播放；音标、录音、页面切换及开始录音会停止旧播放和循环。

新录音的“保存这次录音”同时保存选段；已有录音用“保存选段设置”。备注单独保存。可选 `segments` 字段保持 state version 1，旧记录无需迁移；关联原音频 ID、秒范围与 interval，ZIP 恢复保留，重开选同一练习后恢复。无示范时本人仍可单独循环。解码失败与范围错误明确提示，显示信号不用于评价发音。

新增 `static/segments.js`（解码、波形、选段和独占播放）与 `segments.css`；无新运行依赖。后端 `/api/segments` 只更新索引，不写音频。后端校验有限数值/最短范围/ID，浏览器依据真实解码时长复核边界。更新服务时可通过仅进程内传递的 `IPA_STUDY_SESSION_TOKEN` 保留已开页面的会话，服务初始化后移除环境值；不把校验值写文件或笔记。

验证命令：`python -m unittest discover -s tests -p 'test_*.py'`（9 项），`node tests/browser.cjs`（原 15 项），`node tests/segments.cjs`（选段 21 项）。全部隔离数据，后者生成测试 WAV、模拟麦克风并在另一空目录验证 ZIP 恢复；覆盖真实波形/时间轴、边界输入、播放偏移/时长、暂停间隔、互斥/取消、快速切换、触控和旧数据兼容。输出 `test-results/segments.json`、`segments-desktop.png`、`segments-mobile.png`。实际麦克风、听感、实体手机、其他浏览器与长时间后台播放未验收。


2026-10-22 启动入口修复：两个 `.cmd` 必须保持 UTF-8 无 BOM + CRLF。已复现 LF 版本在本机 cmd.exe 下截断命令并无法启动；改为 CRLF 后从其他工作目录启动正常，重复启动与启动器退出后 HTTP 200 验证通过。Vault 入口调用本工程脚本，固定使用 `%USERPROFILE%\miniforge3\python.exe`；Python 缺失时显示路径并保留错误窗口，不依赖 PATH 或 WindowsApps 别名。


## v0.4 普通话模式

入口 <http://127.0.0.1:8788/#mandarin>。31 课：6 元音入门、21 声母、四声，汉字/拼音/IPA 搜索、分组、发音动作与自查提示。`static/mandarin.json` 是课程权威数据，标注为 AI 学习摘要而非唯一细式转写。

`/api/mandarin-speech` 只接受白名单课程 ID，通过本工程 `synthesize_mandarin.ps1` 调用已安装 Windows zh-CN SAPI 音色生成临时 WAV（当前 Microsoft Huihui Desktop），播放为“本机合成”，不充当真人标准或评分。没有新依赖或付费 API。旧英语音素机源码未改；核查发现 eSpeak 普通话部分例音回退英语，故未将它用于本模式。当前辅助合成仅适配 Windows；无中文 SAPI 音色时明确提示，录音/课程仍可用。

首批普通话真人例字可在各课的「参考示范」中跨平台离线试听和跟读。送气对照是八／趴、搭／他、哥／科，四声是妈／麻／马／骂。10 段来自 audio-cmn 同一位说话人，按 CC BY-SA 3.0 收录。

本机拼音练习录音可放在所用数据目录的 `mandarin-personal/`（默认 `user-data/mandarin-personal/`）。例如 `b.wav` 和 `p.wav` 分别在对应课程显示「听我的拼音录音」，重启服务后生效。此目录由 Git 忽略，拼音练习录音独立于课程例字与学习记录 ZIP。

课程录音添加可选 `lesson` 字段，后端核对 ID 与目标 phone；ZIP 保留，旧记录不改写。前端按课程过滤，避免完整例字练习与原孤立音练习混用。旧备份兼容，新备份用 v0.4 以上恢复。模式与课程偏好在 localStorage。通用 IPA 参考音与中文例字明确区分，四声课禁用通用元音参考；未下载受限真人音。

2026-10-22：Python 12 项，浏览器原 15 项 + 选段 21 项 + 普通话 13 项均通过；`node tests/mandarin.cjs` 使用隔离目录，实测 8 个 SAPI 例字生成/解码、播放结束、课程/录音/备注/选段刷新与 ZIP 恢复，以及 390px 布局。输出在 `test-results/mandarin.json`、`mandarin-desktop.png`、`mandarin-mobile.png`。本机真实录音及 state.json 更新前后 SHA-256 相同。没有人耳发音验收、专家审订、实体手机验证或自动纠音。

## 英语发声（v0.5）

从侧栏「英语发声」打开音素键盘、拼写练习和自由输入，也可直达 `/#compose`。内置 40 个美式英语音素、30 条词库课程和 eSpeak NG 引擎适配。安装本机 eSpeak NG 后可合成与转写。真人参考和录音功能继续独立可用。当前服务统一使用内置引擎。移入的英语数据、逻辑和引擎来自 MIT 许可项目，完整许可见 `static/english/LICENSE.txt`。

拼写记录和声音设置保存在浏览器，使用独立 JSON 导入/导出。换端口或从旧打字页迁移时，请在旧地址导出，在新页面的「拼写练习」导入。学习台的录音与听辨 ZIP 沿用原有格式。

## 声谱图切换与选段导出 WAV（WorkBuddy 09 第一批）

- **视图切换**：监听与对照区顶部新增「波形 / 声谱图」切换按钮，两轨共用同一秒刻度与时间缩放；使用 `static/audio_tools.mjs` 的纯 JS Hann 窗 + 基 2 FFT 计算并缓存声谱图，纵轴标注 0–8 kHz（受奈奎斯特频率上限约束）。拖选、数值边界、循环与 A/B 交替播放行为保持一致。
- **选段导出 WAV**：示范与本人音轨各新增「↓ 导出选段 WAV」，仅根据已解码通道切片导出 16-bit PCM WAV 下载，不改写 `user-data/`、原录音文件或 `state.json`。
- **验证边界**：`node tests/audio_tools.test.mjs`（6 项）与 `python3 -m unittest discover -s tests -v`（12 项）在隔离数据下通过；`tests/segments.cjs` 浏览器端到端回归（含声谱图与导出用例）待在已配置 Playwright/Chrome 的环境复跑，真人实听与界面试用待本人验收。

## 差异对照与听辨

共 24 组真人录音对照，包括 9 组 IPA 元音、11 组 IPA 辅音与 4 组普通话。听辨有 50 个出题组合，在每个练习范围内打乱顺序并轮换。选择混合练习、一个类别或指定对照组。作答后可以重听，听辨记录仍可随 ZIP 导出与恢复。

## Chimera IPA 合成

侧栏「Chimera 合成」接受 IPA，斜线分隔多个发音。可选择成人男声、成人女声或儿童声，试听、重听并下载 WAV。页面展示引擎实际计划的音段起点及忽略的符号或附加标记。「探索音标」中的「用 Chimera 试音」可把当前音标带入合成页。有真人素材的音标也可在合成页听参考。

本机接入验证使用 [CHIMERA 0.2.1 上游提交](https://github.com/jamesondh/chimera-vocal-synth/tree/bd269c5d13e9dd04c099eec5fff769ccc5f52c43)，许可证和上游资源说明保存在 Chimera 工作树。无需运行上游网页插件。把上游仓库放在学习台同级的 `Chimera/` 中，用 Rust 在该目录执行 `cargo build --locked --release -p chimera-cli`，再重启学习台。也可以用 `CHIMERA_BIN` 指定已构建的可执行文件，或把 `chimera` 放入 PATH。未安装时，真人素材、英语发声和录音仍可单独使用。

合成 WAV 在请求期间临时生成，由浏览器按需下载。真人参考、普通话四声例字及听辨题仍使用各自的录音来源。

## 互动国际音标表

打开 `/#chart`。音标按肺部辅音、元音、非肺部辅音、其他符号、附加符、超音段和声调排列。所有声音均为本机合成。Chimera 条目显示实际合成例子，声调使用单独标明的音高示意，其余条目可查看写法和说明。分类与布局据国际语音学会 2018／2020 IPA 表改编，图表采用 CC BY-SA 4.0。

## GitHub Pages 网页版

[打开个人 Unicode 音素机](https://vrytfmcat.github.io/ipa-learning-desk/) · [直接练元音听辨](https://vrytfmcat.github.io/ipa-learning-desk/#vowel-listening)

网页版在浏览器内处理录音和合成。录音、备注和听辨记录存于当前浏览器，可导出 ZIP 备份。英语发声使用 Chimera 和 CMUdict，普通话合成例字使用浏览器可用的本机普通话音色。

在项目根目录运行 `python3 tools/build_pages.py <全新的发布目录>` 生成站点文件。本仓库的 `main` 更新后，GitHub Actions 会执行同一构建并发布到 GitHub Pages。构建只复制网页资源、目录数据和目录引用的授权示范音频。
