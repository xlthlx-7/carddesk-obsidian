const expandButton = document.getElementById('expand-note');
const childNote = document.getElementById('child-note');
const hint = document.getElementById('demo-hint');

expandButton.addEventListener('click', () => {
  const isOpen = expandButton.getAttribute('aria-expanded') === 'true';
  expandButton.setAttribute('aria-expanded', String(!isOpen));
  childNote.hidden = isOpen;
  expandButton.querySelector('span').textContent = isOpen ? '＋' : '−';
  hint.textContent = isOpen
    ? '试着点击紫色链接，展开一个想法。'
    : '上下文留在原处。再次点击，即可收起。';
});
