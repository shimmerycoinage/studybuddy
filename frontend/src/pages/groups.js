import { mountDashboard } from '../components/dashboard.jsx';
import {
  createGroup,
  deleteGroup,
  getCurrentUser,
  getMyGroups,
  joinGroup,
  leaveGroup,
} from '../api/groups-api.js';
import { isAuthenticated, logout, requireAuth } from '../utils/auth.js';
import { getGroupDetails, getGroupMembers, removeGroupMember } from '../api/group-members-api.js';
import { initializeMeetings } from './meetings-ui.js';

document.addEventListener('DOMContentLoaded', () => {
  if (!isAuthenticated()) {
    requireAuth();
    return;
  }

  initializeMeetings();

  const navItems = document.querySelectorAll('[data-section]');
  const title = document.getElementById('section-title');
  const description = document.getElementById('section-description');
  const groupsLayout = document.getElementById('groups-layout');
  const dashboard = document.getElementById('dashboard');
  const renderDashboard = mountDashboard(dashboard);
  const meetingsSection = document.getElementById('meetings-section');
  const statusRegion = document.getElementById('groups-status');
  const groupsGrid = document.getElementById('groups-grid');
  const groupsSearch = document.getElementById('groups-search');
  const dialog = document.getElementById('group-dialog');
  const dialogTitle = document.getElementById('group-dialog-title');
  const dialogChoices = document.getElementById('group-dialog-choices');
  const createForm = document.getElementById('create-group-form');
  const joinForm = document.getElementById('join-group-form');
  const dialogSuccess = document.getElementById('group-dialog-success');
  const membersDialog = document.getElementById('members-dialog');
  const membersDialogGroupName = document.getElementById('members-dialog-group-name');
  const membersInviteCode = document.getElementById('members-invite-code');
  const copyInviteCodeButton = document.getElementById('copy-invite-code');
  const membersDialogFeedback = document.getElementById('members-dialog-feedback');
  const membersCount = document.getElementById('members-count');
  const membersStatus = document.getElementById('members-status');
  const membersList = document.getElementById('members-list');
  const memberConfirmation = document.getElementById('member-confirmation');
  const memberConfirmationMessage = document.getElementById('member-confirmation-message');
  const memberConfirmationError = document.getElementById('member-confirmation-error');
  const confirmMemberRemovalButton = document.getElementById('confirm-member-removal');
  const groupActionDialog = document.getElementById('group-action-dialog');
  const groupActionTitle = document.getElementById('group-action-title');
  const groupActionDescription = document.getElementById('group-action-description');
  const groupActionTransferField = document.getElementById('group-action-transfer-field');
  const groupActionNewOwner = document.getElementById('group-action-new-owner');
  const groupActionTransferHelp = document.getElementById('group-action-transfer-help');
  const groupActionError = document.getElementById('group-action-error');
  const confirmGroupActionButton = document.getElementById('confirm-group-action');

  const sections = {
    groups: { title: 'Мои группы', description: 'Учитесь вместе и планируйте занятия' },
    materials: { title: 'Материалы', description: 'Материалы ваших учебных групп' },
    questions: { title: 'Вопросы', description: 'Обсуждайте учебные вопросы вместе' },
    meetings: { title: 'Встречи', description: 'Планируйте совместные занятия' },
    assistant: { title: 'Ассистент', description: 'План подготовки к занятию' },
  };

  let signedInUser = null;
  let activeManagedGroup = null;
  let activeGroupRole = 'member';
  let memberRequestSequence = 0;
  let pendingRemoval = null;
  let pendingGroupAction = null;
  let groupActionRequestSequence = 0;

  document.getElementById('logout-btn').addEventListener('click', logout);

  groupsSearch.addEventListener('input', () => {
    const query = groupsSearch.value.trim().toLocaleLowerCase('ru-RU');
    const cards = [...groupsGrid.querySelectorAll('.group-card')];
    let matches = 0;
    cards.forEach((card) => {
      const visible = card.textContent.toLocaleLowerCase('ru-RU').includes(query);
      card.hidden = !visible;
      if (visible) matches += 1;
    });
    let empty = groupsGrid.querySelector('.groups-search__empty');
    if (query && cards.length && matches === 0) {
      if (!empty) {
        empty = document.createElement('p');
        empty.className = 'groups-search__empty';
        empty.textContent = 'Ничего не найдено';
        empty.setAttribute('role', 'status');
        groupsGrid.prepend(empty);
      }
      empty.hidden = false;
    } else if (empty) {
      empty.remove();
    }
  });

  let groupList = null;
  let groupsFailed = false;

  function showSection() {
    const [key, search] = location.hash.slice(1).split('?');
    const sectionKey = Object.hasOwn(sections, key) ? key : 'groups';
    const section = sections[sectionKey];

    navItems.forEach((item) => {
      if (item.dataset.section === sectionKey) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });

    title.textContent = section.title;
    document.title = section.title + ' · StudyBuddy';
    description.textContent = section.description;

    const isGroups = sectionKey === 'groups';
    const isMeetings = sectionKey === 'meetings';

    groupsLayout.hidden = !isGroups;
    groupsSearch.closest('label').hidden = !isGroups;
    document.getElementById('create-group-top').hidden = !isGroups;

    meetingsSection.hidden = !isMeetings;
    dashboard.hidden = isGroups || isMeetings;

    if (!isGroups && !isMeetings) {
      renderDashboard({
        section: sectionKey,
        selected: new URLSearchParams(search).get('group'),
        groups: groupList,
        failed: groupsFailed,
        retry: loadGroups,
      });
    }
  }


  window.addEventListener('hashchange', showSection);

  function initials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toLocaleUpperCase('ru-RU') || '?';
  }

  function memberLabel(count) {
    const lastTwo = count % 100;
    const last = count % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${count} участников`;
    if (last === 1) return `${count} участник`;
    if (last >= 2 && last <= 4) return `${count} участника`;
    return `${count} участников`;
  }

  function closeGroupMenus(except = null) {
    groupsGrid.querySelectorAll('.group-card__menu').forEach((menu) => {
      if (menu === except) return;
      const trigger = menu.querySelector('.group-card__menu-trigger');
      const list = menu.querySelector('.group-card__menu-list');
      list.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
    });
  }

  function createGroupMenu(group) {
    const menu = document.createElement('div');
    menu.className = 'group-card__menu';

    const trigger = document.createElement('button');
    trigger.className = 'group-card__menu-trigger';
    trigger.type = 'button';
    trigger.textContent = '⋯';
    trigger.setAttribute('aria-label', `Действия с группой «${group.name}»`);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');

    const list = document.createElement('div');
    list.className = 'group-card__menu-list';
    list.setAttribute('role', 'menu');
    list.hidden = true;

    const addAction = (label, handler, destructive = false) => {
      const button = document.createElement('button');
      button.className = `group-card__menu-item${destructive ? ' group-card__menu-item--danger' : ''}`;
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = label;
      button.addEventListener('click', () => {
        closeGroupMenus();
        handler();
      });
      list.append(button);
    };

    addAction('Участники', () => openMembersDialog(group));
    addAction('Выйти из группы', () => openGroupActionDialog('leave', group));
    if (group.my_role === 'owner') {
      addAction('Удалить группу', () => openGroupActionDialog('delete', group), true);
    }

    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      const willOpen = list.hidden;
      closeGroupMenus(menu);
      list.hidden = !willOpen;
      trigger.setAttribute('aria-expanded', String(willOpen));
    });

    menu.append(trigger, list);
    return menu;
  }

  function makeGroupCard(group, currentUser) {
    const card = document.createElement('article');
    card.className = 'group-card';

    const top = document.createElement('div');
    top.className = 'group-card__topline';
    const mark = document.createElement('span');
    mark.className = 'group-card__mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = initials(group.name);
    const titleElement = document.createElement('h2');
    titleElement.className = 'group-card__title';
    const groupLink = document.createElement('a');
    groupLink.className = 'group-card__link';
    groupLink.href = `/src/pages/group.html?id=${encodeURIComponent(group.id)}`;
    groupLink.textContent = group.name;
    titleElement.append(groupLink);
    top.append(mark, titleElement, createGroupMenu(group));
    card.append(top);

    if (group.description) {
      const descriptionElement = document.createElement('p');
      descriptionElement.className = 'group-card__description';
      descriptionElement.textContent = group.description;
      card.append(descriptionElement);
    }

    const memberRow = document.createElement('div');
    memberRow.className = 'group-card__member-row';
    memberRow.setAttribute('aria-label', memberLabel(group.member_count));
    const avatars = document.createElement('span');
    avatars.className = 'group-card__avatars';
    if (currentUser?.name) {
      const avatar = document.createElement('span');
      avatar.className = `group-avatar group-avatar--tone-${(group.id % 3) + 1}`;
      avatar.title = `${currentUser.name} — вы`;
      avatar.setAttribute('aria-label', `Вы, ${currentUser.name}`);
      avatar.textContent = initials(currentUser.name);
      avatars.append(avatar);
    }
    const otherMembers = Math.max(0, group.member_count - (currentUser?.name ? 1 : 0));
    if (otherMembers > 0) {
      const countAvatar = document.createElement('span');
      countAvatar.className = 'group-avatar group-avatar--count';
      countAvatar.setAttribute('aria-hidden', 'true');
      countAvatar.textContent = otherMembers > 99 ? '99+' : `+${otherMembers}`;
      avatars.append(countAvatar);
    }
    memberRow.append(avatars);
    const countText = document.createElement('span');
    countText.className = 'group-card__member-count';
    countText.textContent = memberLabel(group.member_count);
    memberRow.append(countText);
    card.append(memberRow);

    const meeting = document.createElement('p');
    meeting.className = 'group-card__meeting';
    const meetingMark = document.createElement('span');
    meetingMark.className = 'group-card__meeting-mark';
    meetingMark.setAttribute('aria-hidden', 'true');
    meetingMark.textContent = '◷';
    const meetingText = document.createElement('span');
    meetingText.dataset.meetingGroup = group.id;
    meeting.append(meetingMark, meetingText);
    card.append(meeting);

    return card;
  }

  function setGroupActionError(message) {
    groupActionError.textContent = message;
    groupActionError.hidden = !message;
  }

  async function openGroupActionDialog(action, group) {
    const sequence = ++groupActionRequestSequence;
    pendingGroupAction = { action, group };
    setGroupActionError('');
    groupActionTransferField.hidden = true;
    groupActionNewOwner.replaceChildren();
    groupActionNewOwner.disabled = false;
    groupActionTransferHelp.classList.remove('group-action-dialog__help--warning');
    confirmGroupActionButton.disabled = false;
    confirmGroupActionButton.classList.toggle('btn-danger', action === 'delete');

    if (action === 'delete') {
      groupActionTitle.textContent = 'Удалить группу?';
      groupActionDescription.textContent =
        `Группа «${group.name}» будет удалена вместе с материалами, конспектами, вопросами, ответами и встречами. Это действие нельзя отменить.`;
      confirmGroupActionButton.textContent = 'Удалить группу';
    } else {
      groupActionTitle.textContent = 'Выйти из группы?';
      groupActionDescription.textContent =
        `Вы потеряете доступ к материалам, конспектам, вопросам и встречам группы «${group.name}».`;
      confirmGroupActionButton.textContent = 'Выйти из группы';

      if (group.my_role === 'owner') {
        groupActionDescription.textContent =
          `Перед выходом из группы «${group.name}» нужно передать права владельца одному из участников.`;
        groupActionTransferField.hidden = false;
        groupActionNewOwner.disabled = true;
        groupActionNewOwner.add(new Option('Загружаем участников…', ''));
        groupActionTransferHelp.textContent = 'Выберите участника, который станет новым владельцем.';
        confirmGroupActionButton.disabled = true;

        groupActionDialog.showModal();
        try {
          const members = await getGroupMembers(group.id);
          if (sequence !== groupActionRequestSequence) return;
          const candidates = members.filter(
            (member) => member.user_id !== signedInUser?.id && member.role === 'member',
          );
          groupActionNewOwner.replaceChildren();
          groupActionNewOwner.add(new Option('Выберите участника', ''));

          candidates.forEach((member) => {
            groupActionNewOwner.add(new Option(
              member.name?.trim() || `Участник #${member.user_id}`,
              String(member.user_id),
            ));
          });

          if (candidates.length === 0) {
            groupActionNewOwner.disabled = true;
            groupActionTransferHelp.textContent =
              'Вы единственный участник. Пригласите кого-нибудь, чтобы передать права, или удалите группу.';
            groupActionTransferHelp.classList.add('group-action-dialog__help--warning');
          } else {
            groupActionNewOwner.disabled = false;
            groupActionTransferHelp.textContent =
              'После передачи прав вы выйдете из группы, а выбранный участник станет владельцем.';
          }
        } catch (error) {
          if (sequence !== groupActionRequestSequence) return;
          groupActionTransferHelp.textContent =
            error.message || 'Не удалось загрузить участников группы.';
        }
      }
    }

    if (!groupActionDialog.open) groupActionDialog.showModal();
  }

  async function confirmGroupAction() {
    if (!pendingGroupAction) return;
    const { action, group } = pendingGroupAction;
    const newOwnerId = group.my_role === 'owner'
      ? Number(groupActionNewOwner.value) || null
      : null;

    if (action === 'leave' && group.my_role === 'owner' && !newOwnerId) {
      setGroupActionError('Выберите участника, которому будут переданы права владельца.');
      return;
    }

    confirmGroupActionButton.disabled = true;
    const originalText = action === 'delete' ? 'Удаляем…' : 'Выходим…';
    confirmGroupActionButton.textContent = originalText;
    setGroupActionError('');

    try {
      if (action === 'delete') {
        await deleteGroup(group.id);
      } else {
        await leaveGroup(group.id, newOwnerId);
      }
      pendingGroupAction = null;
      groupActionDialog.close();
      await loadGroups();
    } catch (error) {
      setGroupActionError(error.message || 'Не удалось выполнить действие с группой.');
    } finally {
      confirmGroupActionButton.disabled = false;
      if (pendingGroupAction?.action === 'delete') {
        confirmGroupActionButton.textContent = 'Удалить группу';
      } else {
        confirmGroupActionButton.textContent = 'Выйти из группы';
      }
    }
  }

  function showMembersStatus(message, { error = false, retry = false } = {}) {
    membersStatus.replaceChildren();
    membersStatus.className = `members-status${error ? ' members-status--error' : ''}`;
    membersStatus.setAttribute('aria-busy', 'false');
    membersStatus.hidden = false;
    const text = document.createElement('p');
    text.textContent = message;
    membersStatus.append(text);
    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', loadManagedGroup);
      membersStatus.append(button);
    }
  }

  function renderMembers(members, groupDetails) {
    membersList.replaceChildren();
    membersCount.textContent = memberLabel(members.length);
    members.forEach((member) => {
      const row = document.createElement('li');
      row.className = 'member-row';

      const displayName = member.name?.trim() || `Участник #${member.user_id}`;
      const avatar = document.createElement('span');
      avatar.className = 'member-row__avatar';
      avatar.textContent = initials(member.name);
      avatar.setAttribute('aria-hidden', 'true');

      const identity = document.createElement('div');
      identity.className = 'member-row__identity';
      const name = document.createElement('p');
      name.className = 'member-row__name';
      name.textContent = member.user_id === signedInUser?.id ? `${displayName} (вы)` : displayName;
      const role = document.createElement('span');
      role.className = `member-row__role${member.role === 'owner' ? ' member-row__role--owner' : ''}`;
      role.textContent = member.role === 'owner' ? 'Владелец' : 'Участник';
      identity.append(name, role);

      row.append(avatar, identity);
      if (groupDetails.my_role === 'owner' && member.role !== 'owner' && member.user_id !== signedInUser?.id) {
        const removeButton = document.createElement('button');
        removeButton.className = 'member-row__remove';
        removeButton.type = 'button';
        removeButton.textContent = 'Удалить';
        removeButton.setAttribute('aria-label', `Удалить участника ${displayName}`);
        removeButton.addEventListener('click', () => openMemberConfirmation(member));
        row.append(removeButton);
      }
      membersList.append(row);
    });
    membersStatus.hidden = true;
    membersList.hidden = false;
  }

  async function loadManagedGroup() {
    if (!activeManagedGroup) return false;
    const sequence = ++memberRequestSequence;
    membersList.hidden = true;
    membersStatus.hidden = false;
    membersStatus.className = 'members-status';
    membersStatus.setAttribute('aria-busy', 'true');
    membersStatus.textContent = 'Загружаем участников…';
    copyInviteCodeButton.disabled = true;
    membersDialogFeedback.hidden = true;
    try {
      const [groupDetails, members, user] = await Promise.all([
        getGroupDetails(activeManagedGroup.id),
        getGroupMembers(activeManagedGroup.id),
        getCurrentUser().catch(() => signedInUser),
      ]);
      if (sequence !== memberRequestSequence) return false;
      if (!Array.isArray(members)) throw new Error('Сервер вернул некорректный список участников.');
      signedInUser = user || signedInUser;
      activeGroupRole = groupDetails.my_role;
      membersDialogGroupName.textContent = groupDetails.name;
      membersInviteCode.textContent = groupDetails.invite_code || 'Код приглашения недоступен';
      copyInviteCodeButton.disabled = !groupDetails.invite_code;
      copyInviteCodeButton.hidden = !groupDetails.invite_code;
      renderMembers(members, groupDetails);
      return true;
    } catch (error) {
      if (sequence !== memberRequestSequence) return false;
      copyInviteCodeButton.disabled = true;
      showMembersStatus(error.message || 'Не удалось загрузить участников группы.', { error: true, retry: true });
      return false;
    }
  }

  function openMembersDialog(group) {
    activeManagedGroup = group;
    activeGroupRole = 'member';
    pendingRemoval = null;
    memberConfirmation.hidden = true;
    membersDialogGroupName.textContent = group.name;
    membersInviteCode.textContent = 'Загружаем…';
    copyInviteCodeButton.hidden = false;
    membersDialog.showModal();
    loadManagedGroup();
  }

  function openMemberConfirmation(member) {
    pendingRemoval = member;
    const name = member.name?.trim() || `Участник #${member.user_id}`;
    memberConfirmationMessage.textContent = `Удалить ${name} из группы «${membersDialogGroupName.textContent}»? Участник потеряет доступ к материалам и обсуждениям группы.`;
    memberConfirmationError.hidden = true;
    memberConfirmation.hidden = false;
    document.getElementById('cancel-member-removal').focus();
  }

  async function confirmMemberRemoval() {
    if (!pendingRemoval || activeGroupRole !== 'owner') return;
    confirmMemberRemovalButton.disabled = true;
    confirmMemberRemovalButton.textContent = 'Удаляем…';
    memberConfirmationError.hidden = true;
    try {
      await removeGroupMember(activeManagedGroup.id, pendingRemoval.user_id);
      pendingRemoval = null;
      memberConfirmation.hidden = true;
      await loadManagedGroup();
      await loadGroups();
      membersDialogFeedback.textContent = 'Участник удалён из группы.';
      membersDialogFeedback.classList.remove('members-dialog__feedback--error');
      membersDialogFeedback.hidden = false;
    } catch (error) {
      memberConfirmationError.textContent = error.message || 'Не удалось удалить участника.';
      memberConfirmationError.hidden = false;
    } finally {
      confirmMemberRemovalButton.disabled = false;
      confirmMemberRemovalButton.textContent = 'Удалить';
    }
  }

  function makeAddGroupCard() {
    const card = document.createElement('article');
    card.className = 'empty-group-card';
    const icon = document.createElement('span');
    icon.className = 'empty-group-card__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '+';
    const heading = document.createElement('h2');
    heading.textContent = 'Нет своей группы?';
    const copy = document.createElement('p');
    copy.textContent = 'Создайте группу для учёбы или присоединитесь к существующей по коду приглашения.';
    const button = document.createElement('button');
    button.className = 'groups-secondary-button';
    button.type = 'button';
    button.textContent = 'Найти группу';
    button.addEventListener('click', () => openGroupDialog('join'));
    card.append(icon, heading, copy, button);
    return card;
  }

  function showLoading() {
    statusRegion.className = 'groups-status';
    statusRegion.hidden = false;
    statusRegion.setAttribute('aria-busy', 'true');
    statusRegion.replaceChildren();
    const message = document.createElement('p');
    message.className = 'groups-status__title';
    message.textContent = 'Загружаем ваши группы…';
    const skeletons = document.createElement('div');
    skeletons.className = 'groups-grid groups-grid--loading';
    skeletons.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 2; index += 1) {
      const skeleton = document.createElement('div');
      skeleton.className = 'group-skeleton';
      skeletons.append(skeleton);
    }
    statusRegion.append(message, skeletons);
    groupsGrid.hidden = true;
  }

  function showEmpty() {
    statusRegion.className = 'groups-status groups-empty-state';
    statusRegion.hidden = false;
    statusRegion.setAttribute('aria-busy', 'false');
    statusRegion.replaceChildren();
    const titleElement = document.createElement('h2');
    titleElement.className = 'groups-empty-state__title';
    titleElement.textContent = 'Пока нет групп';
    const message = document.createElement('p');
    message.className = 'groups-empty-state__message';
    message.textContent = 'Создайте свою учебную группу или присоединитесь к существующей.';
    statusRegion.append(titleElement, message);
    groupsGrid.replaceChildren(makeAddGroupCard());
    groupsGrid.hidden = false;
  }

  function showError(error) {
    statusRegion.className = 'groups-status groups-error-state';
    statusRegion.hidden = false;
    statusRegion.setAttribute('aria-busy', 'false');
    statusRegion.replaceChildren();
    const titleElement = document.createElement('h2');
    titleElement.className = 'groups-error-state__title';
    titleElement.textContent = 'Не удалось загрузить группы';
    const message = document.createElement('p');
    message.className = 'groups-error-state__message';
    message.textContent = error.status
      ? error.message
      : 'Не удалось связаться с сервером. Проверьте соединение и повторите запрос.';
    const retry = document.createElement('button');
    retry.className = 'groups-secondary-button groups-status__retry';
    retry.type = 'button';
    retry.textContent = 'Повторить';
    retry.addEventListener('click', loadGroups);
    statusRegion.append(titleElement, message, retry);
    groupsGrid.replaceChildren(makeAddGroupCard());
    groupsGrid.hidden = false;
  }

  async function loadGroups() {
    groupList = null;
    groupsFailed = false;
    showSection();
    showLoading();
    try {
      const [groups, currentUser] = await Promise.all([
        getMyGroups(),
        getCurrentUser().catch(() => null),
      ]);
      signedInUser = currentUser;
      if (!Array.isArray(groups)) throw new Error('Сервер вернул некорректный список групп.');
      groupList = groups;
      groupsGrid.replaceChildren();
      statusRegion.setAttribute('aria-busy', 'false');
      if (groups.length === 0) {
        showEmpty();
        return true;
      }
      groups.forEach((group) => groupsGrid.append(makeGroupCard(group, currentUser)));
      groupsGrid.append(makeAddGroupCard());
      statusRegion.hidden = true;
      groupsGrid.hidden = false;
      return true;
    } catch (error) {
      groupsFailed = true;
      showError(error);
      return false;
    } finally {
      showSection();
      if (groupsSearch.value) groupsSearch.dispatchEvent(new Event('input'));
    }
  }

  function resetGroupDialog() {
    createForm.reset();
    joinForm.reset();
    [document.getElementById('create-group-error'), document.getElementById('join-group-error')].forEach((error) => {
      error.hidden = true;
      error.textContent = '';
    });
    dialogSuccess.hidden = true;
    dialogSuccess.textContent = '';
    createForm.hidden = true;
    joinForm.hidden = true;
    dialogChoices.hidden = false;
  }

  function setDialogMode(mode) {
    const isCreate = mode === 'create';
    dialogChoices.hidden = true;
    createForm.hidden = !isCreate;
    joinForm.hidden = isCreate;
    dialogTitle.textContent = isCreate ? 'Создать группу' : 'Вступить по коду';
    (isCreate ? createForm : joinForm).querySelector('input').focus();
  }

  function openGroupDialog(mode = null) {
    resetGroupDialog();
    dialogChoices.hidden = false;
    createForm.hidden = true;
    joinForm.hidden = true;
    dialogSuccess.hidden = true;
    dialogSuccess.textContent = '';
    dialogTitle.textContent = 'Найдите свою группу';
    dialog.showModal();
    if (mode) setDialogMode(mode);
  }

  document.getElementById('create-group-top').addEventListener('click', () => openGroupDialog('create'));
  document.getElementById('close-group-action').addEventListener('click', () => groupActionDialog.close());
  document.getElementById('cancel-group-action').addEventListener('click', () => groupActionDialog.close());
  confirmGroupActionButton.addEventListener('click', confirmGroupAction);
  groupActionNewOwner.addEventListener('change', () => {
    if (pendingGroupAction?.action !== 'leave' || pendingGroupAction.group.my_role !== 'owner') return;
    confirmGroupActionButton.disabled = !groupActionNewOwner.value;
  });
  groupActionDialog.addEventListener('close', () => {
    groupActionRequestSequence += 1;
    pendingGroupAction = null;
    setGroupActionError('');
  });
  groupActionDialog.addEventListener('click', (event) => {
    if (event.target === groupActionDialog) groupActionDialog.close();
  });
  document.addEventListener('click', () => closeGroupMenus());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeGroupMenus();
  });
  document.getElementById('close-members-dialog').addEventListener('click', () => membersDialog.close());
  document.getElementById('cancel-member-removal').addEventListener('click', () => {
    pendingRemoval = null;
    memberConfirmation.hidden = true;
  });
  confirmMemberRemovalButton.addEventListener('click', confirmMemberRemoval);
  membersDialog.addEventListener('click', (event) => {
    if (event.target === membersDialog) membersDialog.close();
  });
  membersDialog.addEventListener('close', () => {
    pendingRemoval = null;
    memberConfirmation.hidden = true;
  });
  copyInviteCodeButton.addEventListener('click', async () => {
    const inviteCode = membersInviteCode.textContent.trim();
    if (!inviteCode || inviteCode === '—' || inviteCode === 'Код приглашения недоступен') return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      membersDialogFeedback.textContent = 'Код приглашения скопирован.';
      membersDialogFeedback.classList.remove('members-dialog__feedback--error');
      membersDialogFeedback.hidden = false;
    } catch {
      membersDialogFeedback.textContent = 'Не удалось скопировать код. Выделите его и скопируйте вручную.';
      membersDialogFeedback.classList.add('members-dialog__feedback--error');
      membersDialogFeedback.hidden = false;
    }
  });

  document.getElementById('close-group-dialog').addEventListener('click', () => dialog.close());
  document.querySelectorAll('[data-dialog-cancel]').forEach((button) => {
    button.addEventListener('click', () => dialog.close());
  });
  dialog.addEventListener('close', resetGroupDialog);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  document.querySelectorAll('[data-dialog-mode]').forEach((button) => {
    button.addEventListener('click', () => setDialogMode(button.dataset.dialogMode));
  });

  document.querySelectorAll('[data-dialog-back]').forEach((button) => {
    button.addEventListener('click', () => {
      createForm.reset();
      joinForm.reset();
      document.getElementById('create-group-error').hidden = true;
      document.getElementById('join-group-error').hidden = true;
      createForm.hidden = true;
      joinForm.hidden = true;
      dialogChoices.hidden = false;
      dialogSuccess.hidden = true;
      dialogTitle.textContent = 'Найдите свою группу';
    });
  });

  async function submitGroupAction(form, errorElement, action) {
    const submitButton = form.querySelector('[type="submit"]');
    const originalText = submitButton.textContent;
    submitButton.disabled = true;
    submitButton.textContent = 'Выполняем…';
    errorElement.hidden = true;
    try {
      const result = await action(new FormData(form));
      const refreshed = await loadGroups();
      dialogSuccess.textContent = result?.invite_code
        ? `Группа создана. Код приглашения: ${result.invite_code}`
        : 'Готово! Список групп обновлён.';
      dialogSuccess.hidden = false;
      if (!refreshed) {
        dialogSuccess.textContent += ' Не удалось обновить список групп. Повторите загрузку на странице.';
      }
      form.reset();
    } catch (error) {
      errorElement.textContent = error.message || 'Не удалось выполнить действие. Попробуйте ещё раз.';
      errorElement.hidden = false;
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = originalText;
    }
  }

  createForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const nameInput = createForm.elements.namedItem('name');
    nameInput.value = nameInput.value.trim();
    if (!nameInput.value) {
      nameInput.setCustomValidity('Введите название группы.');
      nameInput.reportValidity();
      nameInput.setCustomValidity('');
      return;
    }
    submitGroupAction(createForm, document.getElementById('create-group-error'), (formData) => createGroup({
      name: String(formData.get('name')).trim(),
      description: String(formData.get('description') || '').trim(),
    }));
  });

  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const inviteCodeInput = joinForm.elements.namedItem('invite_code');
    inviteCodeInput.value = inviteCodeInput.value.trim();
    if (!inviteCodeInput.value) {
      inviteCodeInput.setCustomValidity('Введите код приглашения.');
      inviteCodeInput.reportValidity();
      inviteCodeInput.setCustomValidity('');
      return;
    }
    submitGroupAction(joinForm, document.getElementById('join-group-error'), (formData) => joinGroup(
      String(formData.get('invite_code')).trim(),
    ));
  });

  loadGroups();
});
