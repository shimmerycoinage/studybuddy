export function setGroupNavigation(groupId) {
  if (!Number.isSafeInteger(groupId) || groupId < 1) return;
  document.querySelectorAll('.sidebar__item').forEach(item => {
    if (['#meetings', '#questions', '#materials'].includes(item.hash)) {
      item.hash += '?group=' + groupId;
    }
  });
}
