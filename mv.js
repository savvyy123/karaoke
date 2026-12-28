// 公式MVの曲では、中央に MV をミュートで流す。
// 音は YouTube のタブから出るので、再生位置と一時停止をそのタブに合わせ続ける。

// 次のどちらかなら公式MVとみなす
// ・題名に「Official Music Video」「Official Video」「MV」などが入っている
// ・歌手本人のチャンネルにある「歌手名 - 曲名」の動画（Lemon や白日のように、表記のない公式MVのため）
function isOfficialMV(title, channel) {
  if (/teaser|trailer|making|behind|reaction|\bcover(?:ed)?\b|ティザー|予告|メイキング|歌ってみた|カラオケ/i.test(title)) return false;
  if (/official\s*(music\s*)?video|music\s*video|\bm\/?v\b|ミュージック\s*ビデオ/i.test(title)) return true;
  // 音だけ・歌詞だけ・ライブの動画と、画像だけの自動生成チャンネル(Topic)は除く
  const other = /audio|lyric|visuali[sz]er|\blive\b|interview|digest|teaser|shorts?\b|リリック|音源|ライブ|ライヴ|公演|ツアー|インタビュー|ダイジェスト|全曲|試聴|告知|コメント/i;
  return !other.test(title) && !/ - Topic$/.test(channel) && isOwnSong(title, channel);
}

class MusicVideo {
  constructor(box) {
    this.box = box;       // MV を置く枠
    this.id = null;       // 流している動画
    this.source = null;   // YouTube のタブの再生位置
    this.seekAt = 0;
    setInterval(() => this.follow(), 250);
  }

  // YouTube の公式プレイヤー。初めて MV を流すときに読み込む
  load() {
    this.api = this.api || new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = resolve;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { this.api = null; reject(new Error('iframe_api')); };
      document.head.append(s);
    });
    return this.api;
  }

  async show(id) {
    if (this.id === id) return;
    this.hide();
    this.id = id;
    this.retries = 0;
    try { await this.load(); } catch { this.hide(); return; }
    if (this.id !== id) return;
    this.box.hidden = false;
    const place = document.createElement('div');
    this.box.replaceChildren(place);
    const player = this.player = new YT.Player(place, {
      width: '100%', height: '100%', videoId: id,
      playerVars: {
        autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, iv_load_policy: 3,
        start: Math.floor(this.position() || 0), origin: location.origin,
      },
      events: {
        onReady: () => { if (this.player === player) { this.ready = true; player.mute(); player.playVideo(); } },
        // 埋め込みが許可されていない動画は、流体だけに戻す。それ以外の失敗は2回までやり直す
        onError: ({ data }) => {
          if (this.player !== player) return;
          const refused = [100, 101, 150, 153].includes(data);
          if (refused || this.retries >= 2) { this.hide(); return; }
          this.retries++;
          setTimeout(() => { if (this.player === player) player.loadVideoById(id, this.position() || 0); }, 1500);
        },
        onStateChange: (e) => {
          if (this.player === player) this.box.classList.toggle('ended', e.data === YT.PlayerState.ENDED);
        },
      },
    });
  }

  hide() {
    if (this.player) this.player.destroy();
    this.player = null;
    this.ready = false;
    this.id = null;
    this.box.replaceChildren();
    this.box.classList.remove('ended');
    this.box.hidden = true;
  }

  // YouTube のタブから届いた再生位置
  sync(source) { this.source = source; }

  position() {
    const s = this.source;
    if (!s || s.id !== this.id) return null;
    return positionOf(s);
  }

  // 動画の長さ。まだ分からなければ undefined
  length() { return (this.ready && this.player.getDuration()) || undefined; }

  follow() {
    const s = this.source, p = this.player, target = this.position();
    // 1分以上届かないときは、タブが閉じられたとみなして、そのまま流し続ける
    if (!this.ready || target === null || Date.now() - s.at > 60000) return;
    const { PLAYING, PAUSED, ENDED } = YT.PlayerState, state = p.getPlayerState();
    if (s.paused) {
      if (state === PLAYING) p.pauseVideo();
      if (state === PAUSED && Math.abs(target - p.getCurrentTime()) > 0.3 && Date.now() > this.seekAt) this.seek(target);
      return;
    }
    if (state === ENDED) { if (target < p.getDuration() - 3) this.seek(target); return; }
    if (state === PAUSED) { p.playVideo(); return; }
    if (state !== PLAYING) return;
    const late = target - p.getCurrentTime();
    // 大きなずれは飛ばして合わせ、小さなずれは速さを少し変えて追いつく
    if (Math.abs(late) > 1.5) {
      if (Date.now() > this.seekAt) this.seek(target + 0.3);
      return;
    }
    const base = s.rate, now = p.getPlaybackRate();
    if (now === base ? Math.abs(late) > 0.15 : Math.abs(late) > 0.05 && Math.sign(late) === Math.sign(now - base)) {
      const rate = base + Math.sign(late) * 0.25;
      if (now !== rate) p.setPlaybackRate(rate);
    } else if (now !== base) p.setPlaybackRate(base);
  }

  seek(t) {
    this.seekAt = Date.now() + 4000; // 読み込みを待つ間に何度も飛ばさない
    this.player.seekTo(t, true);
  }
}
