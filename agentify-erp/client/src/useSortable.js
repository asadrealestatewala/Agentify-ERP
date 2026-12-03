import { useCallback, useState } from 'react';

/**
 * Drag to reorder a list of string ids. Works with a mouse, a finger (pointer events, no library) and the keyboard
 * (focus the handle and press the up/down arrow keys). Spread `rowProps(id)` on each row and `handleProps(id, label)` on its grip.
 */
export function useSortable(list, setList, group) {
  const [drag, setDrag] = useState(null);
  const move = useCallback((id, to) => setList((l) => {
    const from = l.indexOf(id);
    if (from < 0 || to < 0 || to >= l.length || from === to) return l;
    const n = [...l]; n.splice(from, 1); n.splice(to, 0, id); return n;
  }), [setList]);
  const handleProps = (id, label) => ({
    type: 'button',
    className: 'sort-handle',
    'aria-label': `Move ${label}. Use the up and down arrow keys.`,
    title: 'Drag to move',
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
      setDrag(id);
    },
    onPointerMove: (e) => {
      if (drag !== id) return;
      // near the top or bottom edge of a scrolling list (the dialog body), keep scrolling so far-away rows can be reached
      let box = e.currentTarget.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      if (box) {
        const r = box.getBoundingClientRect(), edge = 48;
        if (e.clientY < r.top + edge) box.scrollTop -= 14; else if (e.clientY > r.bottom - edge) box.scrollTop += 14;
      }
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest(`[data-sort-row="${group}"]`);
      const over = row?.getAttribute('data-sort-id');
      if (over && over !== id) move(id, list.indexOf(over));
    },
    onPointerUp: () => setDrag(null),
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      move(id, list.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
      const btn = e.currentTarget; requestAnimationFrame(() => btn.focus());
    },
  });
  const rowProps = (id) => ({ 'data-sort-row': group, 'data-sort-id': id, 'data-dragging': drag === id ? 'true' : undefined });
  return { handleProps, rowProps, dragging: drag, move };
}
