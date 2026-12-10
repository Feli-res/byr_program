# 图片加载慢优化工作区（方案一 + 方案二）

本目录为“帖子与商品图片加载慢问题”优化模块的工作区，对应 [图片加载慢问题与优化方案](../docs/final/图片加载慢问题与优化方案.md) 中的**方案一**与**方案二**。

## 方案一：前端上传前自动压缩与尺寸限制

- **核心模块**：
  - `apps/web/lib/image-compress.mjs`：提供纯函数计算（等比缩放尺寸、目标文件名后缀重写）及浏览器 `<canvas>` 压缩实现 `compressImageForUpload(file, purpose)`。
  - `apps/web/lib/upload.js`：在 `uploadFile` 调用 `POST /api/v1/files` 之前自动对图片执行压缩处理。
- **处理规则**：
  1. 仅处理 `purpose !== 'post_pdf'` 且类型为 `image/jpeg`、`image/png`、`image/webp` 的图片文件；PDF 及非目标格式原样透传。
  2. 长边超过 `1600px` 时按原比例等比缩放至长边 `1600px` 以内。
  3. 使用 `<canvas>` 优先编码为 `image/webp`（质量 `0.82`），若浏览器不支持 `WebP` 导出则回退 `image/jpeg`（质量 `0.82`），并同步更新 `File` 对象的扩展名与 MIME 类型，以通过后端严格的文件头与扩展名一致性校验。
  4. 若原图尺寸未超过后端硬限制（`4096px`）且压缩后体积反而变大或未减小，则保留原图；若解码失败也安全回退原图，交由后端校验提示。

## 方案二：后端文件接口增加 `ETag` 304 协商缓存

- **核心模块**：
  - `services/api/src/accounts/files.rs`：新增 `FileContent`（`Body` / `NotModified`）与 `etag_matches` 辅助函数，在权限与可见性校验通过后生成强 `ETag`（`"file-{id}"`），比对请求头 `If-None-Match`，命中时跳过磁盘读取并直接返回 `NotModified`。
  - `services/api/src/accounts/mod.rs`：扩展 `Reply` 支持 `NotModified`，在响应头返回 `ETag` 与 `Cache-Control: private, no-cache`，命中协商缓存时返回 `304 Not Modified`（零字节正文）。
- **安全性保证**：
  - `If-None-Match` 校验严格置于权限、可见性与删除状态检查之后，确保已删除/隐藏帖子或下架商品附件仍返回 `404`。
  - 保留 `Cache-Control: private, no-cache`，防止共享代理或跨用户缓存越权泄漏。

## 验证方式

- 前端单元测试：`node --test tests/unit/image-compress.test.mjs`（位于 `apps/web`）
- 前端构建验证：`npm run build`（位于 `apps/web`）
- 后端单元/编译与线上验证：通过服务端容器构建并验证 `ETag` 与 `304 Not Modified` 响应头及行为。
