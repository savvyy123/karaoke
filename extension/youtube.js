// YouTube のページで動く。再生中の動画の番号と再生位置を、拡張機能の置き場(storage)に書く。
(() => {
const TAB = Math.random().toString(36).slice(2); // YouTube を複数のタブで開いているときの見分け用
let last = {};
let owner = null; // 最後に書いたタブ
let ownerAt = 0;
let wasPlaying = false;

function currentSong() {
  const player = document.querySelector('#movie_player');
  const video = player && player.querySelector('video');
  if (!video) return null;
  const link = player.querySelector('.ytp-title-link');
  const short = location.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})/);
  // 動画のページを離れて小さく再生しているときは、プレイヤーの題名のリンクから番号を取る
  const id = new URLSearchParams(location.search).get('v') || (short && short[1])
    || (link && link.href && new URL(link.href).searchParams.get('v'));
  if (!id) return null;

  const song = { id, tab: TAB, at: Date.now(), rate: video.playbackRate, playing: !video.paused };
  if (player.classList.contains('ad-showing')) {
    // 広告の間は、曲の位置で止めて待たせる
    song.time = last.id === id ? last.time : 0;
    song.paused = true;
    song.ad = true;
    return song;
  }
  song.time = video.currentTime;
  song.duration = video.duration;
  song.paused = video.paused || video.seeking || video.readyState < 3;
  song.title = document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube( Music)?$/, '');
  const channel = document.querySelector('ytd-watch-metadata #channel-name a');
  song.channel = channel ? channel.textContent.trim() : '';
  const meta = navigator.mediaSession && navigator.mediaSession.metadata;
  if (location.hostname === 'music.youtube.com' && meta && meta.title && meta.artist) {
    song.exact = { artist: meta.artist, title: meta.title };
  }
  last = song;
  return song;
}

function report() {
  if (!chrome.runtime || !chrome.runtime.id) { clearInterval(timer); return; } // 拡張機能が更新・削除された
  const song = currentSong();
  if (!song) return;
  // 最後に再生を始めたタブだけが書く。ほかのタブは、そのタブが閉じられたら引き継ぐ
  const started = song.playing && !wasPlaying;
  wasPlaying = song.playing;
  const free = !owner || Date.now() - ownerAt > 5000;
  if (started || owner === TAB || (song.playing && free)) chrome.storage.local.set({ song });
}

chrome.storage.onChanged.addListener(({ song }) => {
  if (song && song.newValue) { owner = song.newValue.tab; ownerAt = Date.now(); }
});
const timer = setInterval(report, 1000);
// 一時停止や早送りは、1秒待たずにすぐ伝える
for (const type of ['playing', 'pause', 'seeked', 'ratechange']) document.addEventListener(type, report, true);
})();
