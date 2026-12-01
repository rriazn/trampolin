// hides or shows the run order sidebar on wide screens and remembers the choice on this device
(function () {
  var KEY = 'runSidebarHidden';
  var layout = document.querySelector('[data-run-layout]');
  var toggle = document.querySelector('[data-run-sidebar-toggle]');
  if (!layout || !toggle) return;
  var icon = toggle.querySelector('[data-run-sidebar-icon]');

  function read() {
    try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; }
  }

  function write(hidden) {
    try { window.localStorage.setItem(KEY, hidden ? '1' : '0'); } catch { /* private mode, the choice just is not kept */ }
  }

  function apply(hidden) {
    layout.classList.toggle('run-sidebar-hidden', hidden);
    toggle.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    var label = toggle.getAttribute(hidden ? 'data-label-show' : 'data-label-hide');
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
    // the triangle points the way the sidebar moves
    icon.className = 'bi ' + (hidden ? 'bi-caret-right-fill' : 'bi-caret-left-fill');
  }

  apply(read());
  toggle.addEventListener('click', function () {
    var hidden = !layout.classList.contains('run-sidebar-hidden');
    apply(hidden);
    write(hidden);
  });
})();
