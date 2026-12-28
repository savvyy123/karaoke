// 音の大きさを流体の動きに置き換えて、毎フレーム描く。
const el = (id) => document.getElementById(id);
const say = (text) => { el('message').textContent = text; el('message').hidden = !text; };
let noteTimer;
const note = (text) => { // 4秒で消えるお知らせ
  say(text);
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { if (el('message').textContent === text) say(''); }, 4000);
};

let fluid, inks, chroma, brightest;
let time = Math.random() * 100;
let dropDebt = 0;
let mv, lyrics;

// 3〜5色 (OKLab) を渡すとインクの色が変わる
function setInks(colors) {
  inks = colors;
  const sizes = inks.map((c) => Math.hypot(c[1], c[2]));
  chroma = sizes.reduce((a, b) => a + b, 0) / sizes.length;
  brightest = inks.reduce((a, b) => (b[0] > a[0] ? b : a));
}

// 湧き出し口は色ごとに1つ。ゆっくり動きながら、順番に主役が入れ替わる
function wells(aspect) {
  return inks.map((color, i) => {
    const a = i * 2.4;
    return {
      color,
      x: aspect * (0.5 + 0.36 * Math.sin(time * 0.071 + a) + 0.08 * Math.sin(time * 0.19 + a * 3)),
      y: 0.5 + 0.30 * Math.sin(time * 0.093 + a * 1.7) + 0.08 * Math.cos(time * 0.23 + a),
      angle: a + time * 0.5 + 1.2 * Math.sin(time * 0.37 + a),
      weight: (0.5 + 0.5 * Math.sin(time * 0.31 + (i * 2 * Math.PI) / inks.length)) ** 1.5,
    };
  });
}

function motion(L, dt) {
  const { voice, low, high, idle } = CONFIG;
  const m = {
    time,
    swell: L.low * low.swell,
    drift: idle.drift,
    curl: L.high * high.curl,
    jetRadius: voice.radius * 1.3,
    jets: [], wells: [], splats: [], colors: [],
  };
  const list = wells(fluid.aspect);
  const loud = L.voice ** 1.6; // 小さい声と大きい声の差をはっきりさせる
  for (const w of list) {
    const push = loud * voice.jet * w.weight;
    m.jets.push(w.x, w.y, Math.cos(w.angle) * push, Math.sin(w.angle) * push);
    m.wells.push(w.x, w.y, voice.radius, (idle.spread + loud * voice.spread) * w.weight);
    m.splats.push(w.x, w.y, voice.radius, (idle.ink + loud * voice.ink) * w.weight * dt);
    m.colors.push(...w.color);
  }
  // 高音に合わせて、いちばん明るい色のしずくを差し込む
  dropDebt = Math.min(dropDebt + L.high * high.drops * dt, 4);
  while (dropDebt >= 1) {
    dropDebt -= 1;
    const w = list[Math.floor(Math.random() * list.length)];
    const a = Math.random() * Math.PI * 2, r = 0.08 + Math.random() * 0.22;
    m.splats.push(w.x + Math.cos(a) * r, w.y + Math.sin(a) * r,
      high.dropRadius * (0.6 + Math.random()), high.dropInk);
    m.colors.push(...brightest);
  }
  return m;
}

// 曲名と歌詞の場所。文字が読めるよう、後ろのインクを薄くする。急に変わらないようなめらかに追う
const areas = ['song', 'lyric'].map((id) => ({ id, box: null, amount: 0 }));
function textAreas(dt) {
  const k = 1 - Math.exp(-dt / 0.25);
  for (const a of areas) {
    const text = el(a.id), spans = a.id === 'song' ? [el('artist'), el('title')] : [text];
    const shown = text.textContent !== '';
    if (shown) {
      const r = spans.map((e) => e.getBoundingClientRect());
      const left = r[0].left, right = r[r.length - 1].right, h = innerHeight;
      const box = [(left + right) / 2 / h, 1 - (r[0].top + r[0].bottom) / 2 / h, (right - left) / 2 / h, r[0].height / 2 / h];
      a.box = a.box && a.amount > 0.05 ? a.box.map((v, i) => v + (box[i] - v) * k) : box;
    }
    a.amount += ((shown ? CONFIG.textClear : 0) - a.amount) * k;
  }
  return [areas.flatMap((a) => a.box || [0, 0, 0, 0]), areas.map((a) => a.amount)];
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(Math.max((now - last) / 1000, 0.001), 1 / 30);
  last = now;
  time += dt;
  fluid.resize();
  fluid.step(dt, motion(CONFIG.levels, dt));
  lyrics.update(mv.length());
  fluid.show(chroma, ...textAreas(dt));
  requestAnimationFrame(frame);
}

try {
  fluid = new Fluid(el('fluid'), CONFIG);
  setInks(CONFIG.palette.map(hexToOklab));
  mv = new MusicVideo(el('mv'));
  lyrics = new Lyrics(el('lyric'), CONFIG.lyrics, note);
  addEventListener('resize', () => lyrics.fit());
  requestAnimationFrame(frame);
  // 曲が届くまでは、次に何をすればよいかを出す
  let linked = false, started = false;
  const guide = () => {
    if (started) return;
    if (location.protocol === 'file:') say('Live Server で http://localhost:5500/main1/ を開いてください');
    else if (linked) say('YouTubeで曲を再生してください');
    else say('拡張機能「カラオケ連動」とつながっていません。chrome://extensions で追加（入れてある場合は更新）してください');
  };
  setTimeout(guide, 1500);
  watchSong({
    onLink() { linked = true; guide(); },
    onSong({ id, artist, title, mv: official }) {
      started = true;
      say('');
      el('artist').textContent = artist;
      el('title').textContent = title;
      if (official) mv.show(id); else mv.hide();
      lyrics.setSong({ id, artist, title });
    },
    onInks: setInks,
    onTime(source) { mv.sync(source); lyrics.sync(source); },
    onError: note,
  });
} catch (e) {
  say(e.message);
}
