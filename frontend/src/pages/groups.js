import { requireAuth, logout } from '../utils/auth.js';
console.log('groups.js загружен');
document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('logout-btn');
  if (btn) {
    btn.addEventListener('click', logout);
  }

  const sections = {
    groups: { title: 'Мои группы', placeholder: 'Страница групп (заглушка). Здесь будет список групп.' },
    materials: { title: 'Материалы', placeholder: 'Раздел материалов будет доступен здесь.' },
    questions: { title: 'Вопросы', placeholder: 'Раздел вопросов будет доступен здесь.' },
    meetings: { title: 'Встречи', placeholder: 'Раздел встреч будет доступен здесь.' },
    assistant: { title: 'Ассистент', placeholder: 'Раздел ассистента будет доступен здесь.' },
  };
  const navItems = document.querySelectorAll('[data-section]');
  const title = document.getElementById('section-title');
  const placeholder = document.getElementById('section-placeholder');

  navItems.forEach((item) => {
    item.addEventListener('click', (event) => {
      event.preventDefault();
      const section = sections[item.dataset.section];
      if (!section) return;

      navItems.forEach((navItem) => navItem.removeAttribute('aria-current'));
      item.setAttribute('aria-current', 'page');
      title.textContent = section.title;
      placeholder.textContent = section.placeholder;
      window.history.replaceState(null, '', `#${item.dataset.section}`);
    });
  });
});
