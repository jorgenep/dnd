'use strict';

/**
 * Panel resizer — allows dragging the handles between the left/right sidebars
 * and the canvas area. Widths are persisted to localStorage.
 */
(function initResizers() {
  const MIN_W    = 160;
  const MAX_W    = 580;
  const LS_LEFT  = 'vtt-sidebar-w';
  const LS_RIGHT = 'vtt-rightpanel-w';

  function applyStored(panel, lsKey, fallback) {
    const saved = parseInt(localStorage.getItem(lsKey), 10);
    panel.style.width = (saved > 0 ? Math.min(MAX_W, Math.max(MIN_W, saved)) : fallback) + 'px';
  }

  /**
   * Wire up a resize handle.
   * @param {HTMLElement} handle   - the drag target div
   * @param {HTMLElement} panel    - the panel whose width changes
   * @param {string}      lsKey   - localStorage key
   * @param {'left'|'right'} side - 'left' → dragging right widens, 'right' → dragging left widens
   */
  function makeResizer(handle, panel, lsKey, side) {
    handle.addEventListener('mousedown', startDrag);
    handle.addEventListener('touchstart', e => {
      startDrag({ clientX: e.touches[0].clientX, preventDefault: () => e.preventDefault() });
    }, { passive: false });

    function startDrag(e) {
      e.preventDefault();
      handle.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const startX = e.clientX;
      const startW = panel.getBoundingClientRect().width;

      function onMove(ev) {
        const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
        const dx = clientX - startX;
        const newW = Math.min(MAX_W, Math.max(MIN_W,
          side === 'left' ? startW + dx : startW - dx
        ));
        panel.style.width = newW + 'px';
        localStorage.setItem(lsKey, newW);
      }

      function onUp() {
        handle.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onUp);
      }

      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const sidebar      = document.querySelector('.sidebar');
    const rightPanel   = document.querySelector('.right-panel');
    const resizerLeft  = document.getElementById('resizer-left');
    const resizerRight = document.getElementById('resizer-right');

    if (sidebar && resizerLeft) {
      applyStored(sidebar, LS_LEFT, 220);
      makeResizer(resizerLeft, sidebar, LS_LEFT, 'left');
    }
    if (rightPanel && resizerRight) {
      applyStored(rightPanel, LS_RIGHT, 220);
      makeResizer(resizerRight, rightPanel, LS_RIGHT, 'right');
    }

    // ── Collapsible sections ──────────────────────────────────────────────
    const LS_COLLAPSED = 'vtt-collapsed-sections';

    function loadCollapsed() {
      try { return new Set(JSON.parse(localStorage.getItem(LS_COLLAPSED) || '[]')); }
      catch { return new Set(); }
    }
    function saveCollapsed(set) {
      localStorage.setItem(LS_COLLAPSED, JSON.stringify([...set]));
    }

    const collapsed = loadCollapsed();

    function collapseSection(section, h3) {
      section.classList.add('collapsed');
      // Measure the h3 + vertical padding and lock the height so the box shrinks
      const style = getComputedStyle(section);
      const pt = parseFloat(style.paddingTop) || 0;
      const pb = parseFloat(style.paddingBottom) || 0;
      section.style.height = (h3.offsetHeight + pt + pb) + 'px';
    }

    function expandSection(section) {
      section.classList.remove('collapsed');
      section.style.height = '';
    }

    document.querySelectorAll('.sidebar-section[data-collapse-id]').forEach(section => {
      const id = section.dataset.collapseId;

      // Bind click on h3 header only
      const h3 = section.querySelector(':scope > h3');
      if (!h3) return;

      // Restore saved state after layout so offsetHeight is accurate
      if (collapsed.has(id)) collapseSection(section, h3);

      h3.addEventListener('click', () => {
        if (section.classList.contains('collapsed')) {
          expandSection(section);
          collapsed.delete(id);
        } else {
          collapseSection(section, h3);
          collapsed.add(id);
        }
        saveCollapsed(collapsed);
      });
    });
  });
})();
