# 邮智汇 · 无人值守内容安全与自动查杀

本目录为“邮智汇”内容安全升级（发布前同步拦截、发布后 AI 异步自动查杀、高频刷屏风控）的工作区，**核心功能已实现并合入正式后端与数据库迁移**。

## 现已落地的模块

- **数据库迁移**：[0008_auto_moderation.sql](../migrations/0008_auto_moderation.sql)（新增 `content_moderation_jobs` 审核任务表）
- **同步拦截与防刷屏**：[moderation.rs](../services/api/src/moderation.rs)
  - 内置 `AhoCorasick` 多模式匹配引擎，编译嵌入并加载 `wordlists/high_risk.txt` 与 `wordlists/spam_ads.txt`；
  - 接入发帖、改帖、评论、商品发布/编辑、私聊发送与账号资料修改；
  - 结合 Redis 实现短时重复内容指纹拦截与新号分级发帖冷却。
- **异步 AI 自动查杀 Worker**：[moderation_worker.rs](../services/api/src/moderation_worker.rs)
  - 后台轮询 `content_moderation_jobs` 调用 DeepSeek 判定（`safe` / `suspect` / `violation`）；
  - 高置信度违规自动隐藏/限制并写入审计日志与站内通知，疑似边界内容自动推入 `/admin/reports` 待人工复核。

## 一、总体架构（三道防线）

```text
用户提交（发帖 / 评论 / 商品 / 私聊 / 昵称）
   │
   ▼
[1. 同步敏感词与格式校验] ── 命中高危词 ──▶ 直接拒绝入库（400 VALIDATION_FAILED）
   │
   ▼ 通过并写入 MySQL
[2. Redis 防刷屏与频率校验] ── 重复/高频 ──▶ 限流拦截（429 RATE_LIMITED）
   │
   ▼ 正常返回前端成功，异步入队
[3. 后台 AI 异步风控 Worker]（复用 AiService / DeepSeek）
   ├─ 明确违规（violation，confidence >= 90）──▶ 自动隐藏/限流 + 写审计日志 + 站内通知作者
   ├─ 疑似边界（suspect，60 <= confidence < 90）──▶ 自动生成待审记录进入 /admin/reports
   └─ 安全（safe）──▶ 保持公开状态
```

---

## 二、分阶段落地方案

### 阶段一：发布前同步拦截（纯本地、零外部 API 成本）

- **目标**：对高危违禁词、辱骂、外部引流广告做到提交即拦截。
- **拟新增模块**：`services/api/src/moderation.rs`
- **核心逻辑**：
  1. 启动时从 `wordlists/` 加载词库到内存，构建多模式匹配结构；
  2. 匹配前执行文本归一化（去除穿插空格、零宽字符、常见分隔符及全半角转换）；
  3. 在以下写入入口前置校验：
     - `services/api/src/forum.rs`（发帖、改帖、发表评论）
     - `services/api/src/goods.rs`（发布商品、编辑商品）
     - `services/api/src/accounts/`（注册、修改昵称与个人简介）
     - `services/api/src/chat/`（发送私聊文字消息）
  4. 命中高危规则时直接返回 `400`，不写入数据库。

### 阶段二：发布后 AI 异步自动查杀（复用现有 `ai_service.rs`）

- **目标**：识别谐音、隐喻、擦边等关键词无法覆盖的违规内容，高确定性违规由系统自动处置，边界内容交由人工复核。
- **核心逻辑**：
  1. 内容写入成功后，不阻塞用户请求，由后台 Worker（参考 `services/api/src/report_ai_worker.rs` 的扫描与租约机制）异步拉取待检内容；
  2. 调用 `AiService::complete_json`（DeepSeek），要求返回严格 JSON：
     ```json
     {
       "risk": "safe | suspect | violation",
       "confidence": 0,
       "category": "违规类型说明",
       "reason": "简短判定依据"
     }
     ```
  3. **分级处置**：
     - `risk == "violation"` 且 `confidence >= 90`：
       - 自动将帖子设为 `visibility = 'hidden'` 或将商品设为 `moderation = 'restricted'`（搜索、推荐与商品提醒同步失效）；
       - 写入 `audit_logs`（标注系统自动处置与判定依据）；
       - 向作者发送站内通知告知原因（支持管理员在后台复核恢复）。
     - `risk == "suspect"` 或 `60 <= confidence < 90`：
       - 自动创建一条待处理举报记录推送至 `/admin/reports`，由管理员结合 AI 依据最终裁决。
     - `risk == "safe"`：标记已检并放行。
  4. **降级与预算保护**：沿用 `AI_ENABLED` 与 `consume_budget` 每日配额限制；服务未配置或超时时跳过自动查杀，不影响正常发布。

### 阶段三：防刷屏与高频风控（复用现有 Redis）

- **目标**：拦截短时间重复刷屏与新账号批量灌水。
- **核心逻辑**：
  1. **重复内容去重**：基于 `user_id + 内容哈希` 在 Redis 记录短时指纹（如 TTL 300 秒），短时间内重复发送完全相同内容直接拒绝；
  2. **新号分级限流**：按账号注册时长区分发帖与评论冷却时间，超出频率返回 `429`。

---

## 三、目录规划（后续扩展预留）

```text
auto-moderation/
├─ README.md            本方案说明与落地模块索引
└─ wordlists/           敏感词与规则词库目录（high_risk.txt、spam_ads.txt）
```
