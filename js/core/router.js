const SCREEN_NAMES = new Set(['home', 'chat', 'moments', 'envelope', 'diary', 'games', 'anniversary', 'divination', 'settings']);
let activeScreen = 'home';
let transitionId = 0;
const listeners = new Set();

function getScreens() {
  if (typeof document === 'undefined') return [];
  return [...document.querySelectorAll('[data-screen]')];
}

function syncScreenState(name, { moveFocus = false, deferInert = false, id = transitionId } = {}) {
  const screens = getScreens();
  if (!screens.length) return false;
  const target = screens.find(screen => screen.dataset.screen === name);
  if (!target) return false;

  // Switch visibility first. Do not inert the button's screen in the middle of
  // its own click event; some browser engines can leave touch input unresponsive.
  screens.forEach(screen => {
    const active = screen === target;
    if (!active && screen.classList.contains('is-active') && screen.contains(document.activeElement)) {
      document.activeElement?.blur?.();
    }
    screen.classList.toggle('is-active', active);
    screen.hidden = !active;
    screen.setAttribute('aria-hidden', String(!active));
  });

  const applyInertState = () => {
    if (deferInert && id !== transitionId) return;
    screens.forEach(screen => { screen.inert = screen !== target; });
  };

  if (deferInert) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyInertState);
    else setTimeout(applyInertState, 0);
  } else {
    applyInertState();
  }

  // Focus the new screen without asking the browser to scroll the document.
  if (moveFocus) {
    try { target.focus({ preventScroll: true }); }
    catch { target.focus?.(); }
  }

  // Reset only the newly opened page's own scroll container. Avoid window.scrollTo:
  // the app now uses normal document flow, and global scrolling must remain available.
  const pageBody = target.querySelector?.('.page-body');
  if (pageBody) pageBody.scrollTop = 0;
  return true;
}

// Keep inactive screens out of the tab order from the first render onward.
syncScreenState(activeScreen, { deferInert: false });

export const router = {
  get current() { return activeScreen; },
  go(name) {
    if (!SCREEN_NAMES.has(name)) return false;
    const targetExists = getScreens().some(screen => screen.dataset.screen === name);
    if (!targetExists) return false;

    activeScreen = name;
    const id = ++transitionId;
    if (!syncScreenState(name, { moveFocus: true, deferInert: true, id })) return false;

    // Isolate page refresh callbacks so one optional module cannot break navigation.
    [...listeners].forEach(listener => {
      try { listener(name); }
      catch (error) { console.error('[Icemist] 页面切换后的刷新回调失败：', error); }
    });
    return true;
  },
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};
