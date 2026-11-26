// Applies the saved light/dark choice before the page is drawn, so it never flashes the wrong one.
try { var t = JSON.parse(localStorage.getItem('lecture-notes-settings') || '{}').theme; if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
