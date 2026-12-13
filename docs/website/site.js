// Light/dark switch; remembered per browser when storage is available.
(function () {
  var root = document.documentElement;
  try {
    var saved = localStorage.getItem('hort-site-theme');
    if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
  } catch (_error) {
    // Storage is blocked (private window, file:// in some browsers): follow the system.
  }
  document.getElementById('theme').addEventListener('click', function () {
    var dark =
      root.getAttribute('data-theme') === 'dark' ||
      (!root.hasAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    var next = dark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try {
      localStorage.setItem('hort-site-theme', next);
    } catch (_error) {
      // Not remembered without storage; the switch still works for this visit.
    }
  });
})();

// Screenshot tabs (WAI-ARIA tabs: arrow keys, Home, End).
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var address = document.getElementById('address');
  var caption = document.getElementById('caption');
  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    var panel = document.getElementById(tab.getAttribute('aria-controls'));
    address.textContent = 'hort.example.org' + panel.dataset.path;
    caption.textContent = panel.dataset.caption;
    if (focus) tab.focus();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () {
      select(tab, false);
    });
    tab.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      if (e.key === 'Home') next = tabs[0];
      if (e.key === 'End') next = tabs[tabs.length - 1];
      if (next) {
        e.preventDefault();
        select(next, true);
      }
    });
  });
})();

// Copy the install commands (without prompts and comments).
(function () {
  var button = document.getElementById('copy');
  var text = 'git clone https://github.com/bsc9865/hort.git\ncd hort\ndocker compose up -d\n';
  function done(label) {
    button.textContent = label;
    setTimeout(function () {
      button.textContent = button.dataset.label;
    }, 2000);
  }
  button.addEventListener('click', function () {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(
        function () {
          done(button.dataset.copied);
        },
        function () {
          selectCommands();
        },
      );
    } else {
      selectCommands();
    }
  });
  function selectCommands() {
    var range = document.createRange();
    range.selectNodeContents(document.getElementById('commands'));
    var selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    done(button.dataset.selected);
  }
})();
