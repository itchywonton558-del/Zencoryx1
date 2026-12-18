(() => {
  const search = document.getElementById('library-search');
  const category = document.getElementById('category-filter');
  const count = document.getElementById('result-count');
  const noResults = document.getElementById('no-results');
  const rows = [...document.querySelectorAll('#evidence-table tbody tr')];
  if (!search || !category || !count || !noResults || rows.length === 0) return;

  function updateRows() {
    const query = search.value.trim().toLowerCase();
    const selectedCategory = category.value;
    let visible = 0;
    for (const row of rows) {
      const text = `${row.dataset.search || ''} ${row.textContent || ''}`.toLowerCase();
      const matchesCategory = selectedCategory === 'all' || row.dataset.category === selectedCategory;
      const matchesQuery = query === '' || text.includes(query);
      row.hidden = !(matchesCategory && matchesQuery);
      if (!row.hidden) visible += 1;
    }
    count.textContent = `Showing ${visible} of ${rows.length} entries`;
    noResults.hidden = visible !== 0;
  }

  search.addEventListener('input', updateRows);
  category.addEventListener('change', updateRows);
  updateRows();
})();
