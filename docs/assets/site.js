/* Hollo website: day/night, palettes, the sticky top bar, paper-cut edges and reveal-on-scroll.
   Shared by the landing page and the guide pages. No libraries, nothing sent anywhere. */
(function () {
  var root = document.documentElement;
  var PALS = ['ember', 'rose', 'dusk', 'sage', 'ocean'];
  var listeners = [];
  window.HolloSite = { onPaint: function (fn) { listeners.push(fn); fn(root.dataset.palette, root.dataset.theme === 'night'); } };

  function paint() {
    var night = root.dataset.theme === 'night';
    var pal = root.dataset.palette || 'ember';
    var label = document.getElementById('theme-label');
    if (label) label.textContent = night ? 'Day' : 'Night';
    var tb = document.getElementById('theme');
    if (tb) tb.setAttribute('aria-label', night ? 'Switch to day' : 'Switch to night');
    document.querySelectorAll('[data-pal]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.pal === pal)); });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue(night ? '--n1' : '--g1').trim();
    listeners.forEach(function (fn) { fn(pal, night); });
  }
  // a short cross-fade when the colours change, instead of a hard jump
  function swap(fn) {
    root.classList.add('swapping');
    fn();
    paint();
    clearTimeout(swap.t);
    swap.t = setTimeout(function () { root.classList.remove('swapping'); }, 700);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pal]');
    if (b && PALS.indexOf(b.dataset.pal) >= 0) {
      swap(function () { root.dataset.palette = b.dataset.pal; });
      try { localStorage.setItem('hollo-site-palette', b.dataset.pal); } catch (er) {}
    }
    if (e.target.closest && e.target.closest('#theme')) {
      swap(function () { root.dataset.theme = root.dataset.theme === 'night' ? 'day' : 'night'; });
      try { localStorage.setItem('hollo-site-theme', root.dataset.theme); } catch (er) {}
    }
  });

  // paper-cut edges: <div class="edge top"></div> gets two layered paper waves
  var EDGE = '<svg viewBox="0 0 1440 64" preserveAspectRatio="none" aria-hidden="true">' +
    '<path class="l1" d="M0 64V30C170 8 360 4 540 20S900 50 1080 28 1320 6 1440 18V64Z"/>' +
    '<path class="l2" d="M0 64V44C210 24 430 28 650 41S1010 60 1210 40 1390 28 1440 34V64Z"/></svg>';
  document.querySelectorAll('.edge').forEach(function (el) { el.innerHTML = EDGE; });

  // headings that rise word by word: <h2 class="words">
  document.querySelectorAll('.words').forEach(function (h) {
    var i = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            var s = document.createElement('span'); s.className = 'w'; s.style.setProperty('--i', i++); s.textContent = part; frag.appendChild(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1 && !n.classList.contains('w')) {
          if (n.classList.contains('wm') || n.classList.contains('scribble')) { n.classList.add('w'); n.style.setProperty('--i', i++); }
          else walk(n);
        }
      });
    })(h);
  });

  // reveal on scroll
  var targets = document.querySelectorAll('.rv, .rv-scale, .words, .scribble, [data-reveal]');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    targets.forEach(function (t) { io.observe(t); });
  } else targets.forEach(function (t) { t.classList.add('in'); });

  // the top bar turns to frosted paper once you scroll
  var bar = document.querySelector('.topbar');
  var ticking = false;
  function onScroll() {
    ticking = false;
    if (bar) bar.classList.toggle('scrolled', window.scrollY > 40);
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
  paint();
})();
