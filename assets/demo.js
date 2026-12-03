// The demo on the product page: a small model of one switcher session, with the same rules as
// the real one. Hold the modifier and press Tab to choose, let go to switch, Esc to cancel; a
// press-and-release inside 100 ms switches without showing the panel at all.
//
// Without this script the page still shows the panel as a still picture.
(() => {
  'use strict';

  const stage = document.querySelector('[data-demo]');
  if (!stage) return;

  // Tuning.revealDelay and Tuning.pointerActivationDistance.
  const REVEAL_DELAY = 100;
  const POINTER_ACTIVATION = 4;
  // Pace of the "watch it once" playback: slow enough to follow each step.
  const PLAYBACK_STEP = 620;

  const desk = stage.querySelector('.desk');
  const grid = stage.querySelector('.grid');
  const highlights = [...stage.querySelectorAll('.hl')];
  const hints = [...document.querySelectorAll('[data-hint]')];
  const announcer = document.querySelector('[data-demo-live]');
  const playButton = document.querySelector('[data-demo-play]');
  const windows = new Map([...stage.querySelectorAll('.win')].map((el) => [el.dataset.win, el]));
  const tiles = new Map([...stage.querySelectorAll('.tile')].map((el) => [el.dataset.win, el]));
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // Most recently used first: the order of the tiles, and the stacking order on the desk.
  let order = [...tiles.keys()];
  let selected = 0;
  // 'poster'  the panel as the page first shows it: visible, nobody holding anything
  // 'idle'    no panel
  // 'pending' the shortcut is down but the reveal delay has not passed
  // 'open'    the panel is showing a session
  let phase = 'poster';
  // The session is driven by a modifier the visitor is really holding.
  let held = false;
  let revealTimer = 0;
  let playbackTimers = [];
  let activeHighlight = 0;
  let hint = 'static';

  // Key presses are only taken while the visitor has shown they mean the demo: the pointer has
  // moved over it, or they clicked it / pressed Enter on it. ⌥Tab is how Safari moves focus
  // between links, so the page must not take it from someone who is just navigating.
  let pointerArmed = false;
  let focusArmed = false;
  let pointerOrigin = null;

  const armed = () => pointerArmed || focusArmed;
  const inSession = () => held && (phase === 'pending' || phase === 'open');
  const columns = () => parseInt(getComputedStyle(desk).getPropertyValue('--cols'), 10) || 3;

  function showHint(name) {
    hint = name;
    for (const el of hints) el.hidden = el.dataset.hint !== name;
  }

  function refreshArming() {
    stage.classList.toggle('is-armed', armed());
    // "Idle" and "armed" are the two resting hints; the result of the last switch stays up
    // until something else happens.
    if (hint === 'idle' || hint === 'armed' || hint === 'static') showHint(armed() ? 'armed' : 'idle');
  }

  function position(el, index) {
    const cols = columns();
    el.style.setProperty('--col', index % cols);
    el.style.setProperty('--row', Math.floor(index / cols));
  }

  function snap(el, index) {
    el.classList.add('is-snapping');
    position(el, index);
    void el.offsetWidth; // commit the new place before transitions are allowed again
    el.classList.remove('is-snapping');
  }

  /// Moves the highlight to `index`. Within a row it glides; across rows the old one fades out
  /// while a second one fades in at the destination.
  function moveHighlight(index, animated) {
    const current = highlights[activeHighlight];
    const other = highlights[1 - activeHighlight];
    const cols = columns();
    const sameRow = current.style.getPropertyValue('--row').trim() === String(Math.floor(index / cols));

    if (!animated || !current.classList.contains('is-on')) {
      other.classList.remove('is-on');
      snap(current, index);
      current.classList.add('is-on');
    } else if (sameRow && !reducedMotion.matches) {
      position(current, index);
    } else {
      snap(other, index);
      current.classList.remove('is-on');
      other.classList.add('is-on');
      activeHighlight = 1 - activeHighlight;
    }
  }

  function select(index, animated = true) {
    selected = index;
    order.forEach((id, i) => tiles.get(id).setAttribute('aria-selected', i === index ? 'true' : 'false'));
    moveHighlight(index, animated);
    if (held && announcer) announcer.textContent = tiles.get(order[index]).dataset.label || '';
  }

  function step(delta) {
    select((selected + delta + order.length) % order.length);
  }

  function stepRow(delta) {
    const target = selected + delta * columns();
    if (target >= 0 && target < order.length) select(target);
  }

  /// Lays the tiles out in most-recently-used order. Only ever called while the panel is
  /// hidden, so nothing rearranges itself in front of the visitor.
  function arrangeTiles() {
    for (const id of order) grid.append(tiles.get(id));
  }

  function arrangeDesk() {
    order.forEach((id, rank) => {
      const el = windows.get(id);
      el.style.zIndex = String(order.length - rank);
      el.classList.toggle('is-front', rank === 0);
    });
  }

  function activate(id) {
    order = [id, ...order.filter((other) => other !== id)];
    windows.get(id).classList.remove('is-minimized');
    tiles.get(id).classList.remove('is-minimized');
    arrangeDesk();
  }

  const reveal = () => stage.classList.add('is-open');
  const dismiss = () => stage.classList.remove('is-open');

  function stopPlayback() {
    playbackTimers.forEach(clearTimeout);
    playbackTimers = [];
  }

  function begin(direction) {
    stopPlayback();
    arrangeTiles();
    select(direction > 0 ? Math.min(1, order.length - 1) : order.length - 1, false);
    phase = 'pending';
    held = true;
    revealTimer = setTimeout(() => {
      phase = 'open';
      reveal();
      showHint('open');
    }, REVEAL_DELAY);
  }

  /// The visitor pressed the shortcut while a panel nobody was holding was on screen (the
  /// opening picture, or a playback): it becomes their session.
  function adopt() {
    stopPlayback();
    phase = 'open';
    held = true;
    reveal();
    showHint('open');
  }

  function commit() {
    clearTimeout(revealTimer);
    stopPlayback();
    const wasFlick = phase === 'pending';
    dismiss();
    activate(order[selected]);
    phase = 'idle';
    held = false;
    showHint(wasFlick ? 'flick' : 'switched');
  }

  function cancel() {
    clearTimeout(revealTimer);
    stopPlayback();
    dismiss();
    phase = 'idle';
    held = false;
    showHint('cancelled');
  }

  /// One switch, played for people without a keyboard to hand. Any real input takes over.
  function play() {
    stopPlayback();
    clearTimeout(revealTimer);
    held = false;
    const steps = [];
    if (phase === 'idle' || phase === 'pending') {
      arrangeTiles();
      select(Math.min(1, order.length - 1), false);
      reveal();
    } else if (selected === 0) {
      steps.push(() => step(1));
    }
    phase = 'open';
    steps.push(() => step(1), commit);
    playbackTimers = steps.map((run, i) => setTimeout(run, PLAYBACK_STEP * (i + 1)));
  }

  // MARK: Keyboard

  document.addEventListener('keydown', (event) => {
    if (inSession() && !event.altKey) {
      // The modifier came up without its key-up reaching the page. Same answer as the app's
      // modifier watchdog: treat it as released. The key itself is left alone.
      commit();
      return;
    }

    if (event.code === 'Tab' && event.altKey && !event.metaKey && !event.ctrlKey) {
      if (!inSession() && !armed()) return;
      event.preventDefault();
      const direction = event.shiftKey ? -1 : 1;
      if (inSession()) {
        step(direction);
      } else if (event.repeat) {
        // Auto-repeat never opens a session.
      } else if (phase === 'poster' || phase === 'open') {
        adopt();
        step(direction);
      } else {
        begin(direction);
      }
      return;
    }

    if (!inSession()) {
      if (event.key === 'Escape' && armed()) {
        if (phase === 'poster' || phase === 'open') cancel();
        focusArmed = false;
        refreshArming();
      } else if ((event.key === 'Enter' || event.key === ' ') && event.target === stage) {
        event.preventDefault();
        focusArmed = true;
        refreshArming();
      }
      return;
    }

    switch (event.key) {
      case 'ArrowRight': step(1); break;
      case 'ArrowLeft': step(-1); break;
      case 'ArrowDown': stepRow(1); break;
      case 'ArrowUp': stepRow(-1); break;
      case 'Escape': cancel(); break;
      default: return;
    }
    event.preventDefault();
  });

  document.addEventListener('keyup', (event) => {
    if (!inSession()) return;
    if (event.key === 'Alt' || !event.altKey) {
      event.preventDefault();
      commit();
    }
  });

  // The page lost the keyboard mid-session. Nobody asked for a switch, so there is none.
  const abandon = () => { if (inSession()) cancel(); };
  window.addEventListener('blur', abandon);
  document.addEventListener('visibilitychange', () => { if (document.hidden) abandon(); });

  // MARK: Pointer

  stage.addEventListener('pointerenter', (event) => {
    pointerOrigin = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null;
  });

  stage.addEventListener('pointermove', (event) => {
    // A cursor that just happens to be resting here when the page scrolls under it does not count.
    if (pointerArmed || !pointerOrigin) return;
    if (Math.hypot(event.clientX - pointerOrigin.x, event.clientY - pointerOrigin.y) < POINTER_ACTIVATION) return;
    pointerArmed = true;
    refreshArming();
  });

  stage.addEventListener('pointerleave', () => {
    pointerOrigin = null;
    pointerArmed = false;
    refreshArming();
  });

  stage.addEventListener('blur', () => {
    focusArmed = false;
    refreshArming();
  });

  // Not every browser's click event says what kind of pointer made it; the press before it does.
  let lastPointerType = 'mouse';
  stage.addEventListener('pointerdown', (event) => { lastPointerType = event.pointerType; });

  stage.addEventListener('click', (event) => {
    const tile = event.target.closest('.tile');
    const visible = phase === 'poster' || phase === 'open';
    const byMouse = lastPointerType === 'mouse';
    if (tile && visible) {
      select(order.indexOf(tile.dataset.win));
      commit();
    } else if (!visible && !byMouse) {
      play(); // touch: there is no shortcut to hold, so a tap plays it
    }
    // A finger has no ⌥ to hold; only a click with a mouse means "listen to my keyboard".
    if (byMouse) {
      focusArmed = true;
      refreshArming();
    }
  });

  if (playButton) {
    playButton.hidden = false;
    playButton.addEventListener('click', play);
  }

  // The grid changes between three and two columns with the stage's width; keep the highlight
  // on its cell without letting it drift there.
  let resizeTimer = 0;
  new ResizeObserver(() => {
    stage.classList.add('is-resizing');
    highlights.forEach((el) => { if (el.classList.contains('is-on')) position(el, selected); });
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => stage.classList.remove('is-resizing'), 150);
  }).observe(stage);

  stage.classList.add('is-live');
  arrangeDesk();
  select(selected, false);
  showHint('idle');
})();
