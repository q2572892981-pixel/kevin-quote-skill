// 最小可用原型：零依赖，node server.mjs 即可跑
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4173);

// 识别服务：用户自己的密钥，通过环境变量注入
const BASE = process.env.VISION_BASE_URL || '';
const MODEL = process.env.VISION_MODEL || '';
const KEY = process.env.VISION_API_KEY || '';

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml' };
const json = (res, code, body) => { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(body)); };
const readBody = async req => { let s=''; for await (const c of req) { s += c; if (s.length > 8_000_000) throw new Error('图片太大'); } return s ? JSON.parse(s) : {}; };

// TODO: 这里写你自己的识别提示词。骨架里故意留空。
// 起步只回答三件事：① 图中有几个柜子 ② 每个柜子的柜型（用你的封闭枚举） ③ 位置框 box
// 输出必须是 JSON，字段结构见 references/图纸识别.md
// 提示词写完，用同一张图跑三次，结果一致再继续。
const PROMPT = `这里替换成你自己的提示词。
只输出 JSON：{"cabinets":[{"type":"柜型","box":{"x":0,"y":0,"w":0,"h":0},"confidence":"高","reason":"一句话"}]}
看不清的字段填 null，禁止估算。`;

async function vision(body, res) {
  if (!BASE || !MODEL || !KEY) return json(res, 501, { error: '未配置识别服务：设置 VISION_BASE_URL / VISION_MODEL / VISION_API_KEY 后重启' });
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image || '')) return json(res, 400, { error: '请上传 PNG/JPG/WebP' });
  try {
    const r = await fetch(`${BASE.replace(/\/$/,'')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type':'application/json', Authorization: `Bearer ${KEY}` },
      signal: AbortSignal.timeout(240000),
      body: JSON.stringify({ model: MODEL, stream: false, messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: body.image } }
      ]}]})
    });
    if (!r.ok) return json(res, 502, { error: `识别服务返回 ${r.status}，检查模型名和额度` });
    const data = await r.json();
    const text = String(data.choices?.[0]?.message?.content || '')
      .replace(/```json/gi,'').replace(/```/g,'').trim();
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    if (s < 0 || e <= s) return json(res, 502, { error: '模型没有返回 JSON' });
    const obj = JSON.parse(text.slice(s, e + 1));
    const list = (Array.isArray(obj.cabinets) ? obj.cabinets : []).map(c => ({
      type: String(c.type || '其他'),
      length_m: Number(c.length_m) > 0 ? Math.round(Number(c.length_m) * 100) / 100 : null,
      confidence: ['高','中','低'].includes(c.confidence) ? c.confidence : '低',
      reason: String(c.reason || '').slice(0, 100)
    }));
    return json(res, 200, { cabinets: list, note: String(obj.note || '') });
  } catch (e) {
    return json(res, 502, { error: e.name === 'TimeoutError' ? '识别超时，缩小图片重试' : '连接识别服务失败：' + e.message });
  }
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/api/vision' && req.method === 'POST') return vision(await readBody(req), res);
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, vision: Boolean(BASE && MODEL && KEY) });
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) return json(res, 403, { error: '禁止访问' });
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not file');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); res.end('页面不存在');
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`报价原型：http://localhost:${PORT}`);
  console.log(BASE ? `识别服务：${BASE} · ${MODEL}` : '识别服务：未配置（只能手动录入）');
});
