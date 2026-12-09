const pages = [...document.querySelectorAll('main > section')];
const notesButton = document.querySelector('#show-notes');
const outline = document.querySelector('#outline');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const position = document.querySelector('#position');
const poster = document.querySelector('#poster');
const motion = document.querySelector('#motion-demo');
const fullscreen = document.querySelector('#fullscreen');
let index = 0;
let showNotes = false;
let posterTimer;
function render() {
  if (location.hash === '#criteria') history.replaceState(history.state, '', '#spec');
  const target = location.hash.slice(1);
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  index = Math.max(0, pages.findIndex(page => page.id === target));
  for (const [pageIndex, page] of pages.entries()) {
    page.hidden = pageIndex !== index;
    const note = page.querySelector('.notes');
    if (note) note.hidden = !showNotes;
  }
  const active = pages[index];
  position.textContent = active.dataset.position || 'เลือกคาบ';
  notesButton.disabled = index === 0;
  previous.disabled = index === 0;
  next.disabled = index === pages.length - 1;
  outline.querySelector('[aria-current]')?.removeAttribute('aria-current');
  outline.querySelector(`a[href="#${active.id}"]`)?.setAttribute('aria-current', 'step');
  window.scrollTo(0, 0);
}
function go(offset) {
  const page = pages[index + offset];
  if (page) location.hash = page.id;
}
window.addEventListener('hashchange', render);
previous.addEventListener('click', () => go(-1));
next.addEventListener('click', () => go(1));
document.querySelector('#open-outline').addEventListener('click', () => outline.showModal());
outline.addEventListener('click', event => {
  if (event.target.closest('a[href^="#"]')) outline.close();
});
notesButton.addEventListener('click', () => {
  showNotes = !showNotes;
  notesButton.setAttribute('aria-pressed', String(showNotes));
  pages[index].querySelector('.notes').hidden = !showNotes;
});
fullscreen.hidden = !document.documentElement.requestFullscreen;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    position.textContent = 'ใช้เมนูเต็มจอของเบราว์เซอร์ได้';
  }
});
document.addEventListener('fullscreenchange', () => { fullscreen.textContent = document.fullscreenElement ? 'ออกจากเต็มจอ' : 'เต็มจอ'; });
const posterData = {"a": {"src": "/presentation/poster-festival.webp", "title": "A · เทศกาลครีเอทีฟ", "alt": "จอประกาศผลแบบเทศกาลครีเอทีฟ มะลิได้บัตรของขวัญ"}, "b": {"src": "/presentation/poster-awards.webp", "title": "B · เวทีประกาศรางวัล", "alt": "จอประกาศผลแบบเวทีประกาศรางวัล มะลิได้บัตรของขวัญ"}};
const posterImage = document.querySelector('#poster-img');
const posterTitle = document.querySelector('#poster-title');
for (const button of document.querySelectorAll('[data-poster]')) {
  button.addEventListener('click', async () => {
    const detail = posterData[button.dataset.poster];
    posterImage.src = detail.src;
    posterImage.alt = detail.alt;
    posterTitle.textContent = detail.title;
    try { await posterImage.decode(); } catch { return; }
    if (poster.open) return;
    poster.showModal();
    posterTimer = setTimeout(() => poster.close(), 5000);
  });
}
poster.addEventListener('close', () => clearTimeout(posterTimer));
const motionFrame = motion.querySelector('iframe');
document.querySelector('#open-motion').addEventListener('click', () => {
  if (!motionFrame.hasAttribute('src')) motionFrame.src = '/presentation/motion';
  motion.showModal();
});
document.addEventListener('keydown', event => {
  if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented || document.querySelector('dialog[open]')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
});
render();

const materials = document.querySelector('#materials');
const sheets = materials.querySelectorAll('[data-sheet]');
const copyPrompt = document.querySelector('#copy-prompt');
const copyStatus = document.querySelector('#copy-prompt-status');
let activePrompt;

for (const button of document.querySelectorAll('[data-material]')) {
  button.addEventListener('click', () => {
    for (const sheet of sheets) sheet.hidden = sheet.dataset.sheet !== button.dataset.material;
    activePrompt = materials.querySelector('[data-sheet]:not([hidden]) pre');
    copyPrompt.parentElement.hidden = !activePrompt;
    copyStatus.textContent = '';
    materials.showModal();
  });
}

copyPrompt.addEventListener('click', async () => {
  const prompt = activePrompt;
  if (!prompt) return;
  const text = prompt.textContent.trim();
  let copied;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    if (!materials.open || prompt !== activePrompt) return;
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(prompt);
    selection.removeAllRanges();
    selection.addRange(range);
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    if (copied) selection.removeAllRanges();
  }
  if (materials.open && prompt === activePrompt) {
    copyStatus.textContent = copied ? 'คัดลอกแล้ว' : 'เลือกข้อความไว้แล้ว กดคัดลอกได้เลย';
  }
});
