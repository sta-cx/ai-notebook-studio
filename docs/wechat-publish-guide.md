# 微信公众号发布功能使用指南

## 功能概述

已实现从 AI Notebook Studio 直接发布文章到微信公众号草稿箱的完整功能。核心发布逻辑为 TypeScript；如需在发布前将 Markdown 转为微信公众号内联样式 HTML，需要额外配置本地 formatter 脚本。

## 功能特性

✅ **一键发布**：文章详情页点击「发布到公众号」按钮，自动推送到草稿箱  
✅ **图片自动上传**：自动上传封面图和正文图片到微信 CDN  
✅ **可配置排版器**：通过 `WECHAT_FORMATTER_SCRIPT` 或 Settings 中的 `format_script_path` 指定本地 formatter 脚本
✅ **失败重试**：图片上传失败自动重试 3 次，递增等待  
✅ **Token 缓存**：Access Token 缓存 2 小时，避免频繁请求  
✅ **配置管理**：Settings 页面可视化配置 AppID/AppSecret/作者名  
✅ **发布历史**：记录每次发布结果（成功/失败/错误信息）  
✅ **事实门禁**：缺少当前版本审校、报告过期或仍有未处理风险时阻止发布

---

## 使用步骤

### 1. 配置微信公众号（首次使用）

1. 访问 **Settings 页面**（http://localhost:3000/settings）
2. 找到「**微信公众号发布**」卡片
3. 填写配置：
   - **AppID**：在公众号后台「开发 - 基本配置」获取
   - **AppSecret**：开发者密码（首次填写或修改时输入，留空表示不改）
   - **作者名**：显示在文章底部，如「学习AI笔记本」
4. 点击「保存」

如需 Markdown 自动排版，请同时配置本地 formatter 脚本路径。可在 `.env.local` 设置：

```bash
WECHAT_FORMATTER_SCRIPT=/absolute/path/to/format.py
```

**注意事项**：
- AppID/AppSecret 明文存储在 `app_config` 表，UI 仅显示后 4 位
- 需确保服务器 IP 在公众号后台的「IP 白名单」中
- 配置保存后立即生效，无需重启

---

### 2. 发布文章到草稿箱

1. 在 **Articles 页面**（http://localhost:3000/articles）点击文章进入详情
2. 确保文章已保存（无「● 未保存」标记）
3. 在「文章事实审校」中处理所有阻断项；人工放行必须填写判断依据
4. 点击「发布」按钮并确认预检结果
5. 等待发布完成（约 5-30 秒，取决于图片数量）
6. 在公众号后台「草稿箱」中查看并发布

**发布流程**：
```
文章详情页 → 事实审校 → 发布预检 → 上传封面与正文图片 → 推送草稿箱
```

**发布要求**：
- 标题长度 ≤64 字符（建议 ≤30 字符）
- 必须有封面图（优先级：手动指定 > `cover_suggestion` > 正文第一张图）
- 内容为 HTML 富文本（支持微信公众号的 HTML 子集）
- 当前标题与正文必须有有效事实审校；编辑正文后需重新运行

---

## 技术架构

### 数据库扩展

```sql
-- article 表新增字段
ALTER TABLE article ADD COLUMN publish_status VARCHAR(20);
ALTER TABLE article ADD COLUMN wechat_media_id VARCHAR(64);
ALTER TABLE article ADD COLUMN wechat_draft_url TEXT;
ALTER TABLE article ADD COLUMN published_at TIMESTAMP;

-- 发布配置表
CREATE TABLE publish_config (
  id SERIAL PRIMARY KEY,
  platform VARCHAR(20) NOT NULL UNIQUE,
  app_id VARCHAR(64),
  app_secret VARCHAR(128),
  author VARCHAR(50),
  enabled BOOLEAN DEFAULT TRUE
);

-- 发布历史表
CREATE TABLE publish_history (
  id BIGSERIAL PRIMARY KEY,
  article_id BIGINT NOT NULL REFERENCES article(id) ON DELETE CASCADE,
  platform VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,
  media_id VARCHAR(64),
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

迁移文件：`scripts/migrate-wechat-publish.sql`（已执行）

---

### 核心模块

#### 1. **WechatPublisher 类**（`lib/publish/wechat.ts`）

核心发布逻辑，参考 Python `publish.py` 完整实现：

```typescript
class WechatPublisher {
  async getAccessToken(): Promise<string>           // 获取 token（2小时缓存）
  async uploadCoverImage(url: string): Promise<string>  // 上传封面图（永久素材）
  async uploadContentImage(url: string): Promise<string> // 上传正文图片（临时素材）
  async replaceImagesInHtml(html: string): Promise<{...}> // 替换所有图片为微信 CDN
  async pushToDraft(options: {...}): Promise<string>     // 推送草稿箱
  async publish(options: PublishOptions): Promise<PublishResult> // 主入口
}
```

#### 2. **API 路由**（`app/api/publish/wechat/route.ts`）

```http
POST /api/publish/wechat
Body: { articleId: number; coverImageUrl?: string; }
Response: { data: { mediaId: string; imageStats: {...} } | null; error?: string; }
```

#### 3. **前端集成**（`components/article-editor.tsx`）

- 「📤 发布到公众号」按钮
- 发布进度提示
- 自动打开微信公众平台

#### 4. **Settings 配置**（`app/settings/page.tsx`）

- 微信公众号配置卡片
- AppID/AppSecret 脱敏显示
- 保存后立即热生效

---

## 故障排查

### 1. **发布失败：`获取 access_token 失败 (errcode=40164)`**

**原因**：服务器 IP 不在公众号白名单中  
**解决**：
1. 访问公众号后台「开发 - 基本配置」
2. 将服务器 IP 添加到「IP 白名单」
3. 重新发布

---

### 2. **发布失败：`AppSecret 无效`**

**原因**：AppSecret 配置错误  
**解决**：
1. 访问公众号后台「开发 - 基本配置」
2. 重置 AppSecret（或确认现有值）
3. 在 Settings 页面重新保存

---

### 3. **所有图片上传失败**

**可能原因**：
- 图片 URL 无法访问（403/404）
- 图片格式不支持（WebP 需转换）
- 图片过大（>2MB）
- 网络超时

**解决**：
1. 检查图片 URL 是否可访问
2. 确保图片格式为 JPG/PNG/GIF
3. 压缩过大图片
4. 重新发布

---

### 4. **部分图片上传失败**

**行为**：发布成功，但部分图片显示空白  
**解决**：查看控制台日志，手动上传失败图片后在草稿箱编辑

---

## API 限制

| 限制项 | 限额 |
|--------|------|
| Access Token 有效期 | 2 小时 |
| 每日 API 调用次数 | 2000 次/天（公众号类型而异） |
| 图片大小限制 | 2MB |
| 标题长度 | 64 字符 |
| 草稿箱容量 | 100 篇 |

---

## 未来扩展

### 后续规划（版本待定，勿与 PRD 的 V0.3 多平台改写混淆）

- [ ] 定时发布（指定发布时间）
- [ ] 多账号管理（切换不同公众号）
- [ ] 发布队列（批量发布）
- [ ] 发布统计（阅读量/点赞数）
- [ ] 草稿编辑（回填修改）
- [ ] 小红书/知乎/掘金发布

---

## 参考资源

- [微信公众平台技术文档](https://developers.weixin.qq.com/doc/offiaccount/Getting_Started/Overview.html)
- [草稿箱 API](https://developers.weixin.qq.com/doc/offiaccount/Draft_Box/Add_draft.html)
- [素材管理 API](https://developers.weixin.qq.com/doc/offiaccount/Asset_Management/New_temporary_materials.html)

---

## 快速命令

```bash
# 数据库迁移
docker exec -i ai-notebook-pg psql -U postgres -d ai_notebook < scripts/migrate-wechat-publish.sql

# 启动开发服务器
npm run dev

# 生产构建
npm run build

# 测试发布 API（需先配置微信）
curl -X POST http://localhost:3000/api/publish/wechat \
  -H "Content-Type: application/json" \
  -d '{"articleId": 1}'
```
