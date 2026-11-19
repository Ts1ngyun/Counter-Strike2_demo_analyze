import {useEffect, useRef} from 'react';

// One visual hint for icon controls, including lazily mounted pages and portals.
// Assistive technology gets the same name directly from the control.
export default function ControlHint() {
  const tip = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = tip.current!;
    let target: HTMLElement | null = null;
    let timer: number;
    const clear = () => {
      clearTimeout(timer);
      target = null;
      el.hidden = true;
    };
    const enter = (event: Event) => {
      if (event instanceof PointerEvent && event.pointerType === 'touch') return;
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>('button[aria-label]:enabled') : null;
      if (button === target) return;
      clear();
      if (!button || button.hasAttribute('title') || button.matches('.explain-trigger')) return;
      const visibleLabel = button.innerText.trim();
      if (visibleLabel && /[\p{L}\p{N}]/u.test(visibleLabel)) return;
      target = button;
      timer = window.setTimeout(() => {
        if (!button.isConnected) return;
        el.textContent = button.getAttribute('aria-label');
        el.hidden = false;
        const box = button.getBoundingClientRect();
        const left = box.left + (box.width - el.offsetWidth) / 2;
        el.style.left = Math.max(6, Math.min(left, innerWidth - el.offsetWidth - 6)) + 'px';
        el.style.top = (box.bottom + el.offsetHeight + 8 <= innerHeight ? box.bottom + 6 : box.top - el.offsetHeight - 6) + 'px';
      }, 450);
    };
    const leave = (event: MouseEvent | FocusEvent) => {
      if (target && (!(event.relatedTarget instanceof Node) || !target.contains(event.relatedTarget))) clear();
    };
    document.addEventListener('pointerover', enter);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusin', enter);
    document.addEventListener('focusout', leave);
    const cancel = ['pointerdown', 'keydown', 'scroll', 'resize'] as const;
    cancel.forEach(name => window.addEventListener(name, clear, true));
    return () => {
      clear();
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusin', enter);
      document.removeEventListener('focusout', leave);
      cancel.forEach(name => window.removeEventListener(name, clear, true));
    };
  }, []);
  return <span className="control-hint" aria-hidden="true" hidden ref={tip}/>;
}
