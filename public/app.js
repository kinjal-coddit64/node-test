'use strict';

/* --------------------------------------------------------------------------
   Constants & state
   -------------------------------------------------------------------------- */
const AVATAR_VARIATIONS = 5;
const TOAST_DURATION = { success: 3200, error: 4500 };
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const state = {
  users: [],
  loading: true,
  loadError: false,
  search: '',
  role: 'all',
  editingId: null,
  deletingId: null,
  saving: false,
  deleting: false,
  flashId: null,
};

/* --------------------------------------------------------------------------
   DOM references
   -------------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const els = {
  rows: $('user-rows'),
  search: $('search-input'),
  searchClear: $('search-clear'),
  roleFilter: $('role-filter'),
  countPill: $('count-pill'),
  resultsSummary: $('results-summary'),
  toastRegion: $('toast-region'),

  // Add / edit dialog
  userDialog: $('user-dialog'),
  userForm: $('user-form'),
  dialogIcon: $('user-dialog-icon'),
  dialogTitle: $('user-dialog-title'),
  dialogDesc: $('user-dialog-desc'),
  dialogClose: $('user-dialog-close'),
  cancelBtn: $('user-cancel'),
  submitBtn: $('user-submit'),
  submitLabel: $('user-submit-label'),
  formAlert: $('form-alert'),
  formAlertText: $('form-alert-text'),
  nameInput: $('name-input'),
  emailInput: $('email-input'),
  roleInput: $('role-input'),

  // Delete dialog
  deleteDialog: $('delete-dialog'),
  deleteName: $('delete-user-name'),
  deleteCancel: $('delete-cancel'),
  deleteConfirm: $('delete-confirm'),
};

const statEls = {};
document.querySelectorAll('[data-stat]').forEach((el) => {
  statEls[el.dataset.stat] = el;
});

const fields = {
  name: {
    input: els.nameInput,
    error: $('name-error'),
    group: els.nameInput.closest('.field'),
  },
  email: {
    input: els.emailInput,
    error: $('email-error'),
    group: els.emailInput.closest('.field'),
  },
  role: {
    input: els.roleInput,
    error: $('role-error'),
    group: els.roleInput.closest('.field'),
  },
};

/* --------------------------------------------------------------------------
   Helpers
   -------------------------------------------------------------------------- */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0])[0] ?? '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : '';
  return (first + last).toUpperCase() || '?';
}

function avatarIndex(user) {
  return Math.abs(Number(user.id) || 0) % AVATAR_VARIATIONS;
}

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

function pluralize(count, singular) {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

/* --------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------- */
function getVisibleUsers() {
  const query = state.search.trim().toLowerCase();

  return state.users
    .filter((user) => {
      const matchesRole = state.role === 'all' || user.role === state.role;
      const matchesQuery =
        query === '' ||
        user.name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query);
      return matchesRole && matchesQuery;
    })
    .sort((a, b) => {
      const byDate = new Date(b.createdAt) - new Date(a.createdAt);
      return byDate !== 0 ? byDate : Number(b.id) - Number(a.id);
    });
}

function renderStats() {
  const values = Object.values(statEls);

  if (state.loading || state.loadError) {
    values.forEach((el) => {
      el.textContent = '—';
    });
    return;
  }

  const counts = { Admin: 0, Editor: 0, Viewer: 0 };
  for (const user of state.users) {
    if (Object.hasOwn(counts, user.role)) counts[user.role] += 1;
  }

  statEls.total.textContent = state.users.length.toLocaleString();
  statEls.Admin.textContent = counts.Admin.toLocaleString();
  statEls.Editor.textContent = counts.Editor.toLocaleString();
  statEls.Viewer.textContent = counts.Viewer.toLocaleString();
}

function updateSummary(visibleCount) {
  if (state.loading || state.loadError) {
    els.countPill.hidden = true;
    els.resultsSummary.textContent = state.loading ? 'Loading users…' : 'Couldn’t load users.';
    return;
  }

  const total = state.users.length;
  const hasFilters = state.search.trim() !== '' || state.role !== 'all';

  els.countPill.hidden = false;
  els.countPill.textContent = pluralize(total, 'user');
  els.resultsSummary.textContent = hasFilters
    ? `Showing ${visibleCount} of ${pluralize(total, 'user')}`
    : `Showing all ${pluralize(total, 'user')}`;
}

function roleBadge(role) {
  const safeRole = ['Admin', 'Editor', 'Viewer'].includes(role) ? role : 'Viewer';
  return `<span class="role-badge role-badge--${safeRole}"><span class="role-dot" aria-hidden="true"></span>${safeRole}</span>`;
}

function userRowTemplate(user) {
  const id = Number(user.id);
  const name = escapeHtml(user.name);
  const email = escapeHtml(user.email);
  const flash = state.flashId === id ? ' user-row--flash' : '';

  return `
    <tr class="user-row${flash}" data-id="${id}">
      <td class="cell-user">
        <div class="user-cell">
          <span class="avatar avatar--${avatarIndex(user)}" aria-hidden="true">${escapeHtml(initials(user.name))}</span>
          <div class="user-meta">
            <div class="user-name" title="${name}">${name}</div>
            <div class="user-email" title="${email}">${email}</div>
          </div>
        </div>
      </td>
      <td class="cell-role" data-label="Role">${roleBadge(user.role)}</td>
      <td class="cell-joined joined-cell" data-label="Joined">
        <time datetime="${escapeHtml(user.createdAt)}">${escapeHtml(formatDate(user.createdAt))}</time>
      </td>
      <td class="cell-actions">
        <div class="row-actions">
          <button type="button" class="icon-btn" data-action="edit" data-id="${id}" aria-label="Edit ${name}" title="Edit ${name}">
            ${icon('pencil')}
          </button>
          <button type="button" class="icon-btn icon-btn--danger" data-action="delete" data-id="${id}" aria-label="Delete ${name}" title="Delete ${name}">
            ${icon('trash')}
          </button>
        </div>
      </td>
    </tr>`;
}

function stateRowTemplate({ iconName, tone = '', title, text, action = '' }) {
  return `
    <tr class="state-row">
      <td class="state-cell" colspan="4">
        <span class="state-icon${tone ? ` state-icon--${tone}` : ''}" aria-hidden="true">${icon(iconName)}</span>
        <p class="state-title">${escapeHtml(title)}</p>
        <p class="state-text">${escapeHtml(text)}</p>
        ${action}
      </td>
    </tr>`;
}

function renderTable() {
  const visible = getVisibleUsers();
  updateSummary(visible.length);
  els.rows.setAttribute('aria-busy', String(state.loading));
  els.searchClear.hidden = state.search.length === 0;

  if (state.loading) {
    els.rows.innerHTML = `
      <tr class="state-row">
        <td class="state-cell" colspan="4">
          <span class="spinner state-spinner" aria-hidden="true"></span>
          <p class="state-title">Loading users…</p>
          <p class="state-text">Fetching the directory from the server.</p>
        </td>
      </tr>`;
    return;
  }

  if (state.loadError) {
    els.rows.innerHTML = stateRowTemplate({
      iconName: 'alert-circle',
      tone: 'error',
      title: 'Couldn’t load the directory',
      text: 'Make sure the server is running, then try again.',
      action: `<button type="button" class="btn btn-secondary" data-action="retry">${icon('refresh')} Try again</button>`,
    });
    return;
  }

  if (state.users.length === 0) {
    els.rows.innerHTML = stateRowTemplate({
      iconName: 'users',
      title: 'No users yet',
      text: 'Add your first person and they’ll show up here right away.',
      action: `<button type="button" class="btn btn-primary" data-action="add-user">${icon('user-plus')} Add your first user</button>`,
    });
    return;
  }

  if (visible.length === 0) {
    els.rows.innerHTML = stateRowTemplate({
      iconName: 'search',
      title: 'No users match your filters',
      text: 'Try a different name, email, or role — or clear the filters to see everyone.',
      action: `<button type="button" class="btn btn-secondary" data-action="clear-filters">${icon('refresh')} Clear filters</button>`,
    });
    return;
  }

  els.rows.innerHTML = visible.map(userRowTemplate).join('');
}

function renderAll() {
  renderStats();
  renderTable();
}

/* --------------------------------------------------------------------------
   Loading users
   -------------------------------------------------------------------------- */
async function loadUsers() {
  state.loading = true;
  state.loadError = false;
  renderAll();

  try {
    const res = await fetch('/api/users', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Request failed with status ${res.status}`);

    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Unexpected response from the server');

    state.users = data;
    state.loading = false;
    renderAll();
  } catch (error) {
    console.error('Failed to load users:', error);
    state.loading = false;
    state.loadError = true;
    renderAll();
  }
}

/* --------------------------------------------------------------------------
   Filters
   -------------------------------------------------------------------------- */
function clearFilters() {
  state.search = '';
  state.role = 'all';
  els.search.value = '';
  els.roleFilter.value = 'all';
  renderTable();
  els.search.focus();
}

/* --------------------------------------------------------------------------
   Toasts
   -------------------------------------------------------------------------- */
function showToast(message, type = 'success') {
  while (els.toastRegion.children.length >= 3) {
    els.toastRegion.firstElementChild.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `${icon(type === 'error' ? 'alert-circle' : 'check-circle', 'icon toast-icon')}<span>${escapeHtml(message)}</span>`;
  els.toastRegion.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
    window.setTimeout(() => toast.remove(), 350);
  }, TOAST_DURATION[type] ?? TOAST_DURATION.success);
}

/* --------------------------------------------------------------------------
   Add / edit dialog
   -------------------------------------------------------------------------- */
function clearFieldError(fieldName) {
  const field = fields[fieldName];
  field.error.hidden = true;
  field.error.textContent = '';
  field.group.classList.remove('has-error');
  field.input.removeAttribute('aria-invalid');
  els.formAlert.hidden = true;
  els.formAlertText.textContent = '';
}

function clearFormErrors() {
  els.formAlert.hidden = true;
  els.formAlertText.textContent = '';
  Object.keys(fields).forEach(clearFieldError);
}

function showFormAlert(message) {
  els.formAlertText.textContent = message;
  els.formAlert.hidden = false;
}

function showFormErrors(errors) {
  let firstInvalid = null;
  let hasGeneralError = false;

  for (const [key, message] of Object.entries(errors)) {
    const field = fields[key];
    if (!field) {
      hasGeneralError = true;
      continue;
    }
    field.error.textContent = message;
    field.error.hidden = false;
    field.group.classList.add('has-error');
    field.input.setAttribute('aria-invalid', 'true');
    if (!firstInvalid) firstInvalid = field.input;
  }

  if (hasGeneralError) {
    showFormAlert(errors.form || 'Please check the form and try again.');
  }

  if (firstInvalid) {
    firstInvalid.focus();
  } else if (hasGeneralError) {
    els.formAlert.scrollIntoView({ block: 'nearest' });
  }
}

function openUserDialog(user = null) {
  if (els.userDialog.open) return;

  const isEdit = Boolean(user);
  state.editingId = isEdit ? user.id : null;

  els.userForm.reset();
  clearFormErrors();

  els.nameInput.value = isEdit ? user.name : '';
  els.emailInput.value = isEdit ? user.email : '';
  els.roleInput.value = isEdit ? user.role : 'Viewer';

  els.dialogTitle.textContent = isEdit ? 'Edit user' : 'Add user';
  els.dialogDesc.textContent = isEdit
    ? 'Update this person’s details. Changes appear in the directory right away.'
    : 'Fill in the details below to add a new person to the directory.';
  els.submitLabel.textContent = isEdit ? 'Save changes' : 'Add user';
  els.dialogIcon.innerHTML = icon(isEdit ? 'pencil' : 'user-plus');

  els.userDialog.showModal();
  els.nameInput.focus();
}

function setSaving(saving) {
  state.saving = saving;
  els.submitBtn.disabled = saving;
  els.cancelBtn.disabled = saving;
  els.dialogClose.disabled = saving;
  els.submitBtn.classList.toggle('is-loading', saving);
  els.submitBtn.setAttribute('aria-busy', String(saving));
}

async function handleUserSubmit(event) {
  event.preventDefault();
  if (state.saving) return;

  clearFormErrors();

  const editingId = state.editingId;
  const isEdit = editingId !== null;
  const payload = {
    name: els.nameInput.value,
    email: els.emailInput.value,
    role: els.roleInput.value,
  };

  setSaving(true);

  try {
    const res = await fetch(isEdit ? `/api/users/${editingId}` : '/api/users', {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);

    if (!res.ok) {
      if (res.status === 404 && isEdit) {
        // The user vanished (for example, the server restarted and reset the array).
        els.userDialog.close();
        showToast('That user no longer exists. The directory has been refreshed.', 'error');
        await loadUsers();
        return;
      }
      if (data && data.errors) {
        showFormErrors(data.errors);
      } else {
        showFormAlert((data && data.error) || 'Couldn’t save the user. Please try again.');
      }
      return;
    }

    if (isEdit) {
      state.users = state.users.map((user) => (user.id === data.id ? data : user));
    } else {
      state.users = [...state.users, data];
    }

    state.flashId = data.id;
    window.setTimeout(() => {
      if (state.flashId === data.id) state.flashId = null;
    }, 1700);

    els.userDialog.close();
    renderAll();
    showToast(
      isEdit ? `${data.name} was updated.` : `${data.name} was added to the directory.`,
      'success',
    );
    focusRowAction(data.id, 'edit');
  } catch (error) {
    console.error('Failed to save user:', error);
    showFormAlert('Network error — couldn’t reach the server. Please try again.');
  } finally {
    setSaving(false);
  }
}

/* --------------------------------------------------------------------------
   Delete dialog
   -------------------------------------------------------------------------- */
function openDeleteDialog(user) {
  if (els.deleteDialog.open) return;

  state.deletingId = user.id;
  els.deleteName.textContent = user.name;
  els.deleteDialog.showModal();
  els.deleteCancel.focus();
}

function setDeleting(deleting) {
  state.deleting = deleting;
  els.deleteConfirm.disabled = deleting;
  els.deleteCancel.disabled = deleting;
  els.deleteConfirm.classList.toggle('is-loading', deleting);
  els.deleteConfirm.setAttribute('aria-busy', String(deleting));
}

async function handleDeleteConfirm() {
  if (state.deleting || state.deletingId === null) return;

  const id = state.deletingId;
  const user = state.users.find((item) => item.id === id);

  setDeleting(true);

  try {
    const res = await fetch(`/api/users/${id}`, {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    });

    // 404 means it is already gone, which is the outcome we wanted.
    if (!res.ok && res.status !== 404) {
      const data = await res.json().catch(() => null);
      showToast((data && data.error) || 'Couldn’t delete the user. Please try again.', 'error');
      return;
    }

    state.users = state.users.filter((item) => item.id !== id);
    els.deleteDialog.close();
    renderAll();
    showToast(
      user ? `${user.name} was removed from the directory.` : 'User removed from the directory.',
      'success',
    );
    focusRowAction(id, 'delete');
  } catch (error) {
    console.error('Failed to delete user:', error);
    showToast('Network error — couldn’t reach the server. Please try again.', 'error');
  } finally {
    setDeleting(false);
  }
}

/* Keeps keyboard focus in the table after rows re-render. */
function focusRowAction(id, action) {
  window.requestAnimationFrame(() => {
    const button = els.rows.querySelector(`[data-action="${action}"][data-id="${id}"]`);
    if (button) {
      button.focus({ preventScroll: true });
    } else {
      els.search.focus({ preventScroll: true });
    }
  });
}

/* Close a dialog when the backdrop itself is clicked (not a drag from inside). */
function closeOnBackdrop(dialog, canClose) {
  let pressedOnBackdrop = false;

  dialog.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedOnBackdrop && canClose()) dialog.close();
    pressedOnBackdrop = false;
  });
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */
function bindEvents() {
  // Global click delegation for data-action buttons.
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (!trigger) return;

    const { action } = trigger.dataset;

    if (action === 'add-user') {
      openUserDialog();
      return;
    }
    if (action === 'clear-filters') {
      clearFilters();
      return;
    }
    if (action === 'retry') {
      loadUsers();
      return;
    }

    const id = Number(trigger.dataset.id);
    const user = state.users.find((item) => item.id === id);
    if (!user) return;

    if (action === 'edit') openUserDialog(user);
    if (action === 'delete') openDeleteDialog(user);
  });

  // Search & role filter.
  els.search.addEventListener('input', () => {
    state.search = els.search.value;
    renderTable();
  });

  els.searchClear.addEventListener('click', () => {
    state.search = '';
    els.search.value = '';
    renderTable();
    els.search.focus();
  });

  els.roleFilter.addEventListener('change', () => {
    state.role = els.roleFilter.value;
    renderTable();
  });

  // "/" focuses the search box when you're not already typing somewhere.
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;

    const active = document.activeElement;
    const isTyping =
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable);

    if (isTyping || els.userDialog.open || els.deleteDialog.open) return;

    event.preventDefault();
    els.search.focus();
  });

  // Add / edit dialog.
  els.userForm.addEventListener('submit', handleUserSubmit);

  els.cancelBtn.addEventListener('click', () => {
    if (!state.saving) els.userDialog.close();
  });

  els.dialogClose.addEventListener('click', () => {
    if (!state.saving) els.userDialog.close();
  });

  els.userDialog.addEventListener('cancel', (event) => {
    if (state.saving) event.preventDefault();
  });

  els.userDialog.addEventListener('close', () => {
    state.editingId = null;
  });

  closeOnBackdrop(els.userDialog, () => !state.saving);

  // Clear a field's error as soon as the user edits it.
  els.nameInput.addEventListener('input', () => clearFieldError('name'));
  els.emailInput.addEventListener('input', () => clearFieldError('email'));
  els.roleInput.addEventListener('change', () => clearFieldError('role'));

  // Delete dialog.
  els.deleteConfirm.addEventListener('click', handleDeleteConfirm);

  els.deleteCancel.addEventListener('click', () => {
    if (!state.deleting) els.deleteDialog.close();
  });

  els.deleteDialog.addEventListener('cancel', (event) => {
    if (state.deleting) event.preventDefault();
  });

  els.deleteDialog.addEventListener('close', () => {
    state.deletingId = null;
  });

  closeOnBackdrop(els.deleteDialog, () => !state.deleting);
}

/* --------------------------------------------------------------------------
   Start
   -------------------------------------------------------------------------- */
bindEvents();
loadUsers();
