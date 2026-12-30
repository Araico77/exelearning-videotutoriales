(function () {
  const input = document.getElementById('search-input');
  const cards = Array.from(document.querySelectorAll('.video-card'));
  const status = document.getElementById('search-status');
  const empty = document.getElementById('empty-state');

  if (!input) return;

  function filterCards() {
    const q = input.value.trim().toLowerCase();
    let visible = 0;
    cards.forEach((card) => {
      const text = (card.dataset.search || card.textContent || '').toLowerCase();
      const show = !q || text.includes(q);
      card.hidden = !show;
      if (show) visible += 1;
    });
    if (empty) empty.hidden = visible > 0;
    if (status) {
      status.textContent =
        visible === 1
          ? 'Mostrando 1 videotutorial.'
          : `Mostrando ${visible} videotutoriales.`;
    }
  }

  input.addEventListener('input', filterCards);
  filterCards();
})();
