// YouTube の動画から、曲名とジャケット(サムネイル)の色を取り出す。
// 動画の番号と再生位置は、拡張機能(extension/)が YouTube のタブから1秒ごとに送ってくる。

// 「RADWIMPS - なんていう [Official Music Video]」のような題名を、アーティスト名と曲名に分ける
// 画面に出すのは名前だけなので、版の表記・客演・タイアップ・英語表記の併記は除く
function parseTitle(raw, channel) {
  const { artist, title } = splitTitle(raw, channel);
  return { artist: artistName(artist), title: songName(title) };
}

function songName(s) {
  const version = /\bver\b|version|\bfrom\b|\bfeat|\bft\b|\bwith\b|movie|prod|\bmix\b|remix|edit|size|\bcut\b|film|short|full|アニメ|映画|ドラマ|主題歌|テーマ|編集/i;
  let t = s;
  for (let m; (m = t.match(/^(.+?)\s*[(（\[［【<＜]([^)）\]］】>＞]*)[)）\]］】>＞]$/)) && version.test(m[2]);) t = m[1];
  t = t.replace(/\s+(?:feat|ft)\.?\s.*$/i, '').replace(/\s*[-–~〜～]\s*[^-–~〜～]*\b(?:ver|version)\b\.?\s*[-–~〜～]?$/i, '');
  return t.trim() || s;
}

function artistName(s) {
  const t = s.replace(/\s+(?:feat|ft)\.?\s.*$/i, '').trim() || s;
  // 「米津玄師 Kenshi Yonezu」のように、日本語名と2語以上のローマ字名が並ぶときは日本語名だけにする
  const ja = '[^\\x00-\\x7f]+', en = "[A-Za-z.'-]+(?:\\s+[A-Za-z.'-]+)+";
  const m = t.match(new RegExp(`^(${ja})\\s+[(（]?${en}[)）]?$`)) || t.match(new RegExp(`^${en}\\s+[(（]?(${ja}?)[)）]?$`));
  return m ? m[1] : t;
}

// 題名に歌手名が書かれていて、それがチャンネル名と合うか
function isOwnSong(raw, channel) {
  const { artist, written } = splitTitle(raw, channel);
  return !!written && [artist, artistName(artist)].some((name) => sameName(name, channel));
}

function sameName(a, b) {
  const [x, y] = [a, b].map((s) => s.toLowerCase().replace(/[\s・._-]/g, ''));
  return !!x && !!y && (x.includes(y) || y.includes(x));
}

function splitTitle(raw, channel) {
  const artistOf = channel.replace(/\s*-\s*Topic$/, '').replace(/\s*(Official(\s*(YouTube\s*)?Channel)?|公式(チャンネル)?|VEVO)$/i, '').trim();
  const extra = /official|music\s*video|\bm\/?v\b|lyric|audio|live|teaser|remaster|full\s*ver|\b(4k|hd)\b|公式|歌詞|ミュージックビデオ|主題歌|オープニング|エンディング|テーマ/i;
  let t = raw.replace(/[\[［【(（]([^\]］】)）]*)[\]］】)）]/g, (all, inner) => (extra.test(inner) ? ' ' : all));
  // 「TVアニメ「〇〇」主題歌」のような前置きは、曲名の「」と取り違えるので先に除く
  t = t.replace(/^\s*(?:TV)?(?:アニメ|映画|ドラマ|劇場版)[^「『]*[「『][^」』]*[」』][^\/／|｜「『]*?(?:主題歌|テーマ|曲|OP|ED|オープニング|エンディング)[^\/／|｜\s「『]*[\s\/／|｜]*/i, '');
  const quoted = t.match(/^(.*?)[「『]([^」』]+)[」』]/);
  if (quoted) {
    const before = quoted[1].replace(/[\s\-–—\/／|:：]+$/, '').trim();
    return { artist: before || artistOf, title: quoted[2].trim(), written: !!before };
  }
  t = t.replace(/\s*[|｜].*$/, '')
    .replace(/[\s\-–—\/／:：]*(official\s*)?(music\s*video|lyric\s*video|\bm\/?v\b|audio)\s*$/i, '')
    .replace(/\s+/g, ' ').trim();
  const parts = t.match(/^(.+?)(?:\s+[-–—\/]\s+|\s*／\s*)(.+)$/);
  if (!parts) return { artist: artistOf, title: t || raw };
  // 「曲名 / 歌手」の順で書かれることもあるので、チャンネル名と一致する側を歌手とみなす
  const [, a, b] = parts;
  const swapped = sameName(b, artistOf) && !sameName(a, artistOf);
  return { artist: swapped ? b : a, title: swapped ? a : b, written: true };
}

// 画像から、互いに離れた 3〜5 色を選んでインクの色 (OKLab) にする
async function inksFromImage(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 80;
  canvas.height = 45;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 80, 45);
  const { data } = ctx.getImageData(0, 0, 80, 45);
  const px = [];
  for (let i = 0; i < data.length; i += 4) px.push(rgbToOklab(data[i], data[i + 1], data[i + 2]));

  const dist = (a, b) => Math.hypot(a[0] - b[0], 2 * (a[1] - b[1]), 2 * (a[2] - b[2])); // 明るさより色みの違いを重く見る
  // 近い色どうしを10組にまとめる。最初の代表は、すでに選んだ色からいちばん遠い色
  let centers = [px[0]];
  const near = px.map((p) => dist(p, px[0]));
  while (centers.length < 10) {
    const c = px[near.indexOf(Math.max(...near))];
    centers.push(c);
    px.forEach((p, i) => { near[i] = Math.min(near[i], dist(p, c)); });
  }
  let groups;
  for (let n = 0; n < 12; n++) {
    groups = centers.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let best = 0;
      for (let k = 1; k < centers.length; k++) if (dist(p, centers[k]) < dist(p, centers[best])) best = k;
      const g = groups[best];
      g[0] += p[0]; g[1] += p[1]; g[2] += p[2]; g[3]++;
    }
    centers = groups.map((g, k) => (g[3] ? [g[0] / g[3], g[1] / g[3], g[2] / g[3]] : centers[k]));
  }
  // 広く使われていて鮮やかな色から順に選ぶ。白は紙と見分けがつかないので使わない
  const ranked = centers
    .map((c, k) => ({ c, score: Math.sqrt(groups[k][3] / px.length) * (Math.hypot(c[1], c[2]) + 0.02) }))
    .filter(({ c, score }) => score > 0 && !(c[0] > 0.9 && Math.hypot(c[1], c[2]) < 0.04))
    .sort((a, b) => b.score - a.score);
  const picked = [];
  for (const { c, score } of ranked) {
    if (picked.length === 5 || (picked.length >= 3 && score < ranked[0].score * 0.12)) break;
    if (picked.every((p) => dist(p, c) > 0.12)) picked.push(c);
  }
  if (!picked.length) picked.push([0.4, 0, 0]);
  // 紙の上で見える明るさに収め、少し鮮やかにする
  const inks = picked.map(([l, a, b]) => {
    const k = Math.min(1.25, 0.26 / Math.max(Math.hypot(a, b), 1e-4));
    return [Math.min(0.82, Math.max(0.35, l)), a * k, b * k];
  });
  // 色数の少ない画像は、濃淡を変えて3色にする
  for (let i = 0; inks.length < 3; i++) {
    const [l, a, b] = inks[i];
    inks.push([l > 0.58 ? l - 0.2 : l + 0.2, a, b]);
  }
  return inks;
}

// 届いた再生位置から、今の位置を求める。at は YouTube のタブで測った時刻
const positionOf = (s) => s.time + (s.paused ? 0 : ((Date.now() - s.at) / 1000) * s.rate);

// 曲が変わるたびに onSong({ id, artist, title, mv }) と onInks(色) を、
// YouTube のタブから再生位置が届くたびに onTime を呼ぶ
// 拡張機能とつながったときに onLink を呼ぶ
function watchSong({ onLink, onSong, onInks, onTime, onError }) {
  let current = null;

  // exact: YouTube Music から届く、切り分けのいらない曲名とアーティスト名
  async function change(id, title = '', channel = '', exact = null) {
    if (!/^[\w-]{11}$/.test(id || '')) return;
    if (current && current.id === id && (current.named || !title)) return;
    const fresh = !current || current.id !== id;
    const song = current = { id, named: false };
    if (fresh) {
      inksFromImage(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`)
        .then((inks) => { if (current.id === id) onInks(inks); })
        .catch(() => onError('ジャケットの色を取得できませんでした'));
    }
    try {
      const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`);
      if (res.ok) ({ title, author_name: channel } = await res.json());
    } catch { /* 埋め込み禁止の動画などは、YouTube の画面から送られた題名を使う */ }
    if (current !== song) return;
    song.named = !!title;
    onSong({ id, mv: isOfficialMV(title, channel), ...(exact || (title ? parseTitle(title, channel) : { artist: '', title: '' })) });
  }

  addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.karaokeReady) onLink();
    if (!e.data.karaoke) return;
    const { id, title, channel, exact, time, at, paused, rate, duration, ad } = e.data.karaoke;
    if (Number.isFinite(time) && Number.isFinite(at)) {
      onTime({
        id: String(id), time, at, paused: !!paused, rate: rate > 0 ? rate : 1,
        duration: duration > 0 && Number.isFinite(duration) ? duration : undefined, ad: !!ad,
      });
    }
    change(String(id), String(title || ''), String(channel || ''),
      exact ? { artist: String(exact.artist), title: String(exact.title) } : null);
  });
}
