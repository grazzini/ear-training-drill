// App shell: tab bar, navigation stack with iOS-style push/pop and edge-swipe back.
import { h, svgIcon } from './dom';
import { haptic } from './haptics';

export interface Page {
  el: HTMLElement;
  title?: string;
  onShow?: () => void;
  onHide?: () => void;
  onDestroy?: () => void;
}

type TabId = 'practice' | 'progress' | 'settings';

const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

class Shell {
  root!: HTMLElement;
  private tabsEl!: HTMLElement;
  private tabPages = new Map<TabId, Page>();
  private tabFactories = new Map<TabId, () => Page>();
  private stack: Page[] = [];
  private current: TabId = 'practice';
  private tabButtons = new Map<TabId, HTMLButtonElement>();
  private wakeLock: { release(): Promise<void> } | null = null;

  mount(root: HTMLElement, tabs: { id: TabId; label: string; icon: Parameters<typeof svgIcon>[0]; page: () => Page }[]) {
    this.root = root;
    root.classList.add('shell');
    this.tabsEl = h('nav', { class: 'tabbar', role: 'tablist' });
    for (const t of tabs) {
      this.tabFactories.set(t.id, t.page);
      const b = h('button', { class: 'tab', role: 'tab', 'aria-label': t.label, onclick: () => this.selectTab(t.id) }, svgIcon(t.icon, 25), h('span', null, t.label));
      this.tabButtons.set(t.id, b);
      this.tabsEl.appendChild(b);
    }
    root.appendChild(this.tabsEl);
    this.selectTab('practice', false);
    window.addEventListener('popstate', () => { if (this.stack.length) this.pop(true, true); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.stack.length) this.requestWake(); });
  }

  private tabPage(id: TabId): Page {
    let p = this.tabPages.get(id);
    if (!p) {
      p = this.tabFactories.get(id)!();
      p.el.classList.add('page', 'tab-page');
      this.tabPages.set(id, p);
      this.root.insertBefore(p.el, this.tabsEl);
    }
    return p;
  }

  selectTab(id: TabId, feedback = true) {
    if (feedback && id !== this.current) haptic.select();
    if (this.stack.length) return;
    const prev = this.tabPages.get(this.current);
    if (id === this.current && prev && feedback) { prev.el.querySelector('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); }
    this.current = id;
    for (const [tid, b] of this.tabButtons) b.classList.toggle('active', tid === id);
    for (const [tid, p] of this.tabPages) if (tid !== id) { p.el.hidden = true; p.onHide?.(); }
    const page = this.tabPage(id);
    page.el.hidden = false;
    page.onShow?.();
  }

  get top(): Page { return this.stack[this.stack.length - 1] ?? this.tabPage(this.current); }

  push(page: Page) {
    const under = this.top;
    page.el.classList.add('page', 'pushed', 'entering');
    this.root.appendChild(page.el);
    this.stack.push(page);
    this.root.classList.add('has-stack');
    history.pushState({ depth: this.stack.length }, '');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      page.el.classList.remove('entering');
      under.el.classList.add('covered');
    }));
    page.onShow?.();
    under.onHide?.();
    if (standalone()) this.attachSwipe(page);
    this.requestWake();
  }

  pop(animated = true, fromHistory = false) {
    const page = this.stack.pop();
    if (!page) return;
    if (!fromHistory) history.back();
    const under = this.top;
    under.el.classList.remove('covered');
    under.onShow?.();
    page.onHide?.();
    const done = () => { page.el.remove(); page.onDestroy?.(); };
    if (animated) {
      page.el.classList.add('leaving');
      page.el.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 600);
    } else done();
    if (!this.stack.length) { this.root.classList.remove('has-stack'); this.releaseWake(); }
  }

  private attachSwipe(page: Page) {
    const el = page.el;
    let startX = 0, startY = 0, dx = 0, tracking = false, decided = false, lastT = 0, lastX = 0, vel = 0;
    const under = () => this.stack[this.stack.length - 2] ?? this.tabPage(this.current);
    el.addEventListener('touchstart', e => {
      const t = e.touches[0];
      if (t.clientX > 24 || this.top !== page) return;
      tracking = true; decided = false; startX = t.clientX; startY = t.clientY; dx = 0; lastT = e.timeStamp; lastX = t.clientX; vel = 0;
    }, { passive: true });
    el.addEventListener('touchmove', e => {
      if (!tracking) return;
      const t = e.touches[0];
      const mx = t.clientX - startX, my = t.clientY - startY;
      if (!decided) {
        if (Math.abs(mx) < 6 && Math.abs(my) < 6) return;
        decided = true;
        if (Math.abs(my) > Math.abs(mx)) { tracking = false; return; }
        el.classList.add('dragging'); under().el.classList.add('dragging');
      }
      e.preventDefault();
      dx = Math.max(0, mx);
      vel = (t.clientX - lastX) / Math.max(1, e.timeStamp - lastT);
      lastX = t.clientX; lastT = e.timeStamp;
      const w = el.clientWidth;
      el.style.transform = `translateX(${dx}px)`;
      under().el.style.transform = `translateX(${-0.3 * w + 0.3 * dx}px)`;
      under().el.style.setProperty('--dim', String(1 - dx / w));
    }, { passive: false });
    const end = () => {
      if (!tracking) return;
      tracking = false;
      el.classList.remove('dragging'); under().el.classList.remove('dragging');
      el.style.transform = ''; under().el.style.transform = ''; under().el.style.removeProperty('--dim');
      if (decided && (dx > el.clientWidth * 0.35 || vel > 0.5)) { haptic.light(); this.pop(true); }
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }

  private async requestWake() {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wl && !this.wakeLock) this.wakeLock = await wl.request('screen');
    } catch { /* not allowed */ }
  }
  private releaseWake() { this.wakeLock?.release().catch(() => {}); this.wakeLock = null; }
}

export const shell = new Shell();
export { standalone };

/** A navigation bar with large title that collapses into the bar as you scroll. */
export function navPage(opts: { title: string; large?: boolean; back?: string | null; right?: HTMLElement | null; onBack?: () => void }) {
  const titleSmall = h('div', { class: 'nav-title' }, opts.title);
  const left = opts.back !== undefined && opts.back !== null
    ? h('button', { class: 'nav-back', onclick: () => (opts.onBack ? opts.onBack() : shell.pop()) }, svgIcon('back', 22), h('span', null, opts.back))
    : h('div');
  const bar = h('header', { class: 'navbar' + (opts.large ? ' with-large' : '') }, h('div', { class: 'nav-left' }, left), titleSmall, h('div', { class: 'nav-right' }, opts.right ?? null));
  const scroll = h('div', { class: 'scroll' });
  const content = h('div', { class: 'content' });
  if (opts.large) {
    const large = h('h1', { class: 'large-title' }, opts.title);
    content.appendChild(large);
    const io = new IntersectionObserver(([e]) => bar.classList.toggle('collapsed', !e.isIntersecting), { threshold: 0, rootMargin: '-44px 0px 0px 0px' });
    io.observe(large);
  } else bar.classList.add('collapsed');
  scroll.appendChild(content);
  const el = h('section', null, bar, scroll);
  scroll.addEventListener('scroll', () => bar.classList.toggle('scrolled', scroll.scrollTop > 2), { passive: true });
  return { el, bar, scroll, content, setTitle: (t: string) => { titleSmall.textContent = t; } };
}

// ---------- Bottom sheet ----------
export function sheet(opts: { title: string; body: HTMLElement; onClose?: () => void; detent?: 'medium' | 'large' }) {
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const grabber = h('div', { class: 'grabber' });
  const close = h('button', { class: 'sheet-close', 'aria-label': 'Close' }, svgIcon('x', 16));
  const panel = h('div', { class: 'sheet ' + (opts.detent ?? 'medium'), role: 'dialog', 'aria-modal': 'true' },
    grabber, h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-title' }, opts.title), close), h('div', { class: 'sheet-body' }, opts.body));
  const wrap = h('div', { class: 'sheet-wrap' }, backdrop, panel);
  document.body.appendChild(wrap);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  let closed = false;
  const dismiss = () => {
    if (closed) return; closed = true;
    wrap.classList.remove('open');
    panel.style.transform = '';
    setTimeout(() => wrap.remove(), 420);
    opts.onClose?.();
  };
  backdrop.addEventListener('click', dismiss);
  close.addEventListener('click', dismiss);
  // drag to dismiss
  let y0 = 0, dy = 0, drag = false;
  const body = panel.querySelector('.sheet-body') as HTMLElement;
  panel.addEventListener('touchstart', e => {
    if (body.contains(e.target as Node) && body.scrollTop > 0) return;
    drag = true; y0 = e.touches[0].clientY; dy = 0; panel.classList.add('dragging');
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!drag) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0) { panel.style.transform = `translateY(${dy}px)`; e.preventDefault(); }
  }, { passive: false });
  panel.addEventListener('touchend', () => {
    if (!drag) return; drag = false; panel.classList.remove('dragging');
    if (dy > 110) dismiss(); else panel.style.transform = '';
  });
  return { dismiss };
}

// ---------- Toast ----------
export function toast(text: string, kind: 'info' | 'good' | 'bad' = 'info') {
  const t = h('div', { class: `toast ${kind}` }, text);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 2200);
}
