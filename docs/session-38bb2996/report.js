// Small client-side enhancement for the session-38bb2996 verification report.
// It only filters existing, source-linked table rows; it never invents or fills data.
(function () {
  'use strict';
  const inputs = document.querySelectorAll('input[data-filter-table]');
  for (const input of inputs) {
    const table = document.getElementById(input.getAttribute('data-filter-table'));
    if (!table) continue;
    input.addEventListener('input', function () {
      const query = this.value.trim().toLowerCase();
      const rows = table.querySelectorAll('tbody tr');
      for (const row of rows) {
        const text = (row.textContent || '').toLowerCase();
        row.hidden = Boolean(query) && !text.includes(query);
      }
    });
  }
})();
