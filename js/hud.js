// 画面の文字・メーター類
const $ = s => document.querySelector(s);

export class HUD {
  constructor() {
    this.el = {
      score: $('#score-n'), speed: $('#speed-n'), gear: $('#gear-n'),
      dmg: $('#dmg-bar'), dmgWrap: $('#dmg'),
      target: $('#target'), tFace: $('#t-face'), tName: $('#t-name'), tBar: $('#t-bar'), tGap: $('#t-gap'), tPct: $('#t-pct'),
      police: $('#police'), pDist: $('#p-dist'), pBar: $('#p-bar'), pTime: $('#p-time'),
      msgs: $('#msgs'), view: $('#btn-view'), rec: $('#rec'), recTime: $('#rec-time'), recNo: $('#rec-none'),
      vignette: $('#vignette'), hit: $('#hitflash'),
      over: $('#gameover'),
    };
    this.t = 0;
  }

  reset() {
    this.el.score.textContent = '0';
    this.el.police.classList.add('hidden');
    this.el.target.classList.add('hidden');
    this.el.vignette.classList.remove('on');
    this.el.over.classList.add('hidden');
    this.el.msgs.innerHTML = '';
    this.lastScore = 0;
  }

  setView(name, dash) {
    this.el.view.textContent = '📷 ' + name;
    this.el.rec.classList.toggle('hidden', !dash);
  }

  dashcamStatus(ok) { this.el.recNo.classList.toggle('hidden', ok); }

  update(g, dt) {
    this.t += dt;
    const p = g.player;
    const e = this.el;
    if (this.t < 0.06) return;
    this.t = 0;
    e.speed.textContent = Math.round(p.v * 3.6);
    e.gear.textContent = g.gear ? g.gear : '';
    e.score.textContent = g.stats.yields;
    e.dmg.style.width = g.damage + '%';
    e.dmgWrap.classList.toggle('danger', g.damage > 70);

    const t = g.target;
    if (t) {
      e.target.classList.remove('hidden');
      e.tFace.textContent = t.P.face;
      e.tName.textContent = `${t.def.name}（${t.P.name}）`;
      e.tBar.style.width = t.pressure + '%';
      e.tPct.textContent = Math.floor(t.pressure) + '%';
      e.tGap.textContent = `車間 ${Math.max(0, g.targetGap).toFixed(1)}m`;
      e.target.classList.toggle('hot', t.pressure > 70);
    } else e.target.classList.add('hidden');

    const pc = g.police;
    if (pc && pc.active) {
      const d = p.s - pc.s;
      e.pDist.textContent = d >= 0 ? `後方 ${Math.round(d)}m` : `前方 ${Math.round(-d)}m`;
      e.pBar.style.width = Math.min(100, g.arrest * 100) + '%';
      e.pTime.textContent = `あと ${Math.max(0, Math.ceil(45 - pc.chaseT))}秒 逃げ切れ`;
      e.police.classList.toggle('danger', g.arrest > 0.4);
    }
    if (!e.rec.classList.contains('hidden')) {
      const d = new Date();
      e.recTime.textContent = d.toLocaleString('ja-JP', { hour12: false });
    }
  }

  police(on) {
    this.el.police.classList.toggle('hidden', !on);
    this.el.vignette.classList.toggle('on', on);
  }

  flash(text, cls = '') {
    const m = document.createElement('div');
    m.className = 'msg ' + cls;
    m.textContent = text;
    this.el.msgs.appendChild(m);
    while (this.el.msgs.children.length > 3) this.el.msgs.firstChild.remove();
    setTimeout(() => m.remove(), 2200);
  }

  yieldPopup(n, count) {
    const m = document.createElement('div');
    m.className = 'msg yield';
    m.innerHTML = `<div class="big">屈服！</div><div>${n.P.face} ${n.def.name}が道を譲った　<b>${count}台目</b></div>`;
    this.el.msgs.appendChild(m);
    setTimeout(() => m.remove(), 2400);
    this.el.score.classList.remove('pop');
    void this.el.score.offsetWidth;
    this.el.score.classList.add('pop');
  }

  damageFlash() {
    const h = this.el.hit;
    h.classList.remove('on');
    void h.offsetWidth;
    h.classList.add('on');
  }

  gameOver(why, st) {
    const o = this.el.over;
    o.querySelector('#go-title').textContent = why === 'arrest' ? '🚓 逮捕' : '💥 廃車';
    o.querySelector('#go-sub').textContent = why === 'arrest' ? 'パトカーに捕まった…' : '車が壊れて動かなくなった…';
    let best = 0;
    try { best = Number(localStorage.getItem('aori.best') || 0); } catch (e) { }
    const isBest = st.yields > best;
    if (isBest) try { localStorage.setItem('aori.best', String(st.yields)); } catch (e) { }
    o.querySelector('#go-score').textContent = st.yields;
    o.querySelector('#go-best').textContent = isBest ? '🎉 自己ベスト更新！' : `自己ベスト ${best}台`;
    o.querySelector('#go-stats').innerHTML = `
      <div><span>走った距離</span><b>${(st.dist / 1000).toFixed(1)} km</b></div>
      <div><span>最高速度</span><b>${Math.round(st.maxSpeed)} km/h</b></div>
      <div><span>パトカーから逃げた</span><b>${st.escapes} 回</b></div>
      <div><span>ぶつかった</span><b>${st.crashes} 回</b></div>
      <div><span>プレイ時間</span><b>${Math.floor(st.time / 60)}分${Math.floor(st.time % 60)}秒</b></div>`;
    setTimeout(() => o.classList.remove('hidden'), 900);
  }
}
