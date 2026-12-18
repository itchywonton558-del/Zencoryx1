/* session 043a4aeb — progressive enhancement: filter/sort static tables.
   Pages are fully readable without JS; this only adds interactivity. */
(function () {
  'use strict';

  function cellText(row, idx) {
    const c = row.cells[idx];
    return c ? c.textContent.trim() : '';
  }

  function sortTable(table, idx, numeric) {
    const tbody = table.tBodies[0];
    if (!tbody) return;
    const rows = Array.from(tbody.rows);
    const cur = table.dataset.sortDir === 'asc' && Number(table.dataset.sortCol) === idx ? 'desc' : 'asc';
    rows.sort((a, b) => {
      const av = cellText(a, idx);
      const bv = cellText(b, idx);
      let cmp;
      if (numeric) {
        const an = parseFloat(av.replace(/[^0-9.\-]/g, ''));
        const bn = parseFloat(bv.replace(/[^0-9.\-]/g, ''));
        cmp = (isNaN(an) ? -Infinity : an) - (isNaN(bn) ? -Infinity : bn);
      } else {
        cmp = av.localeCompare(bv);
      }
      return cur === 'asc' ? cmp : -cmp;
    });
    rows.forEach((r) => tbody.appendChild(r));
    table.dataset.sortDir = cur;
    table.dataset.sortCol = String(idx);
  }

  function wireSortables() {
    document.querySelectorAll('table.sortable').forEach((table) => {
      const heads = table.tHead ? Array.from(table.tHead.rows[0].cells) : [];
      heads.forEach((th, idx) => {
        th.style.cursor = 'pointer';
        th.title = 'Click to sort';
        th.addEventListener('click', () => {
          const numeric = th.classList.contains('num');
          sortTable(table, idx, numeric);
        });
      });
    });
  }

  function wireFilters() {
    document.querySelectorAll('[data-filter-table]').forEach((input) => {
      const table = document.getElementById(input.dataset.filterTable);
      if (!table || !table.tBodies[0]) return;
      input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        Array.from(table.tBodies[0].rows).forEach((row) => {
          row.style.display = !q || row.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      });
    });
    document.querySelectorAll('[data-filter-select]').forEach((sel) => {
      const table = document.getElementById(sel.dataset.filterSelect);
      const col = Number(sel.dataset.filterCol || 0);
      if (!table || !table.tBodies[0]) return;
      sel.addEventListener('change', () => {
        const v = sel.value;
        Array.from(table.tBodies[0].rows).forEach((row) => {
          const cell = cellText(row, col);
          row.style.display = !v || cell === v || cell.startsWith(v) ? '' : 'none';
        });
      });
    });
  }

  function markExternal() {
    document.querySelectorAll('a[href^="http"]').forEach((a) => {
      if (!a.hostname.endsWith('github.io') && !a.hostname.endsWith('github.com')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    wireSortables();
    wireFilters();
    markExternal();
  });
})();
