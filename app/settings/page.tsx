'use client';

import { useCallback, useEffect, useState } from 'react';
import type { RssSourceRow } from '@/lib/db/types';
import { apiGet, apiPost, apiPut, apiPatch, apiDelete, ApiClientError } from '@/lib/client/api';
import type { ConfigValueSource, FormatterScriptSource } from '@/lib/publish/config';
import { formatterSourceLabel } from '@/lib/publish/preflightDisplay';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

interface SettingsView {
  ai: { baseUrl: string; model: string; apiKeyMasked: string | null; authMasked: string | null };
  cron: { schedule: string; valid: boolean };
  image: { endpoint: string; model: string; apiKeyMasked: string | null; configured: boolean };
  publish: { formatScriptPath: string; formatScriptPathSource: ConfigValueSource };
  wechat?: { appId: string; appSecretMasked: string | null; author: string; enabled: boolean };
}

interface FormatterTestResponse {
  ok: boolean;
  message: string;
  scriptPath: string;
  source: FormatterScriptSource;
}

const CRON_PRESETS = [
  { label: '每天 8 点', value: '0 8 * * *' },
  { label: '每 30 分钟', value: '*/30 * * * *' },
  { label: '每小时', value: '0 * * * *' },
];

export default function SettingsPage() {
  const [rss, setRss] = useState<RssSourceRow[]>([]);
  const [view, setView] = useState<SettingsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // RSS 新增对话框
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [rssSaving, setRssSaving] = useState(false);

  // AI 表单（脱敏占位；留空=不改）
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiAuthToken, setAiAuthToken] = useState('');
  const [aiSaving, setAiSaving] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  // cron
  const [cronSchedule, setCronSchedule] = useState('');
  const [cronSaving, setCronSaving] = useState(false);

  // 微信公众号
  const [wechatAppId, setWechatAppId] = useState('');
  const [wechatAppSecret, setWechatAppSecret] = useState('');
  const [wechatAuthor, setWechatAuthor] = useState('');
  const [formatScriptPath, setFormatScriptPath] = useState('');
  const [wechatSaving, setWechatSaving] = useState(false);
  const [formatterResetting, setFormatterResetting] = useState(false);
  const [formatterTesting, setFormatterTesting] = useState(false);
  const [formatterTestResult, setFormatterTestResult] = useState<string | null>(null);

  // 生图模型（封面生成；脱敏占位，key 留空=不改）
  const [imgEndpoint, setImgEndpoint] = useState('');
  const [imgModel, setImgModel] = useState('');
  const [imgApiKey, setImgApiKey] = useState('');
  const [imgSaving, setImgSaving] = useState(false);
  const [imgTesting, setImgTesting] = useState(false);
  const [imgTestResult, setImgTestResult] = useState<string | null>(null);
  const [imgTestDataUrl, setImgTestDataUrl] = useState<string | null>(null);
  const [imgTestPrompt, setImgTestPrompt] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rssData, viewData] = await Promise.all([
        apiGet<RssSourceRow[]>('/api/rss-sources'),
        apiGet<SettingsView>('/api/settings'),
      ]);
      setRss(rssData);
      setView(viewData);
      setAiBaseUrl(viewData.ai.baseUrl);
      setAiModel(viewData.ai.model);
      setAiApiKey('');
      setAiAuthToken('');
      setCronSchedule(viewData.cron.schedule);
      setWechatAppId(viewData.wechat?.appId || '');
      setWechatAppSecret('');
      setWechatAuthor(viewData.wechat?.author || '');
      setFormatScriptPath(viewData.publish.formatScriptPath);
      setImgEndpoint(viewData.image.endpoint);
      setImgModel(viewData.image.model);
      setImgApiKey('');
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (loading || !window.location.hash) return;
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(targetId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  const toggleRss = async (src: RssSourceRow) => {
    const prev = rss;
    setRss(rss.map((r) => (r.id === src.id ? { ...r, enabled: !r.enabled } : r)));
    setError(null);
    try {
      await apiPatch(`/api/rss-sources/${src.id}`, { enabled: !src.enabled });
    } catch (e) {
      setRss(prev); // 失败回滚
      setError(e instanceof ApiClientError ? e.message : '更新失败');
    }
  };

  const removeRss = async (src: RssSourceRow) => {
    if (!window.confirm(`删除 RSS 源「${src.name}」？`)) return;
    setError(null);
    try {
      await apiDelete(`/api/rss-sources/${src.id}`);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '删除失败');
    }
  };

  const createRss = async () => {
    if (!newName.trim() || !newUrl.trim()) return;
    setRssSaving(true);
    setError(null);
    try {
      await apiPost('/api/rss-sources', { name: newName.trim(), url: newUrl.trim() });
      setCreating(false);
      setNewName('');
      setNewUrl('');
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '新增失败');
    } finally {
      setRssSaving(false);
    }
  };

  const saveAi = async () => {
    setAiSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, string> = {};
      if (aiBaseUrl !== (view?.ai.baseUrl ?? '')) body.ai_base_url = aiBaseUrl;
      if (aiModel !== (view?.ai.model ?? '')) body.ai_model = aiModel;
      if (aiApiKey !== '') body.ai_api_key = aiApiKey;
      if (aiAuthToken !== '') body.ai_auth_token = aiAuthToken;
      if (Object.keys(body).length) {
        const updated = await apiPut<SettingsView>('/api/settings', body);
        setView(updated);
        setAiApiKey('');
        setAiAuthToken('');
        setNotice('AI 配置已保存，新配置立即生效。');
      } else {
        setNotice('无变更。');
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setAiSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult('测试中…');
    setError(null);
    try {
      const r = await apiPost<{ ok: boolean; message: string }>('/api/settings/test', {});
      setTestResult(r.ok ? `✓ ${r.message}` : `✗ ${r.message}`);
    } catch (e) {
      setTestResult(`✗ ${e instanceof ApiClientError ? e.message : '测试失败'}`);
    } finally {
      setTesting(false);
    }
  };

  const saveCron = async () => {
    setCronSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiPut<SettingsView>('/api/settings', { cron_schedule: cronSchedule });
      setView(updated);
      setNotice('cron 计划已保存。需重启 cron 进程生效：npm run cron');
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setCronSaving(false);
    }
  };

  const saveWechat = async () => {
    setWechatSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, string> = {};
      const nextFormatScriptPath = formatScriptPath.trim();
      if (wechatAppId !== (view?.wechat?.appId ?? '')) body.wechat_app_id = wechatAppId;
      if (wechatAppSecret !== '') body.wechat_app_secret = wechatAppSecret;
      if (wechatAuthor !== (view?.wechat?.author ?? '')) body.wechat_author = wechatAuthor;
      if (nextFormatScriptPath && nextFormatScriptPath !== (view?.publish.formatScriptPath ?? '')) {
        body.format_script_path = nextFormatScriptPath;
      }
      if (Object.keys(body).length) {
        const updated = await apiPut<SettingsView>('/api/settings', body);
        setView(updated);
        setWechatAppSecret('');
        setFormatScriptPath(updated.publish.formatScriptPath);
        setNotice('微信公众号配置已保存，可立即使用。');
      } else {
        setNotice('无变更。');
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setWechatSaving(false);
    }
  };

  const runFormatterTest = async () => {
    setFormatterTesting(true);
    setFormatterTestResult('测试中…');
    setError(null);
    try {
      const result = await apiPost<FormatterTestResponse>('/api/settings/test-formatter', {
        scriptPath: formatScriptPath.trim(),
      });
      const prefix = result.ok ? '✓' : '✗';
      setFormatterTestResult(
        `${prefix} ${result.message}（${formatterSourceLabel(result.source)}：${result.scriptPath || '未解析'}）`,
      );
    } catch (e) {
      setFormatterTestResult(`✗ ${e instanceof ApiClientError ? e.message : '测试失败'}`);
    } finally {
      setFormatterTesting(false);
    }
  };

  const resetFormatterPath = async () => {
    if (view?.publish.formatScriptPathSource !== 'app_config') return;
    setFormatterResetting(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiPut<SettingsView>('/api/settings', {
        format_script_path: null,
      });
      setView(updated);
      setFormatScriptPath(updated.publish.formatScriptPath);
      setFormatterTestResult(null);
      setNotice('已移除 Settings 路径覆盖，当前使用环境变量或默认路径。');
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '恢复失败');
    } finally {
      setFormatterResetting(false);
    }
  };

  const saveImage = async () => {
    setImgSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, string> = {};
      if (imgEndpoint !== (view?.image.endpoint ?? '')) body.gpt_image_endpoint = imgEndpoint;
      if (imgModel !== (view?.image.model ?? '')) body.gpt_image_model = imgModel;
      if (imgApiKey !== '') body.gpt_image_api_key = imgApiKey;
      if (Object.keys(body).length) {
        const updated = await apiPut<SettingsView>('/api/settings', body);
        setView(updated);
        setImgApiKey('');
        setNotice('生图配置已保存，立即生效（发布与测试都实时读取最新配置）。');
      } else {
        setNotice('无变更。');
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '保存失败');
    } finally {
      setImgSaving(false);
    }
  };

  const runImageTest = async () => {
    setImgTesting(true);
    setImgTestResult('生成中…（约 10-60s，请耐心等待）');
    setImgTestDataUrl(null);
    setError(null);
    try {
      // 测试页面当前表单值（未保存也生效）；key 留空则后端回退已保存/env key
      const r = await apiPost<{ ok: boolean; message: string; dataUrl?: string }>(
        '/api/settings/test-image',
        {
          ...(imgTestPrompt.trim() ? { prompt: imgTestPrompt.trim() } : {}),
          ...(imgEndpoint.trim() ? { endpoint: imgEndpoint.trim() } : {}),
          ...(imgModel.trim() ? { model: imgModel.trim() } : {}),
          ...(imgApiKey.trim() ? { apiKey: imgApiKey.trim() } : {}),
        },
      );
      setImgTestResult(r.ok ? `✓ ${r.message}` : `✗ ${r.message}`);
      setImgTestDataUrl(r.dataUrl ?? null);
    } catch (e) {
      setImgTestResult(`✗ ${e instanceof ApiClientError ? e.message : '测试失败'}`);
    } finally {
      setImgTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">设置</h1>
        <p className="mt-1 text-sm text-muted-foreground">RSS 源 · AI 网关与凭证 · 采集定时 · 公众号发布 · 生图模型</p>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">{notice}</p>
      )}

      {loading && !view ? (
        <p className="text-sm text-muted-foreground">加载中…</p>
      ) : (
        <>
          {/* ① RSS 源 */}
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>RSS 源（{rss.length}）</CardTitle>
              <Button size="sm" onClick={() => setCreating(true)}>新增源</Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {rss.length === 0 ? (
                <p className="text-sm text-muted-foreground">暂无 RSS 源。</p>
              ) : (
                rss.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 rounded-md border p-2">
                    <Switch checked={s.enabled} onCheckedChange={() => toggleRss(s)} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{s.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{s.url}</p>
                    </div>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => removeRss(s)}>
                      删除
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* ② AI 配置 */}
          <Card>
            <CardHeader>
              <CardTitle>AI 网关与凭证</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                优先级：此处配置 &gt; .env.local &gt; 进程环境变量。key 明文存储但仅显示后 4 位；输入框留空表示不修改。
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="ai-base">Base URL（网关地址）</Label>
                <Input
                  id="ai-base"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder="如 https://open.bigmodel.cn/api/anthropic"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-model">模型 ID</Label>
                <Input
                  id="ai-model"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder="如 glm-4 / claude-opus-4-8"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-key">API Key（x-api-key，优先）</Label>
                <Input
                  id="ai-key"
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                  placeholder={view?.ai.apiKeyMasked ? `当前 ${view.ai.apiKeyMasked}，留空不改` : '未设置'}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-token">Auth Token（Bearer，网关用）</Label>
                <Input
                  id="ai-token"
                  value={aiAuthToken}
                  onChange={(e) => setAiAuthToken(e.target.value)}
                  placeholder={view?.ai.authMasked ? `当前 ${view.ai.authMasked}，留空不改` : '未设置'}
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Button onClick={saveAi} disabled={aiSaving}>
                  {aiSaving ? '保存中…' : '保存'}
                </Button>
                <Button variant="outline" onClick={runTest} disabled={testing}>
                  {testing ? '测试中…' : '测试连接'}
                </Button>
                {testResult && <span className="text-sm">{testResult}</span>}
              </div>
            </CardContent>
          </Card>

          {/* ③ cron 计划 */}
          <Card>
            <CardHeader>
              <CardTitle>采集定时</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                ⚠ 修改后需重启 cron 进程生效：<code className="font-mono">npm run cron</code>
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="cron">cron 表达式{view && !view.cron.valid && view.cron.schedule && (
                  <span className="ml-2 text-destructive">（当前表达式非法）</span>
                )}</Label>
                <Input
                  id="cron"
                  value={cronSchedule}
                  onChange={(e) => setCronSchedule(e.target.value)}
                  placeholder="0 8 * * *"
                  className="font-mono"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {CRON_PRESETS.map((p) => (
                  <Button key={p.value} variant="outline" size="sm" onClick={() => setCronSchedule(p.value)}>
                    {p.label}
                  </Button>
                ))}
              </div>
              <Button onClick={saveCron} disabled={cronSaving}>
                {cronSaving ? '保存中…' : '保存'}
              </Button>
            </CardContent>
          </Card>

          {/* ④ 微信公众号 */}
          <Card>
            <CardHeader>
              <CardTitle>微信公众号发布</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                配置后可在文章页面直接发布到草稿箱。AppID/AppSecret 在公众号后台「开发 - 基本配置」获取。
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="wx-appid">AppID</Label>
                <Input
                  id="wx-appid"
                  value={wechatAppId}
                  onChange={(e) => setWechatAppId(e.target.value)}
                  placeholder="如 wx1234567890abcdef"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wx-secret">AppSecret（开发者密码）</Label>
                <Input
                  id="wx-secret"
                  type="password"
                  value={wechatAppSecret}
                  onChange={(e) => setWechatAppSecret(e.target.value)}
                  placeholder={view?.wechat?.appSecretMasked ? `当前 ${view.wechat.appSecretMasked}，留空不改` : '未设置'}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wx-author">作者名（显示在文章底部）</Label>
                <Input
                  id="wx-author"
                  value={wechatAuthor}
                  onChange={(e) => setWechatAuthor(e.target.value)}
                  placeholder="如 学习AI笔记本"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wx-format-script">Markdown 排版脚本路径</Label>
                <Input
                  id="wx-format-script"
                  value={formatScriptPath}
                  onChange={(e) => setFormatScriptPath(e.target.value)}
                  placeholder="如 ~/.claude/skills/xiaohu-wechat-format/scripts/format.py"
                  className="font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  当前来源：{view ? formatterSourceLabel(view.publish.formatScriptPathSource) : '读取中'}。
                  脚本保留在本地，不随项目提交；留空不会覆盖现有有效路径，如需回落请使用恢复按钮。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={saveWechat}
                  disabled={wechatSaving || formatterResetting || formatterTesting}
                >
                  {wechatSaving ? '保存中…' : '保存'}
                </Button>
                <Button
                  variant="outline"
                  onClick={runFormatterTest}
                  disabled={formatterTesting || formatterResetting || wechatSaving}
                >
                  {formatterTesting ? '测试中…' : '测试排版器'}
                </Button>
                <Button
                  variant="outline"
                  onClick={resetFormatterPath}
                  disabled={
                    formatterResetting ||
                    wechatSaving ||
                    formatterTesting ||
                    view?.publish.formatScriptPathSource !== 'app_config'
                  }
                >
                  {formatterResetting ? '恢复中…' : '恢复环境/默认路径'}
                </Button>
                {formatterTestResult && (
                  <span className="min-w-0 break-all text-sm">{formatterTestResult}</span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* ⑤ 生图模型（封面生成） */}
          <Card>
            <CardHeader>
              <CardTitle>生图模型（封面生成）</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                发布公众号时自动生成封面用。OpenAI 兼容 images 接口，可在此切换
                endpoint/key/模型。「测试生图」使用页面当前填写的值（无需先保存）；
                真正发布仍用已保存配置。优先级：此处已保存配置 &gt; .env.local。
                key 仅显示后 4 位；留空表示不修改已保存 key。
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="img-endpoint">Endpoint（images/generations 完整地址）</Label>
                <Input
                  id="img-endpoint"
                  value={imgEndpoint}
                  onChange={(e) => setImgEndpoint(e.target.value)}
                  placeholder="默认 https://api.openai.com/v1/images/generations"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="img-model">模型 ID</Label>
                <Input
                  id="img-model"
                  value={imgModel}
                  onChange={(e) => setImgModel(e.target.value)}
                  placeholder="默认 gpt-image-2"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="img-key">API Key（Bearer）</Label>
                <Input
                  id="img-key"
                  type="password"
                  value={imgApiKey}
                  onChange={(e) => setImgApiKey(e.target.value)}
                  placeholder={view?.image.apiKeyMasked ? `当前 ${view.image.apiKeyMasked}，留空不改` : '未设置（当前走 .env.local）'}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="img-test-prompt">测试 prompt（可选，留空用默认）</Label>
                <Input
                  id="img-test-prompt"
                  value={imgTestPrompt}
                  onChange={(e) => setImgTestPrompt(e.target.value)}
                  placeholder="如：橙色小猫读报纸，扁平插画"
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Button onClick={saveImage} disabled={imgSaving}>
                  {imgSaving ? '保存中…' : '保存'}
                </Button>
                <Button variant="outline" onClick={runImageTest} disabled={imgTesting}>
                  {imgTesting ? '生成中…' : '测试生图'}
                </Button>
                {imgTestResult && <span className="text-sm">{imgTestResult}</span>}
              </div>
              {imgTestDataUrl && (
                <div className="space-y-1.5 pt-1">
                  <Label>测试效果（1:1 · medium 质量，实际封面为 16:9 · high）</Label>
                  {/* data URL 预览，不适用 next/image */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imgTestDataUrl}
                    alt="生图测试效果"
                    className="max-w-xs rounded-md border"
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={creating} onOpenChange={(o) => { if (!o) setCreating(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新增 RSS 源</DialogTitle>
            <DialogDescription>填写名称与订阅地址</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="r-name">名称</Label>
              <Input id="r-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="如 OpenAI News" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-url">URL</Label>
              <Input id="r-url" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} placeholder="https://.../rss.xml" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setCreating(false)}>取消</Button>
              <Button onClick={createRss} disabled={rssSaving || !newName.trim() || !newUrl.trim()}>
                {rssSaving ? '保存中…' : '新增'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
