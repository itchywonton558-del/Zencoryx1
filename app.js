// Intentionally no fabricated market data. This preview stays empty until a verified service populates it.
const topics = ['Gas prices', 'Elections', 'Culture', 'Crypto', 'Golf'];
const tableBody = document.getElementById('marketRows');
const topicFilter = document.getElementById('topicFilter');
function renderMarkets() {
  const selected = topicFilter.value;
  tableBody.replaceChildren();
  const visible = selected === 'all' ? topics : topics.filter(topic => topic === selected);
  visible.forEach(topic => {
    const row = document.createElement('tr');
    [topic, '—', '—', '—', '—', 'Not connected'].forEach((value, index) => {
      const cell = document.createElement('td');
      cell.textContent = value;
      if (index === 0) cell.style.color = '#e9edf4';
      row.appendChild(cell);
    });
    tableBody.appendChild(row);
  });
}
topicFilter.addEventListener('change', renderMarkets);
document.querySelectorAll('.topic-grid a').forEach(link => link.addEventListener('click', () => {
  topicFilter.value = link.dataset.topic;
  renderMarkets();
}));
renderMarkets();
