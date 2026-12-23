import {flushSync} from 'react-dom';
import type {MouseEvent} from 'react';

export function revealTheme(event: MouseEvent<HTMLButtonElement>, apply: () => void) {
  const root = document.documentElement;
  if (!document.startViewTransition || root.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply();
    return;
  }
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.detail ? event.clientX : box.left + box.width / 2;
  const y = event.detail ? event.clientY : box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.style.setProperty('--reveal-origin', x + 'px ' + y + 'px');
  root.style.setProperty('--reveal-radius', radius + 'px');
  document.startViewTransition(() => flushSync(apply));
}
