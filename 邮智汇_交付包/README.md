# 邮智汇 交付包

这个包是给 X 同学和他的 Agent 用的。目标只有一个：在一台机器上把这套系统跑起来，把演示数据导进去，并按需要跑验收。

读这份文件的是 Agent 也可以是人。下面按步骤写，每一步都给了可复制的命令和判断成功的方法。

---

## 一、包里有什么

```
邮智汇_交付包/
├─ 01_源码/byr_program-main/     完整前后端源码、迁移、部署配置、验收脚本
├─ 02_演示数据/                  演示数据 JSON、导入脚本、六张配图
├─ 03_汇报材料/                  讲稿、PPT 脚本与骨架、演示清单、数字速查
└─ 04_环境脚本/                  环境自检、演示前冒烟、向量服务 compose
```

几个包内路径的用途：

- `01_源码/byr_program-main/README.md` 是全项目的总索引，功能状态、验收记录、未实现范围都在这。
- `01_源码/byr_program-main/docs/engineering/README.md` 是启动和停止的正式说明。
- `01_源码/byr_program-main/scripts/README.md` 列出了每个验收脚本查什么。
- `02_演示数据/演示数据.md` 是人看的版本：账号、帖子、四件商品各自的作用、演示时序。
- `03_汇报材料/讲稿.md` 是汇报口播稿，`邮智汇_汇报讲稿.docx` 是同一份的 Word；`邮智汇_汇报PPT骨架.pptx` 是占位用的版面，`邮智汇_汇报PPT预览.pdf` 是它的预览。

源码里不含 `node_modules`、`target`、`.next`、`.local`、`deploy/.env`。这些都是本机生成物或私密配置，需要自己跑出。

`02_演示数据/seed_demo.py` 和 `04_环境脚本` 里的两个脚本都显式绕过了系统代理。Windows 上如果开着全局代理，指向 `localhost` 的请求会被代理吞掉，表现出来就是"连接超时"而不是"拒绝连接"，很容易误判成服务没起。

---

## 二、先判断走哪条路

有两种情况，先选一条，别混着做。

### 场景甲：有现成的服务器地址

如果 X 已经有可用的站点地址（维护者私发的那种），那就不用在本机搭。只需要：

1. 浏览器打开地址，注册一个账号，确认能发帖、能看商品。
2. 按第五节导入演示数据（把 `--base` 换成那个地址）。
3. 走第六节的演示时序。

这种情况下不需要 Docker、Rust、Node，也不用看第三节。

注意一条：那个地址的 `WEB_ORIGIN` 是部署时定的。导入脚本要求请求里的 `Origin` 和它完全一致，否则写接口返回 403 `FORBIDDEN`。所以 `--base` 必须写成和站点完全一样的形态，带不带 `www`、用 `http` 还是 `https`、端口写不写，都要对上。拿不准就用浏览器地址栏原样复制。

### 场景乙：本机从零跑起来

第三节开始。需要网络下载依赖，第一次准备大概十几分钟。

---

## 三、本机搭起来

### 3.1 需要装什么

| 工具 | 版本 | 说明 |
| --- | --- | --- |
| Docker Desktop | 任意近期版本 | 提供 MySQL 和 Redis。Windows 要开 WSL2 后端 |
| Node.js | 24.x（`>=24 <25`） | 版本不对 `npm ci` 会直接报 engines 错误 |
| Rust | 1.99.1 | 根目录 `rust-toolchain.toml` 已固定，装了 rustup 就自动对齐 |
| Python | 3.8 以上 | 只跑导入脚本和验收脚本，不需要装第三方包 |
| 链接工具 | MSVC C++ Build Tools 或 MinGW | 仅 Windows 编 Rust 时需要 |

先跑一遍自检，缺什么它会直接列出来：

```bash
python 04_环境脚本/check_env.py
```

这时候后端和前端都还没起，那两项会显示缺失，属于正常。

### 3.2 生成配置、起数据库、编译后端、构建前端

Windows（PowerShell，在 `01_源码/byr_program-main` 目录下）：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Prepare-Dev.ps1
```

Linux / macOS / WSL：

```bash
python3 scripts/dev.py init-env
python3 scripts/dev.py services
cargo build --locked -p youzhihui-api
python3 scripts/dev.py migrate
cd apps/web && npm ci --ignore-scripts --no-audit --no-fund && cd ../..
python3 scripts/dev.py build-web
```

`Prepare-Dev.ps1` 会做四件事：用随机密码生成 `deploy/.env`；起 MySQL 和 Redis 容器；`cargo build` 编后端；跑迁移，然后在 `apps/web` 里 `npm ci` 和 `npm run build`。

这一步跑完，`target/debug/youzhihui-api` 已经存在，`apps/web/.next` 已经构建好，`deploy/.env` 里有随机密码。三个都在，说明准备是成功的。

### 3.3 建第一个管理员

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Init-Admin.ps1
```

交互式输入账号、昵称、密码，密码不回显。已经存在管理员时会拒绝再次初始化。

非交互场景（比如 Agent 自己跑），用管道喂 JSON：

```bash
echo '{"account":"admin01","nickname":"管理员","password":"AdminPass2026"}' | cargo run --locked -p youzhihui-api -- --init-admin
```

密码要求 8 到 64 个字符。

### 3.4 启动

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Start-Dev.ps1
```

脚本会起数据库容器、后端（`:8080`）、前端（`:3000`），然后轮询两个健康检查点，都 200 才算成功。它把自己起的进程记在 `.local/dev-processes.json`，所以停止必须用配套脚本：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-Dev.ps1
```

打开 <http://localhost:3000/dev-check>，填点东西保存，刷新还在，说明前后端和数据库这条链是通的。

Linux / macOS 分两个终端跑 `python3 scripts/dev.py api` 和 `python3 scripts/dev.py web`。

### 3.5 打开 AI（可选，但汇报要用）

两件事分开看：语义搜索要向量服务，AI 理解需求要 DeepSeek 的 key。前者影响能不能演示"按意思搜索"，后者影响能不能演示"AI 帮你填条件"。

**向量服务。** 开发栈的 compose 里没有这个服务，要单独起一份：

```bash
docker compose -f 04_环境脚本/embedding.compose.yaml up -d
```

第一次会拉 `text-embeddings-inference` 镜像和 `BAAI/bge-small-zh-v1.5` 模型，几百 MB，国内可能慢。起完后 `http://127.0.0.1:18084/embed` 能返回 512 维向量。

镜像拉不动的话有两个退路：一是换有镜像源的环境，二是先不管它。没有向量服务时语义搜索会自动退回关键词搜索，接口照样返回 200，只是响应里 `degraded` 变成 `true`，汇报里那一屏就没了。

**接口地址。** 后端对这个变量有精确匹配，只认两个值：

```
http://embedding:80          （容器内互访时用）
http://127.0.0.1:18084       （本机开发时用）
```

写别的形式一律当作没配置。

**DeepSeek。** 在 `deploy/.env` 里加 `AI_ENABLED` 和 `DEEPSEEK_API_KEY` 会被启动脚本拒绝，因为 `scripts/Use-DevEnvironment.ps1` 只允许白名单里的键。正确做法是在当前终端先设环境变量，再启动：

```powershell
$env:AI_ENABLED='true'
$env:DEEPSEEK_API_KEY='sk-你的key'
$env:AI_EMBEDDING_URL='http://127.0.0.1:18084'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Start-Dev.ps1
```

`Start-Dev.ps1` 起的进程继承当前终端的环境变量，所以这三个值会带进后端。Linux 下同理，`export` 之后跑 `python3 scripts/dev.py api`。

三个变量都要在新终端重新设，脚本不会写回文件。

---

## 四、验证环境

```bash
python 04_环境脚本/check_env.py
```

全部"正常"就可以往下走。语义搜索那一项标"缺失"也能继续，只是演示效果打折。

向量服务单独查：

```bash
curl -s http://127.0.0.1:18084/embed \
  -H 'Content-Type: application/json' \
  -d '{"inputs":["自检"],"truncate":true}'
```

返回一个 512 个浮点数的数组就对了。

---

## 五、导入演示数据

在交付包根目录执行，不需要进源码目录：

```bash
python 02_演示数据/seed_demo.py
python 02_演示数据/seed_demo.py --base https://你的站点地址
```

脚本只依赖标准库。它会先打 `/health/ready`，连不上会直接说清楚。然后查板块和商品类别，注册两个账号，发两条帖子和四件商品。

重复执行是安全的：账号已存在就改成登录，帖子和商品按标题去重，不会造出两份。想只补第二件平板：

```bash
python 02_演示数据/seed_demo.py --only-g2
```

导入完跑一遍冒烟自检，确认关键点都在：

```bash
python 04_环境脚本/smoke.py
```

它会登录买家账号，检查板块、类别、商品、语义搜索有没有降级、提醒任务有几个。有一条不过就先别上台。

### 账号

| 角色 | 账号 | 密码 |
| --- | --- | --- |
| 买家 | `demo_buyer` | `DemoBuyer2026` |
| 卖家 | `demo_seller` | `DemoSeller2026` |

### 数据里各件东西的作用

四件商品是特意排的，每件挡一层条件：

| 编号 | 标题 | 价格 | 校区 | 挡的是什么 |
| --- | --- | --- | --- | --- |
| G1 | iPad 2021 学习平板 64G | 1800 | 沙河 | 唯一该出现的：预算、校区、手写笔三项全中 |
| G2 | 华为 MatePad 128G | 1600 | 沙河 | 更便宜、成色更好，用来演"新商品触发通知" |
| G3 | iPad Air 5 高配 256G | 2800 | 西土城 | 同时超预算和错校区 |
| G4 | 联想小新笔记本 | 2600 | 沙河 | 超预算，而且不是平板 |

AI 需求那句话固定是：`2000 元以内、沙河校区交易的二手平板，用来记笔记`

预期提取到类别=数码设备、预算=200000 分、校区=shahe、手写笔=支持，品牌和最低成色为 null。如果模型给出了品牌或成色，说明它多猜了，把那两项在表单里清掉再搜——这件事本身可以在汇报里讲。

---

## 六、演示时序

六步，和讲稿第八节对齐：

1. 买家输入上面那句话，点"理解需求"。条件填进表单，等确认。
2. 预算改成 1000，搜索。G1 被排除，列表空。
3. 预算改回 2000，再搜，存为提醒，周期 5 分钟。
4. 等第一轮检查跑完。命中 G1 和 G2 各一条站内通知——同一任务对同一件商品只提醒一次，这里正好能看出来。点进商品详情，两个窗口对发消息。
5. 买家试着编辑卖家的帖子，应被拒绝；卖家把 G1 标为已售，之后 G1 不再进入匹配。
6. 管理员打开一条待处理举报，看 AI 建议和它引用的原文；回提醒页把任务暂停。

如果想让第 4 步演成"新商品才触发"，改成这样：先 `--skip-goods` 只建账号和帖子，单独把 G1/G3/G4 建好，建完提醒之后再跑 `--only-g2`，下一轮就会因为新商品而通知。

上台前把遗留的提醒任务清掉或暂停，否则旧任务会在讲的时候突然弹通知。

---

## 七、跑验收脚本

源码里每个功能都配了独立的验收脚本，跑法是先停掉开发程序，再执行对应的 `Verify-*.ps1`：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Stop-Dev.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/Verify-Acceptance.ps1
```

单个模块的：

| 脚本 | 查什么 |
| --- | --- |
| `Verify-Accounts.ps1` | 注册登录、改密、头像、并发与重启 |
| `Verify-Forum.ps1` | 发帖编辑、上传、权限、故障与重启 |
| `Verify-Goods.ps1` | 金额、状态流转、搜索、并发 |
| `Verify-Chat.ps1` | WebSocket、去重补读、未读通知 |
| `Verify-Reminders.ps1` | 订阅全量增量、去重、暂停恢复、封禁、重启 |
| `Verify-Admin.ps1` | 四类举报、公告、板块、审计、联动 |
| `Verify-Pagination.ps1` | 45 条帖子的分页与跳页 |
| `Verify-Dev.ps1` | 格式检查、Rust 测试、构建、真实运行 |

AI 那一块没有对应的 `.ps1`，只有一个 Python 入口，跑之前要先起向量服务：

```bash
python scripts/verify_ai48.py
```

这些脚本会建自己的临时数据库，跑完删掉，不碰你的演示数据。浏览器相关的部分默认用本机 Edge；没装 Edge 就在 `apps/web` 下 `npx playwright install chromium`，然后设 `$env:PLAYWRIGHT_CHANNEL='bundled'`。

`Verify-Acceptance.ps1` 是总的那一个，会构建一次然后跑工程、账户、论坛、商品、聊天和跨模块全流程，时间最长。

---

## 八、可能踩到的地方

按出现频率排：

1. **Node 版本不对**。`npm ci` 报 `engine` 错误就是它。`>=24 <25`，25 也不行。
2. **写接口 403**。`Origin` 和 `WEB_ORIGIN` 不一致。导入脚本的 `--base` 必须和站点地址完全一样，包括 `localhost` 和 `127.0.0.1` 的区别——这两个在浏览器和脚本眼里不是同一个源。
3. **语义搜索降级**。`AI_EMBEDDING_URL` 不在那两个合法值里，或者向量服务没起。响应里 `degraded: true` 就是它。
4. **AI 填条件不出结果**。`AI_ENABLED` 没设成 `true`，或者 key 为空。接口会返回"未配置"，前端退化成手动填条件。
5. **商品发不出去**。每件商品必须 1 到 6 张图片，没图直接拒绝。价格按分存整数，1800 元写 `180000`。
6. **端口被占**。MySQL `23307`、Redis `26380`、后端 `8080`、前端 `3000`。`Start-Dev.ps1` 会先探端口，占了直接报错，不会静默换端口。
7. **改了 Rust 没重启**。后端不是热更新，改完要停再起。
8. **`.local/dev-processes.json` 残留**。上次没正常停就再启动，脚本会拒绝并让你先跑 `Stop-Dev.ps1`。

---

## 九、给 Agent 的任务模板

如果要让 Agent 自己干活，把下面这段连同包路径一起给它：

> 交付包在 `邮智汇_交付包`。目标：在本机把这套系统跑起来并导入演示数据。
>
> 1. 先跑 `python 04_环境脚本/check_env.py`，把缺失项列出来报给我，不要自己装 Docker、也不要改系统设置。
> 2. 依赖齐了之后，在 `01_源码/byr_program-main` 里按 `docs/engineering/README.md` 的 Windows 段落执行 `scripts/Prepare-Dev.ps1`，失败就把报错原文给我。
> 3. 建管理员用 `scripts/Init-Admin.ps1`，账号密码我提供。
> 4. 起服务用 `scripts/Start-Dev.ps1`，确认 `http://localhost:3000/dev-check` 能保存并刷新读取。
> 5. 导入数据：`python 02_演示数据/seed_demo.py`，然后 `python 04_环境脚本/smoke.py`。
> 6. 每一步结果告诉我，别一次跑完。遇到需要删除文件、改系统配置、装系统级软件的情况先问我。

几个硬约束也一并交代给它：不要改 `deploy/.env` 里的键名（启动脚本有白名单）；不要用 `127.0.0.1` 和 `localhost` 混着填地址；不要把 `DEEPSEEK_API_KEY` 写进任何提交进仓库的文件。

---

## 十、版本与已知边界

源码对应 `final-20261105-01` 之后的当前工作区状态，README 里记的最近一次部署是 2026-11-05。

已知没做的：社区内容发现首页、求助帖的"已解决"状态、相似帖子提示、组队招募、板块自治。商品提醒按硬条件匹配，用途只保存和展示，不参与排序。通知只有站内，没有短信邮件。

GitHub 的自动检查配置在 `.github/workflows/engineering.yml`，覆盖到 4.6 之前的验收，没有远端运行记录，4.8 到 4.12 的专项脚本没接进去。

压测数据来自 1.5 CPU 的隔离栈，不是生产入口，别当成容量承诺。
