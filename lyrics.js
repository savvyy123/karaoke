// 時間つきの歌詞を LRCLIB (https://lrclib.net) から取り、YouTube の再生位置に合わせて1行ずつ出す。
class Lyrics {
  constructor(line, cfg, onNote) {
    this.line = line;     // 歌詞を出す場所
    this.cfg = cfg;
    this.onNote = onNote; // お知らせを数秒出す
    this.song = null;
    this.source = null;
    this.rows = [];
    this.shown = '';
    addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') this.shift(-this.cfg.step);
      if (e.key === 'ArrowRight') this.shift(this.cfg.step);
    });
  }

  setSong(song) {
    if (this.song && this.song.id === song.id && this.song.title === song.title) return;
    this.song = song;
    this.since = Date.now();
    this.usedLength = undefined; // 歌詞を選ぶのに使った動画の長さ
    this.rows = [];
    this.offset = Number(localStorage.getItem('lyrics-offset:' + song.id)) || 0;
  }

  sync(source) { this.source = source; }

  // 毎フレーム呼ぶ。length は動画の長さ（分からなければ undefined）
  update(length) {
    const { song, source: s } = this;
    let text = '';
    if (song && song.title && s && s.id === song.id) {
      const known = s.duration || length;
      // 長さが分かってから探す。5秒待っても分からなければ、長さなしで探す
      const first = this.usedLength === undefined && !s.ad && (known || Date.now() - this.since > 5000);
      const changed = known && this.usedLength !== undefined && Math.abs(known - this.usedLength) > 2;
      if (first || changed) {
        this.usedLength = known || 0;
        this.load(song, this.usedLength);
      }
      text = this.at(positionOf(s) + this.cfg.lead - this.offset);
    }
    if (text !== this.shown) {
      this.shown = text;
      this.line.textContent = text;
      this.fit();
    }
  }

  at(t) {
    let i = this.rows.length - 1;
    while (i >= 0 && this.rows[i].time > t) i--;
    return i >= 0 && t - this.rows[i].time < this.cfg.hold ? this.rows[i].text : '';
  }

  // 1行に収まらない歌詞は、文字を小さくする
  fit() {
    this.line.style.fontSize = '';
    const room = innerWidth - 80, width = this.line.scrollWidth;
    if (width > room) this.line.style.fontSize = `${(parseFloat(getComputedStyle(this.line).fontSize) * room) / width}px`;
  }

  // 歌詞が早い・遅いときに左右キーで直す。曲ごとに覚えておく
  shift(d) {
    if (!this.song || !this.rows.length) return;
    this.offset = Math.round((this.offset + d) * 100) / 100;
    localStorage.setItem('lyrics-offset:' + this.song.id, this.offset);
    this.onNote(this.offset === 0 ? '歌詞のずれ 0秒' : `歌詞を${Math.abs(this.offset)}秒${this.offset > 0 ? '遅く' : '早く'}しています`);
  }

  async load(song, length) {
    let rows = [];
    let failed = false;
    try { rows = await findLyrics(song, length); } catch { failed = true; }
    if (this.song !== song || this.usedLength !== length) return;
    this.rows = rows;
    if (failed) this.onNote('歌詞を取得できませんでした');
    else if (!rows.length) this.onNote('この曲の時間つきの歌詞は見つかりませんでした');
  }
}

const hasKana = (s) => /[ぁ-んァ-ヶ]/.test(s);

async function findLyrics({ artist, title }, length) {
  const ask = async (params) => {
    const res = await fetch('https://lrclib.net/api/search?' + new URLSearchParams(params), { headers: { 'Lrclib-Client': 'karaoke-visual' } });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  };
  const gap = (r) => (length ? Math.abs(r.duration - length) : 0);
  // 曲名が合い、歌手名も合うもの。歌手名の書き方が違っても(aimyon など)、長さがぴったりなら使う
  const usable = (list) => list.filter((r) => r.syncedLyrics && gap(r) <= 20 && sameName(title, r.trackName)
    && (sameName(artist, `${r.artistName} ${r.trackName}`) || (length && gap(r) <= 1)));
  let found = usable(await ask({ track_name: title, artist_name: artist }));
  // 長さの合うものが無ければ、探し方を広げる
  if (!found.some((r) => gap(r) <= 2)) found = found.concat(usable(await ask({ q: `${title} ${artist}` })));
  // 日本語の歌詞があるなら、ローマ字だけのものは使わない
  const kana = found.filter((r) => hasKana(r.syncedLyrics));
  if (kana.length) found = kana;
  if (!found.length) return [];
  const best = Math.min(...found.map(gap));
  // 長さが近いものの中で、歌い出しの時刻が真ん中のものを選ぶ（時刻のおかしい登録を避ける）
  const close = found.filter((r) => gap(r) <= best + 1)
    .map((r) => parseLrc(r.syncedLyrics, title)).filter((rows) => rows.length)
    .sort((a, b) => a[0].time - b[0].time);
  return close.length ? close[Math.floor((close.length - 1) / 2)] : [];
}

// 「[01:23.45]歌詞」の並びを { time, text } にする
function parseLrc(lrc, title) {
  const rows = [];
  for (const line of lrc.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const text = line.replace(/\[[^\]]*\]|<\d+:[\d.]+>/g, '').trim();
    for (const [, m, s] of tags) rows.push({ time: m * 60 + Number(s.replace(':', '.')), text });
  }
  rows.sort((a, b) => a.time - b.time);
  const credit = /^(作[词詞曲]|[编編]曲|[词詞曲]|制作人?|lyrics?|music|composer|arrange[rd]?|written|composed|produced)(\s*by)?\s*[:：]/i;
  const kept = rows.filter(({ time, text }, i) => !credit.test(text)
    && !(time < 3 && /\s[-–/]\s/.test(text) && text.includes(title))     // 先頭の「曲名 - 歌手名」
    && !(i && text && rows[i - 1].time === time && rows[i - 1].text));    // 同じ時刻に並ぶ訳詞
  while (kept.length && !kept[0].text) kept.shift();
  return kept;
}
