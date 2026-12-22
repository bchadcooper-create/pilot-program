/* Menu */
(function () {
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  if (!toggle || !nav) return;
  function set(open) {
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  toggle.addEventListener('click', function () { set(!nav.classList.contains('is-open')); });
  nav.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) { set(false); toggle.focus(); }
  });
})();

/* Phone numbers and email, put together here so scrapers never see them */
(function () {
  var links = document.querySelectorAll('a.dfw-c[data-h]');
  for (var i = 0; i < links.length; i++) {
    try {
      links[i].setAttribute('href', atob(links[i].getAttribute('data-h')));
      links[i].textContent = atob(links[i].getAttribute('data-t'));
    } catch (e) {}
  }
})();

/* "Apply for a top bunk" picks that bed on the form, and Apply links written
   into a guide go to the form on that same page */
(function () {
  var form = document.querySelector('form.dfw-apply');
  if (!form) return;
  Array.prototype.forEach.call(document.querySelectorAll('.entry a[href$="/#apply"]'), function (a) { a.setAttribute('href', '#apply'); });
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-pick]');
    if (!a) return;
    Array.prototype.forEach.call(form.elements['dfw[bed]'], function (r) {
      if (r.value === a.getAttribute('data-pick')) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  });
})();

/* Crashpad or hotel */
(function () {
  var boxes = document.querySelectorAll('[data-calc]');
  function money(n, cents) {
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  }
  Array.prototype.forEach.call(boxes, function (box) {
    var q = function (s) { return box.querySelector(s); };
    function run() {
      var price = +q('[data-bed]').value, nights = +q('[data-nights]').value, hotel = Math.max(0, +q('[data-hotel]').value || 0);
      var total = nights * hotel, diff = total - price, text;
      q('[data-nights-out]').textContent = nights;
      q('[data-hotel-total]').textContent = money(total);
      q('[data-pad-total]').textContent = money(price);
      if (!hotel) {
        text = 'Enter your hotel rate to compare.';
      } else if (diff > 0) {
        text = 'The crashpad saves you ' + money(diff) + ' a month and works out to ' + money(price / nights, true) + ' a night.';
      } else {
        var even = Math.floor(price / hotel) + 1;
        text = (diff === 0 ? 'They cost the same.' : 'The hotel is ' + money(-diff) + ' cheaper at that many nights.') + ' The crashpad wins from ' + even + ' nights a month.';
      }
      q('[data-verdict]').textContent = text;
    }
    box.addEventListener('input', run);
    run();
  });
})();

/* Photo viewer. Without it, each photo is a plain link to the full picture. */
(function () {
  var set = document.querySelector('[data-photos]');
  if (!set || !window.HTMLDialogElement) return;
  var links = Array.prototype.slice.call(set.querySelectorAll('a')), at = 0, box, img, cap;
  function build() {
    box = document.createElement('dialog');
    box.className = 'viewer';
    box.setAttribute('aria-label', 'Photo');
    box.innerHTML = '<img alt=""><p></p><div class="viewer-bar"><button type="button" data-go="-1">Previous</button><button type="button" data-go="1">Next</button><button type="button" data-close>Close</button></div>';
    document.body.appendChild(box);
    img = box.querySelector('img'); cap = box.querySelector('p');
    box.addEventListener('click', function (e) {
      if (e.target === box || e.target.hasAttribute('data-close')) box.close();
      if (e.target.hasAttribute('data-go')) show(at + +e.target.getAttribute('data-go'));
    });
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') show(at + 1);
      if (e.key === 'ArrowLeft') show(at - 1);
    });
    var x = null;
    box.addEventListener('touchstart', function (e) { x = e.touches[0].clientX; }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (x === null) return;
      var d = e.changedTouches[0].clientX - x; x = null;
      if (Math.abs(d) > 50) show(at + (d < 0 ? 1 : -1));
    });
  }
  function show(i) {
    at = (i + links.length) % links.length;
    img.src = links[at].href;
    img.alt = cap.textContent = links[at].querySelector('img').alt;
  }
  set.addEventListener('click', function (e) {
    var a = e.target.closest('a');
    if (!a || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (!box) build();
    show(links.indexOf(a));
    box.showModal();
  });
})();

/* The phone action bar steps aside while the same button, or the form, is on screen */
(function () {
  var bar = document.querySelector('.sticky-bar'), spots = document.querySelectorAll('.hero .actions, .form-panel'), on = [];
  if (!bar || !spots.length || !('IntersectionObserver' in window)) return;
  var watch = new IntersectionObserver(function (list) {
    list.forEach(function (x) {
      on = on.filter(function (el) { return el !== x.target; });
      if (x.isIntersecting) on.push(x.target);
    });
    bar.classList.toggle('is-away', on.length > 0);
  });
  Array.prototype.forEach.call(spots, function (el) { watch.observe(el); });
})();

/* With a phone keyboard up, fixed bars drift into the middle of the page.
   Put the bar away while someone is typing. */
(function () {
  var bar = document.querySelector('.sticky-bar');
  function typing(el) { return el && el.matches && el.matches('input:not([type=radio]):not([type=range]):not([type=checkbox]), textarea, select'); }
  document.addEventListener('focusin', function (e) { if (bar && typing(e.target)) bar.classList.add('is-typing'); });
  document.addEventListener('focusout', function () {
    setTimeout(function () { if (bar && !typing(document.activeElement)) bar.classList.remove('is-typing'); }, 150);
  });
  /* The number pad has no Done key, so scrolling away from the calculator closes it. */
  var from = 0;
  document.addEventListener('touchstart', function (e) { from = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    var el = document.activeElement;
    if (el && el.hasAttribute('data-hotel') && Math.abs(e.touches[0].clientY - from) > 24) el.blur();
  }, { passive: true });
})();
