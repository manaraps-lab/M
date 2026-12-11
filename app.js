let ss = new Array(), cid = null, md = 'chat', ft = '', fn = '';
try { const raw = localStorage.getItem('abunabil_v6'); if (raw) ss = JSON.parse(raw); } catch (e) {}

const bx = document.getElementById('box');
const ip = document.getElementById('inp');
const mn = document.getElementById('menu');

function sv() { try { localStorage.setItem('abunabil_v6', JSON.stringify(ss)); } catch (e) {} rSide(); }

function setMode(m, l) {
  md = m;
  document.getElementById('bTxt').textContent = l;
  document.getElementById('bdg').classList.add('show');
  mn.classList.remove('show');
  ip.focus();
}

function clrMode() {
  md = 'chat'; ft = ''; fn = '';
  document.getElementById('bdg').classList.remove('show');
}

function toggleSide() {
  document.getElementById('side').classList.toggle('open');
  document.getElementById('ov').classList.toggle('show');
  rSide();
}

function rSide() {
  const l = document.getElementById('hList');
  l.innerHTML = '';
  if (!ss.length) { l.innerHTML = '<p style="color:#777;font-size:.85rem;text-align:center">لا توجد محادثات</p>'; return; }
  ss.forEach(s => {
    const d = document.createElement('div');
    d.className = 'cit' + (s.id === cid ? ' act' : '');
    const t = document.createElement('span');
    t.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px';
    t.textContent = s.t;
    t.onclick = () => { ld(s.id); toggleSide(); };
    const x = document.createElement('button');
    x.style.cssText = 'background:none;border:none;color:#888;cursor:pointer';
    x.textContent = '🗑';
    x.onclick = e => { e.stopPropagation(); dl(s.id); };
    d.append(t, x);
    l.appendChild(d);
  });
}

function nChat() {
  cid = null; clrMode();
  bx.innerHTML = '<div class="wel" id="wel"><h2>بماذا تفكر اليوم؟</h2><p>تم بدء محادثة جديدة. اضغط (+) بالأسفل للأدوات.</p></div>';
  rSide();
}

function ld(id) {
  const s = ss.find(x => x.id === id);
  if (!s) return;
  cid = id; bx.innerHTML = '';
  if (!s.m || !s.m.length) { nChat(); return; }
  s.m.forEach(m => {
    if (m.i) addI(m.c);
    else addM(m.r === 'user' ? 'u' : 'b', m.d || m.c, m.r === 'assistant');
  });
  rSide();
}

function dl(id) {
  ss = ss.filter(x => x.id !== id); sv();
  if (cid === id) { if (ss.length) ld(ss.at(0).id); else nChat(); }
}

function addM(r, t, cp) {
  const w = document.getElementById('wel'); if (w) w.remove();
  const rw = document.createElement('div'); rw.className = 'row ' + r;
  const b = document.createElement('div'); b.className = 'bub';
  const sp = document.createElement('div'); sp.textContent = t;
  b.appendChild(sp);
  if (r === 'b' && cp) {
    const c = document.createElement('button'); c.className = 'cp'; c.textContent = 'نسخ';
    c.onclick = () => { navigator.clipboard.writeText(sp.textContent); c.textContent = 'تم ✓'; setTimeout(() => c.textContent = 'نسخ', 2000); };
    b.appendChild(c);
  }
  rw.appendChild(b); bx.appendChild(rw); bx.scrollTop = bx.scrollHeight;
  return { b, sp };
}

function addI(u) {
  const w = document.getElementById('wel'); if (w) w.remove();
  const rw = document.createElement('div'); rw.className = 'row b';
  const b = document.createElement('div'); b.className = 'bub';
  const i = document.createElement('img'); i.src = u;
  b.appendChild(i); rw.appendChild(b); bx.appendChild(rw); bx.scrollTop = bx.scrollHeight;
}

async function go() {
  const t = ip.value.trim();
  if (!t && !ft) return;
  if (!cid) { cid = Date.now().toString(); ss.unshift({ id: cid, t: (t || fn).slice(0, 28), m: new Array() }); }
  const s = ss.find(x => x.id === cid), m = md, f1 = ft, f2 = fn;
  ip.value = ''; clrMode();
  let dp = t, pr = t;
  if (m === 'file' && f1) { dp = '[ملف: ' + f2 + ']\n' + (t || 'تحليل الملف'); pr = 'حلل الملف (' + f2 + ') وأجب: ' + (t || 'اشرح المحتوى') + '\n\n' + f1; }
  else if (m === 'web') pr = 'ابحث في أحدث المعلومات وأجب بدقة: ' + t;
  else if (m === 'deep') pr = 'أعدّ تقريراً تفصيلياً وشاملاً ومنظماً حول: ' + t;
  else if (m === 'think') pr = 'فكّر بعمق وخطوة بخطوة قبل الإجابة الدقيقة على: ' + t;

  addM('u', dp, false);
  const p = 'https:' + '//';

  if (m === 'image') {
    s.m.push({ r: 'user', c: t, d: dp }); sv();
    const bt = addM('b', 'جاري رسم الصورة...', false);
    const u = p + 'image.pollinations' + '.ai/prompt/' + encodeURIComponent(t) + '?width=768&height=768&nologo=true&seed=' + Math.floor(Math.random() * 9999);
    const im = new Image();
    im.onload = () => { bt.sp.textContent = 'تم إنشاء الصورة: ' + t; bt.b.appendChild(im); s.m.push({ r: 'assistant', c: u, i: true }); sv(); bx.scrollTop = bx.scrollHeight; };
    im.onerror = () => { bt.sp.style.color = '#ff6b6b'; bt.sp.textContent = 'تعذر توليد الصورة حالياً.'; };
    im.src = u; return;
  }

  const bt = addM('b', 'جاري التفكير...', false);
  s.m.push({ r: 'user', c: pr, d: dp }); sv();
  try {
    const am = s.m.filter(x => !x.i).map(x => ({ role: x.r, content: x.c }));
    const res = await fetch(p + 'text.pollinations' + '.ai/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: am, model: 'openai' }) });
    if (!res.ok) throw new Error('الخادم مشغول حالياً');
    const rep = await res.text();
    s.m.push({ r: 'assistant', c: rep }); sv(); bt.sp.textContent = rep;
    const c = document.createElement('button'); c.className = 'cp'; c.textContent = 'نسخ';
    c.onclick = () => { navigator.clipboard.writeText(rep); c.textContent = 'تم ✓'; setTimeout(() => c.textContent = 'نسخ', 2000); };
    bt.b.appendChild(c);
  } catch (e) { s.m.pop(); sv(); bt.sp.style.color = '#ff6b6b'; bt.sp.textContent = 'خطأ: ' + e.message; }
  bx.scrollTop = bx.scrollHeight;
}

document.getElementById('plusBtn').onclick = e => { e.stopPropagation(); mn.classList.toggle('show'); };
document.addEventListener('click', () => mn.classList.remove('show'));
mn.onclick = e => e.stopPropagation();
document.getElementById('toolFile').onclick = () => { mn.classList.remove('show'); document.getElementById('fIn').click(); };
document.getElementById('toolImg').onclick = () => setMode('image', '🖼️ إنشاء صورة');
document.getElementById('toolWeb').onclick = () => setMode('web', '🌐 بحث الويب');
document.getElementById('toolDeep').onclick = () => setMode('deep', '🔭 بحث تفصيلي');
document.getElementById('toolThink').onclick = () => setMode('think', '🧠 تفكير عميق');
document.getElementById('clrModeBtn').onclick = clrMode;
document.getElementById('openSideBtn').onclick = toggleSide;
document.getElementById('closeSideBtn').onclick = toggleSide;
document.getElementById('ov').onclick = toggleSide;
document.getElementById('newChatBtn').onclick = nChat;
document.getElementById('sBtn').onclick = go;
ip.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
document.getElementById('fIn').onchange = e => {
  const f = e.target.files.item(0); if (!f) return;
  const r = new FileReader(); r.onload = ev => { ft = ev.target.result.slice(0, 12000); fn = f.name; setMode('file', '📎 ' + f.name); };
  r.readAsText(f); e.target.value = '';
};
document.getElementById('micBtn').onclick = () => {
  const S = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!S) { alert('الصوت غير مدعوم بمتصفحك'); return; }
  const r = new S(); r.lang = 'ar-SA';
  r.onresult = e => { ip.value += (ip.value ? ' ' : '') + e.results.item(0).item(0).transcript; };
  r.start();
};

if (ss.length) ld(ss.at(0).id);
rSide();
