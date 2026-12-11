const platforms = [
  { id: 'mac-arm64', name: 'macOS', detail: 'Apple Silicon', icon: '◉' },
  { id: 'mac-x64', name: 'macOS', detail: 'Intel', icon: '◉' },
  { id: 'win-x64', name: 'Windows', detail: '64-bit', icon: '▦' },
  { id: 'linux-x64', name: 'Linux', detail: '64-bit AppImage', icon: '⌘' }
];
const cards = document.getElementById('download-cards');
function card(platform, entry) {
  const article = document.createElement('article');
  article.className = 'download-card' + (entry ? ' ready' : ' unavailable');
  const top = document.createElement('div'); top.className = 'download-card-top';
  const icon = document.createElement('span'); icon.className = 'platform-icon'; icon.textContent = platform.icon;
  const badge = document.createElement('span'); badge.className = 'platform-badge'; badge.textContent = entry ? 'AVAILABLE' : 'BUILD PENDING';
  top.append(icon, badge);
  const title = document.createElement('h3'); title.textContent = platform.name;
  const detail = document.createElement('p'); detail.textContent = platform.detail;
  const action = entry ? document.createElement('a') : document.createElement('span');
  action.className = 'download-action';
  if (entry) { action.href = entry.url; action.setAttribute('download', ''); action.setAttribute('aria-label', `Download Lantern for ${platform.name} ${platform.detail}`); }
  action.textContent = entry ? `${entry.label || 'Download installer'} ↗` : 'Installer not uploaded yet';
  article.append(top, title, detail, action);
  return article;
}
const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('visible'); observer.unobserve(entry.target); } }), { threshold: .12 }) : null;
document.querySelectorAll('.step, .feature-copy, .privacy-grid > div').forEach(node => observer ? observer.observe(node) : node.classList.add('visible'));
const available = window.LANTERN_DOWNLOADS || {};
cards.replaceChildren(...platforms.map(platform => card(platform, available[platform.id])));
cards.querySelectorAll('.download-card').forEach(node => observer ? observer.observe(node) : node.classList.add('visible'));
