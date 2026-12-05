/* 骨架说明：
 * 这里只有"数据结构 + 计算框架"。
 * 凡是标 // TODO 的地方，都是你要按自己的业务填的——不填就跑不出正确的数。
 */

// TODO: 你的柜型清单（封闭枚举，别让用户自由输入）
const TYPES = [];

// TODO: 哪些柜型默认按延米计价（其余按面积）
const LINEAR = [];

const $ = s => document.querySelector(s);
let image = '';

const money = n => '¥' + (Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- 上传 ---------- */
$('#file').onchange = () => {
  const f = $('#file').files[0];
  if (!f) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return alert('请用 PNG / JPG / WebP');
  const r = new FileReader();
  r.onload = () => { image = r.result; };
  r.readAsDataURL(f);
};

/* ---------- 识别 ---------- */
$('#recognize').onclick = async () => {
  if (!image) return alert('先选一张图');
  $('#visionState').textContent = '识别中…';
  try {
    const r = await fetch('/api/vision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || '识别失败');
    // TODO: 识别结果要不要自动填？填哪几列？低置信度怎么标？
    j.cabinets.forEach(c => addRow({ type: c.type, width: c.length_m ?? '', height: '', rate: '' }));
    $('#visionState').textContent = `识别到 ${j.cabinets.length} 个柜子，请核对`;
  } catch (e) {
    $('#visionState').textContent = e.message;
  }
};

/* ---------- 明细行 ---------- */
function addRow(v = {}) {
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><select class="type">${TYPES.map(t => `<option ${t === (v.type||TYPES[0]) ? 'selected' : ''}>${t}</option>`).join('') || '<option value="">（未配置柜型）</option>'}</select></td>
    <td><select class="basis"><option value="area">按面积</option><option value="linear">按延米</option></select></td>
    <td><input class="width" type="number" min="0" step="0.01" value="${v.width ?? ''}" placeholder="长度"></td>
    <td><input class="height" type="number" min="0" step="0.01" value="${v.height ?? ''}" placeholder="高度"></td>
    <td><input class="rate" type="number" min="0" step="0.01" value="${v.rate ?? ''}" placeholder="单价"></td>
    <td class="sub">—</td>
    <td><button class="del ghost">×</button></td>`;
  $('#rows').append(tr);

  const typeSel = tr.querySelector('.type'), basisSel = tr.querySelector('.basis');
  const hEl = tr.querySelector('.height');
  const syncHeight = () => {
    const linear = basisSel.value === 'linear';
    hEl.disabled = linear;
    hEl.placeholder = linear ? '延米不用填' : '高度';
    if (linear) hEl.value = '';
  };
  typeSel.onchange = () => { basisSel.value = LINEAR.includes(typeSel.value) ? 'linear' : 'area'; syncHeight(); calc(); };
  basisSel.onchange = () => { syncHeight(); calc(); };
  tr.querySelector('.del').onclick = () => { tr.remove(); calc(); };
  tr.oninput = () => { window.__demo = false; calc(); };
  syncHeight();
  calc();
}

/* ---------- 计算 ---------- */
function rows() {
  return [...document.querySelectorAll('#rows tr')].map(tr => {
    const isArea = tr.querySelector('.basis').value === 'area';
    const w = +tr.querySelector('.width').value || 0;
    const h = +tr.querySelector('.height').value || 0;
    const rate = +tr.querySelector('.rate').value || 0;
    // TODO: 如果你的算法是"展开面积"，改这一行
    const qty = isArea ? w * h : w;
    return { type: tr.querySelector('.type').value, isArea, qty, rate, amount: qty * rate, ok: qty > 0 && rate > 0 };
  });
}

function calc() {
  const list = rows();
  let total = 0;
  [...document.querySelectorAll('#rows tr')].forEach((tr, i) => {
    const r = list[i];
    tr.querySelector('.sub').textContent = r.ok ? money(r.amount) : '待填写';
    if (r.ok) total += r.amount;
  });

  // 单一成本变量：只认这一个输入，别再引入"明细合计当成本"
  const cost = +$('#cost').value || 0;
  const target = Math.min(99, Math.max(0, +$('#margin').value || 0)) / 100;
  const discount = Math.min(100, Math.max(10, +$('#discount').value || 100)) / 100;

  const suggested = target < 1 ? cost / (1 - target) : 0;
  const quote = suggested * discount;
  const profit = quote - cost;
  const margin = quote ? profit / quote : 0;

  // 口径断言：开发阶段响一次就说明哪里用了另一个变量
  const consistent =
    Math.abs(quote - suggested * discount) < 0.01 &&
    Math.abs(profit - (quote - cost)) < 0.01 &&
    Math.abs(margin - (quote ? profit / quote : 0)) < 1e-9;
  if (!consistent) console.error('金额口径不一致', { cost, suggested, quote, profit, margin });

  const warn = quote > 0 && quote < cost
    ? `<div class="bad">成交价低于综合成本，将亏损 ${money(cost - quote)}</div>`
    : (quote > 0 && margin + 1e-6 < target)
      ? `<div class="warn">实际毛利率 ${(margin*100).toFixed(1)}%，比目标低 ${((target-margin)*100).toFixed(1)} 个点</div>` : '';
  const gapTip = !window.__demo && total > 0 && suggested > 0 && Math.abs(total - suggested) / suggested > 0.05
    ? `<div class="warn">明细合计 ${money(total)} 与建议报价差 ${((total-suggested)/suggested*100).toFixed(0)}%——明细单价要和报价口径一致</div>` : '';

  $('#result').innerHTML = `
    <div class="line"><span>明细合计（仅供参考，不进公式）</span><b>${money(total)}</b></div>
    <div class="line"><span>综合成本</span><b>${money(cost)}</b></div>
    <div class="line"><span>建议报价 = 成本 ÷ (1−${(target*100).toFixed(1)}%)</span><b>${money(suggested)}</b></div>
    <div class="line"><span>成交报价 = 建议报价 × ${(discount*100).toFixed(0)}%</span><b>${money(quote)}</b></div>
    <div class="line total"><span>毛利 = 成交 − 成本（毛利率 ${(margin*100).toFixed(1)}%）</span><b>${money(profit)}</b></div>
    <div class="chain">核算链：${money(cost)} ÷ (1−${(target*100).toFixed(1)}%) = ${money(suggested)} → ×${(discount*100).toFixed(0)}% = ${money(quote)} → −${money(cost)} = ${money(profit)}</div>${warn}${gapTip}`;
}

$('#add').onclick = () => { window.__demo = false; addRow(); };
['#cost','#margin','#discount'].forEach(id => $(id).oninput = () => { window.__demo = false; calc(); });

/* ---------- 导出 ---------- */
$('#export').onclick = () => {
  const list = rows();
  const lines = [['项目','计价方式','数量','单价','金额','状态']];
  list.forEach(r => lines.push([
    r.type || '（未配置）',
    r.isArea ? '按面积' : '按延米',
    r.qty ? r.qty.toFixed(3) : '',
    r.rate || '',
    r.ok ? r.amount.toFixed(2) : '',
    r.ok ? '自动' : '待确认'
  ]));
  const pending = list.filter(r => !r.ok).length;
  if (pending) lines.push([], [`本单待确认 ${pending} 行，未计入合计`, '', '', '', '', '']);
  const csv = lines.map(l => l.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = '报价单.csv';
  document.body.append(a); a.click(); a.remove();
};

/* ---------- 演示数据 ---------- */
// 通用家具词，不是任何人的柜型清单；单价 1 元这种明显是假的数，只是让人 10 秒看到"算通的样子"
const DEMO_TYPES = ['衣柜','橱柜','书桌','电视柜'];
$('#demo').onclick = () => {
  document.querySelectorAll('#rows tr').forEach(tr => tr.remove());
  [['衣柜','area',2.4,2.4,1],['橱柜','linear',3.2,'',1],['书桌','area',1.2,0.75,1]].forEach(([t,b,w,h,r]) => {
    addRow({ type: t, width: w, height: h, rate: r });
    const tr = document.querySelector('#rows tr:last-child');
    tr.classList.add('demo');
    const sel = tr.querySelector('.type');
    if (![...sel.options].some(o => o.value === t)) sel.add(new Option(t, t));
    sel.value = t;
    tr.querySelector('.basis').value = b;
    tr.querySelector('.basis').dispatchEvent(new Event('change', { bubbles: true }));
  });
  window.__demo = true;
  document.getElementById('cost').value = 10000;
  document.getElementById('margin').value = 30;
  document.getElementById('discount').value = 100;
  calc();
  document.getElementById('visionState').textContent = '已载入演示数据（全是假数字）。换真实数据前，先点每行的 × 清空。';
};

/* ---------- 识别服务状态 ---------- */
fetch('/api/health').then(r => r.json()).then(j => {
  $('#visionHint').textContent = j.vision
    ? '识别服务已配置。但提示词还没写，见 server.mjs 里的 TODO。'
    : '识别服务未配置。设置 VISION_BASE_URL / VISION_MODEL / VISION_API_KEY 后重启即可启用。';
}).catch(() => {});

addRow();
