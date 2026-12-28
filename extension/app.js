// カラオケの画面で動く。YouTube のタブが書いた曲の情報を、ページに渡す。
if (document.querySelector('meta[name="karaoke-app"]')) {
  const pass = (song) => { if (song) window.postMessage({ karaoke: song }, location.origin); };
  window.postMessage({ karaokeReady: true }, location.origin); // つながったことを画面に知らせる
  // 開く前から再生していた曲。古い記録は使わない
  chrome.storage.local.get('song').then(({ song }) => { if (song && Date.now() - song.at < 5000) pass(song); });
  chrome.storage.onChanged.addListener(({ song }) => pass(song && song.newValue));
}
