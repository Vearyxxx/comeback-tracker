// Design vor dem ersten Zeichnen setzen (Standard: dunkel), damit nichts aufblitzt.
// Eigene Datei statt Inline-Skript, damit die Content Security Policy ohne 'unsafe-inline' auskommt.
(function () {
  var t = 'dark';
  try { t = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch (e) { /* kein Speicher */ }
  document.documentElement.dataset.theme = t;
  if (t === 'light') document.querySelector('meta[name=theme-color]').content = '#f2f2f7';
}());
