// ---------- Shared helpers ----------

const TOKEN_KEY = 'tastybite_admin_token';
const ADMIN_KEY = 'tastybite_admin_info';

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getAdminInfo() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_KEY) || 'null');
  } catch (e) {
    return null;
  }
}

function saveSession(token, admin) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(ADMIN_KEY, JSON.stringify(admin));
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(ADMIN_KEY);
}

// Wrapper around fetch that attaches the JWT and handles 401/403 uniformly.
// On 401 (missing/invalid/expired token) it clears the session and bounces
// the admin back to the login page. On 403 it surfaces a permissions error.
async function adminFetch(url, options = {}) {
  const token = getToken();
  const headers = Object.assign({}, options.headers || {}, {
    'Authorization': `Bearer ${token || ''}`
  });

  // Don't force a JSON content-type on FormData bodies (file uploads) -
  // the browser needs to set its own multipart boundary.
  if (options.body && !headers['Content-Type'] && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, Object.assign({}, options, { headers }));

  if (res.status === 401) {
    clearSession();
    window.location.href = '/admin/login?reason=session_expired';
    throw new Error('Session expired');
  }

  return res;
}

// ---------- Login page ----------

const loginForm = document.getElementById('loginForm');

if (loginForm) {
  const loginError = document.getElementById('loginError');
  const loginBtn = document.getElementById('loginBtn');

  const params = new URLSearchParams(window.location.search);
  if (params.get('reason') === 'session_expired') {
    loginError.textContent = 'Your session expired or is invalid. Please log in again.';
    loginError.classList.remove('hidden');
  }

  // If already logged in, skip straight to the dashboard.
  if (getToken()) {
    window.location.href = '/admin/dashboard';
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    loginBtn.disabled = true;
    loginBtn.textContent = 'Logging in...';

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();

      if (!res.ok) {
        loginError.textContent = data.error || 'login failed';
        loginError.classList.remove('hidden');
        return;
      }

      saveSession(data.token, data.admin);
      window.location.href = '/admin/dashboard';
    } catch (err) {
      loginError.textContent = 'could not reach server';
      loginError.classList.remove('hidden');
      console.error(err);
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Log In';
    }
  });
}

// ---------- Dashboard page ----------

const ordersTableBody = document.getElementById('ordersTableBody');

if (ordersTableBody) {
  // Guard: no token at all means straight back to login.
  if (!getToken()) {
    window.location.href = '/admin/login';
  }

  const adminWhoami = document.getElementById('adminWhoami');
  const logoutBtn = document.getElementById('logoutBtn');
  const dashboardError = document.getElementById('dashboardError');
  const dashboardSuccess = document.getElementById('dashboardSuccess');
  const ordersEmptyMsg = document.getElementById('ordersEmptyMsg');

  const admin = getAdminInfo();
  if (admin) {
    adminWhoami.textContent = `Logged in as ${admin.username}`;
  }

  logoutBtn.onclick = (e) => {
    e.preventDefault();
    clearSession();
    window.location.href = '/admin/login';
  };

  // ----- Custom confirm dialog (replaces browser confirm()) -----
  const confirmModal = document.getElementById('confirmModal');
  const confirmTitle = document.getElementById('confirmTitle');
  const confirmMessage = document.getElementById('confirmMessage');
  const confirmOkBtn = document.getElementById('confirmOkBtn');
  const confirmCancelBtn = document.getElementById('confirmCancelBtn');

  function showConfirm(message, { title = 'Are you sure?', confirmLabel = 'Delete' } = {}) {
    return new Promise((resolve) => {
      confirmTitle.textContent = title;
      confirmMessage.textContent = message;
      confirmOkBtn.textContent = confirmLabel;
      confirmModal.classList.remove('hidden');

      const cleanup = (result) => {
        confirmModal.classList.add('hidden');
        confirmOkBtn.removeEventListener('click', onOk);
        confirmCancelBtn.removeEventListener('click', onCancel);
        resolve(result);
      };
      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);

      confirmOkBtn.addEventListener('click', onOk);
      confirmCancelBtn.addEventListener('click', onCancel);
    });
  }

  function showError(msg) {
    dashboardError.textContent = msg;
    dashboardError.classList.remove('hidden');
    dashboardSuccess.classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showSuccess(msg) {
    dashboardSuccess.textContent = msg;
    dashboardSuccess.classList.remove('hidden');
    dashboardError.classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ----- Sidebar navigation (switches the visible dashboard panel) -----
  const tabTitles = {
    ordersTab: 'Orders',
    addOrderTab: 'Add Order',
    menuTab: 'Menu Items'
  };
  const pageTitleEl = document.getElementById('pageTitle');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
      if (pageTitleEl) pageTitleEl.textContent = tabTitles[btn.dataset.tab] || '';
    };
  });

  // ----- Menu cache (used by the Add Order item dropdowns) -----
  let menuCache = [];

  async function loadMenuIntoCache() {
    const res = await adminFetch('/api/admin/menu');
    menuCache = await res.json();
  }

  function buildItemSelectOptions(select) {
    select.innerHTML = '<option value="">-- choose item --</option>' +
      menuCache.map(m => `<option value="${m.name}" data-price="${m.price}">${m.name} (${m.price} birr)</option>`).join('');
  }

  // ----- Orders tab -----
  async function loadOrders() {
    try {
      const res = await adminFetch('/api/admin/orders');
      if (!res.ok) {
        const data = await res.json();
        showError(data.error || 'could not load orders');
        return;
      }
      const orders = await res.json();
      renderOrders(orders);
    } catch (err) {
      console.error(err);
    }
  }

  function renderOrders(orders) {
    ordersTableBody.innerHTML = '';
    ordersEmptyMsg.classList.toggle('hidden', orders.length > 0);

    orders.forEach(order => {
      const tr = document.createElement('tr');
      const itemsHtml = order.items.map(i => `<li>${i.name} × ${i.qty}</li>`).join('');
      tr.innerHTML = `
        <td>#${order.id}</td>
        <td>${order.customer}</td>
        <td><ul class="items-list">${itemsHtml}</ul></td>
        <td>${order.quantity}</td>
        <td>${order.total_price}</td>
        <td>${order.date_time}</td>
        <td><span class="status-badge status-${order.status.toLowerCase()}">${order.status}</span></td>
        <td class="actions-cell"></td>
      `;

      const actionsCell = tr.querySelector('.actions-cell');

      if (order.status !== 'Cancelled') {
        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'btn btn-small btn-warning';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.onclick = () => updateOrderStatus(order.id, 'Cancelled');
        actionsCell.appendChild(cancelBtn);
      }

      if (order.status === 'Pending') {
        const completeBtn = document.createElement('button');
        completeBtn.className = 'btn btn-small';
        completeBtn.textContent = 'Complete';
        completeBtn.onclick = () => updateOrderStatus(order.id, 'Completed');
        actionsCell.appendChild(completeBtn);
      }

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn btn-small btn-danger';
      deleteBtn.textContent = 'Delete';
      deleteBtn.onclick = () => deleteOrder(order.id);
      actionsCell.appendChild(deleteBtn);

      ordersTableBody.appendChild(tr);
    });
  }

  async function updateOrderStatus(id, status) {
    try {
      const res = await adminFetch(`/api/admin/orders/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not update order');
        return;
      }
      showSuccess(`Order #${id} marked as ${status}.`);
      loadOrders();
    } catch (err) {
      console.error(err);
    }
  }

  async function deleteOrder(id) {
    const ok = await showConfirm(`Delete order #${id}? This cannot be undone.`, { title: 'Delete order?' });
    if (!ok) return;
    try {
      const res = await adminFetch(`/api/admin/orders/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not delete order');
        return;
      }
      showSuccess(`Order #${id} deleted.`);
      loadOrders();
    } catch (err) {
      console.error(err);
    }
  }

  // ----- Add Order tab -----
  const itemRows = document.getElementById('itemRows');
  const addRowBtn = document.getElementById('addRowBtn');
  const calcTotalBtn = document.getElementById('calcTotalBtn');
  const orderTotal = document.getElementById('orderTotal');
  const addOrderForm = document.getElementById('addOrderForm');

  function newItemRow() {
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `
      <select class="item-select" required></select>
      <input type="number" class="item-qty" min="1" value="1" required>
      <button type="button" class="btn btn-small remove-row-btn">Remove</button>
    `;
    buildItemSelectOptions(row.querySelector('.item-select'));
    row.querySelector('.remove-row-btn').onclick = () => {
      if (itemRows.querySelectorAll('.item-row').length > 1) row.remove();
    };
    return row;
  }

  addRowBtn.onclick = () => itemRows.appendChild(newItemRow());

  itemRows.querySelectorAll('.remove-row-btn').forEach(btn => {
    btn.onclick = () => {
      if (itemRows.querySelectorAll('.item-row').length > 1) btn.closest('.item-row').remove();
    };
  });

  calcTotalBtn.onclick = () => {
    let total = 0;
    itemRows.querySelectorAll('.item-row').forEach(row => {
      const name = row.querySelector('.item-select').value;
      const qty = Number(row.querySelector('.item-qty').value) || 0;
      const menuItem = menuCache.find(m => m.name === name);
      total += menuItem ? menuItem.price * qty : 0;
    });
    orderTotal.value = total.toFixed(2);
  };

  addOrderForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const customer = document.getElementById('orderCustomer').value.trim();
    const items = [];
    itemRows.querySelectorAll('.item-row').forEach(row => {
      const select = row.querySelector('.item-select');
      const name = select.value;
      const qty = Number(row.querySelector('.item-qty').value) || 1;
      if (!name) return;
      const menuItem = menuCache.find(m => m.name === name);
      items.push({ name, price: menuItem ? menuItem.price : 0, qty });
    });
    const total_price = Number(orderTotal.value);

    if (!customer || items.length === 0 || !total_price) {
      showError('Please fill in customer, at least one item, and total price.');
      return;
    }

    try {
      const res = await adminFetch('/api/admin/orders', {
        method: 'POST',
        body: JSON.stringify({ customer, items, total_price })
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not add order');
        return;
      }
      showSuccess(`Order #${data.order.id} for ${customer} was added.`);
      addOrderForm.reset();
      document.getElementById('orderCustomer').value = '';
      loadOrders();
      // switch to orders tab
      document.querySelector('.tab-btn[data-tab="ordersTab"]').click();
    } catch (err) {
      console.error(err);
    }
  });

  // ----- Menu tab -----
  const menuTableBody = document.getElementById('menuTableBody');
  const addMenuForm = document.getElementById('addMenuForm');
  const editMenuModal = document.getElementById('editMenuModal');
  const editMenuForm = document.getElementById('editMenuForm');

  // ----- Dish photo upload widgets -----
  // Wires a <input type="file"> + preview box + hidden path field so admins
  // pick a photo from their device instead of typing a file path. The file
  // uploads to the server as soon as it's chosen; the returned path is what
  // actually gets saved with the menu item.
  function setupImageUpload({ fileInputId, previewId, hiddenInputId, submitBtnId }) {
    const fileInput = document.getElementById(fileInputId);
    const preview = document.getElementById(previewId);
    const hiddenInput = document.getElementById(hiddenInputId);
    const submitBtn = document.getElementById(submitBtnId);

    function renderPreview(src) {
      preview.innerHTML = `<img src="${src}" alt="Dish photo preview">`;
      preview.classList.add('has-image');
    }

    function renderPlaceholder(text) {
      preview.innerHTML = `<span class="image-preview-icon">📷</span><span class="image-preview-text">${text}</span>`;
      preview.classList.remove('has-image');
    }

    function renderExisting(imagePath) {
      if (imagePath) {
        renderPreview(`/static/${imagePath}`);
      } else {
        renderPlaceholder('No photo selected');
      }
      hiddenInput.value = imagePath || '';
    }

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;

      if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) {
        showError('Please choose a PNG, JPG, GIF or WEBP image.');
        fileInput.value = '';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showError('That image is too large - please choose one under 5MB.');
        fileInput.value = '';
        return;
      }

      // Instant local preview while the upload is in flight.
      const localUrl = URL.createObjectURL(file);
      renderPreview(localUrl);
      preview.classList.add('uploading');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.dataset.originalText = submitBtn.dataset.originalText || submitBtn.textContent;
        submitBtn.textContent = 'Uploading photo...';
      }

      try {
        const path = await uploadMenuImage(file);
        hiddenInput.value = path;
      } catch (err) {
        showError(err.message || 'could not upload image');
        renderPlaceholder('No photo selected');
        hiddenInput.value = '';
        fileInput.value = '';
      } finally {
        preview.classList.remove('uploading');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = submitBtn.dataset.originalText;
        }
      }
    });

    return { renderExisting, renderPlaceholder };
  }

  async function uploadMenuImage(file) {
    const formData = new FormData();
    formData.append('image', file);
    const res = await adminFetch('/api/admin/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'could not upload image');
    }
    return data.path;
  }

  const addMenuImage = setupImageUpload({
    fileInputId: 'menuImageFile',
    previewId: 'menuImagePreview',
    hiddenInputId: 'menuImage',
    submitBtnId: 'addMenuSubmitBtn',
  });

  const editMenuImage = setupImageUpload({
    fileInputId: 'editMenuImageFile',
    previewId: 'editMenuImagePreview',
    hiddenInputId: 'editMenuImage',
    submitBtnId: 'editMenuSubmitBtn',
  });

  async function loadMenuTable() {
    await loadMenuIntoCache();
    menuTableBody.innerHTML = '';
    menuCache.forEach(item => {
      const tr = document.createElement('tr');
      const thumb = item.image
        ? `<img class="menu-thumb" src="/static/${item.image}" alt="${item.name}">`
        : `<span class="menu-thumb menu-thumb-empty">📷</span>`;
      tr.innerHTML = `
        <td>#${item.id}</td>
        <td>${item.name}</td>
        <td>${item.description || ''}</td>
        <td>${item.price}</td>
        <td>${thumb}</td>
        <td class="actions-cell"></td>
      `;
      const actionsCell = tr.querySelector('.actions-cell');

      const editBtn = document.createElement('button');
      editBtn.className = 'btn btn-small';
      editBtn.textContent = 'Edit';
      editBtn.onclick = () => openEditModal(item);
      actionsCell.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-small btn-danger';
      delBtn.textContent = 'Delete';
      delBtn.onclick = () => deleteMenuItem(item.id);
      actionsCell.appendChild(delBtn);

      menuTableBody.appendChild(tr);
    });

    // refresh any open item-select dropdowns in the Add Order tab
    document.querySelectorAll('#itemRows .item-select').forEach(buildItemSelectOptions);
  }

  addMenuForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('menuName').value.trim();
    const description = document.getElementById('menuDescription').value.trim();
    const price = Number(document.getElementById('menuPrice').value);
    const image = document.getElementById('menuImage').value.trim();

    try {
      const res = await adminFetch('/api/admin/menu', {
        method: 'POST',
        body: JSON.stringify({ name, description, price, image })
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not add menu item');
        return;
      }
      showSuccess(`Menu item "${name}" added.`);
      addMenuForm.reset();
      addMenuImage.renderPlaceholder('No photo selected');
      loadMenuTable();
    } catch (err) {
      console.error(err);
    }
  });

  function openEditModal(item) {
    document.getElementById('editMenuId').value = item.id;
    document.getElementById('editMenuName').value = item.name;
    document.getElementById('editMenuDescription').value = item.description || '';
    document.getElementById('editMenuPrice').value = item.price;
    document.getElementById('editMenuImageFile').value = '';
    editMenuImage.renderExisting(item.image || '');
    editMenuModal.classList.remove('hidden');
  }

  document.getElementById('closeEditModal').onclick = () => editMenuModal.classList.add('hidden');

  editMenuForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editMenuId').value;
    const name = document.getElementById('editMenuName').value.trim();
    const description = document.getElementById('editMenuDescription').value.trim();
    const price = Number(document.getElementById('editMenuPrice').value);
    const image = document.getElementById('editMenuImage').value.trim();

    try {
      const res = await adminFetch(`/api/admin/menu/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, description, price, image })
      });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not update menu item');
        return;
      }
      showSuccess(`Menu item "${name}" updated.`);
      editMenuModal.classList.add('hidden');
      loadMenuTable();
    } catch (err) {
      console.error(err);
    }
  });

  async function deleteMenuItem(id) {
    const ok = await showConfirm('Delete this menu item? This cannot be undone.', { title: 'Delete menu item?' });
    if (!ok) return;
    try {
      const res = await adminFetch(`/api/admin/menu/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'could not delete menu item');
        return;
      }
      showSuccess('Menu item deleted.');
      loadMenuTable();
    } catch (err) {
      console.error(err);
    }
  }

  // ----- Init -----
  (async function init() {
    await loadMenuIntoCache();
    buildItemSelectOptions(document.querySelector('#itemRows .item-select'));
    await loadOrders();
    await loadMenuTable();
  })();
}
