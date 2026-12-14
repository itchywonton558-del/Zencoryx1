const filters = document.querySelectorAll('[data-filter]');
function setTopic(topic) {
  filters.forEach(button => button.classList.toggle('selected', button.dataset.filter === topic));
  document.querySelector('#empty-title').textContent = topic === 'All topics' ? 'No verified markets to display' : `No verified ${topic.toLowerCase()} markets to display`;
}
filters.forEach(button => button.addEventListener('click', () => setTopic(button.dataset.filter)));
document.querySelectorAll('[data-topic]').forEach(link => link.addEventListener('click', () => setTopic(link.dataset.topic)));
document.querySelectorAll('.range button').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.range button').forEach(item => item.classList.remove('chosen'));
  button.classList.add('chosen');
}));
