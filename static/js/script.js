// Cart state - list of items the customer has added
let cart = [];

// Grab all the DOM elements we need to work with
const addButtons = document.querySelectorAll('.add-btn');
const countLabel = document.getElementById('itemCount');
const totalLabel = document.getElementById('totalPrice');
const listContainer = document.getElementById('orderList');
const clearBtn = document.getElementById('clearOrderBtn');
const toast = document.getElementById('notification');
const clockDisplay = document.getElementById('clock');
const cartBtn = document.getElementById('cartIcon');
const badge = document.getElementById('cartCount');
const panel = document.getElementById('orderSummary');
const headerBar = document.querySelector('header');
const submitBtn = document.getElementById('submitOrderBtn');
const orderMessage = document.getElementById('orderMessage');
const customerInput = document.getElementById('customerName');
const orderConfirmation = document.getElementById('orderConfirmation');
const trackOrderId = document.getElementById('trackOrderId');
const trackOrderBtn = document.getElementById('trackOrderBtn');
const trackResult = document.getElementById('trackResult');
const trackSection = document.getElementById('track');

// The Track Order section stays hidden until a "Track Order" link is clicked
document.querySelectorAll('a[href="#track"]').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    trackSection.classList.remove('hidden');
    trackSection.scrollIntoView({ behavior: 'smooth' });
    trackOrderId.focus();
  });
});

// Wire up click handlers for every "add to cart" button on the page
addButtons.forEach(button => {
  button.onclick = function () {
    const itemName = this.getAttribute('data-name');
    const itemPrice = Number(this.getAttribute('data-price'));

    addItem(itemName, itemPrice);
    popToast();
  };
});

// Locate a specific item within the cart by its name
const findCartItem = name => cart.find(item => item.name === name) || null;

function addItem(name, price) {
  const item = findCartItem(name);

  if (item) {
    item.qty++;
  } else {
    cart.push({ name, price, qty: 1 });
  }

  updateUI();
}

function increaseQty(name) {
  const item = findCartItem(name);
  if (item) {
    item.qty++;
  }
  updateUI();
}

function decreaseQty(name) {
  const item = findCartItem(name);
  if (!item) return;

  item.qty--;

  if (item.qty <= 0) {
    removeItem(name);
    return;
  }

  updateUI();
}

function removeItem(name) {
  cart = cart.filter(item => item.name !== name);
  updateUI();
}

// Redraws the order list and refreshes totals/badges
function updateUI() {
  listContainer.innerHTML = '';

  const itemsCount = cart.reduce((acc, entry) => acc + entry.qty, 0);
  const sumPrice = cart.reduce((acc, entry) => acc + entry.qty * entry.price, 0);

  cart.forEach(entry => {
    const row = document.createElement('li');
    row.className = 'order-item';
    row.innerHTML = `
      <div class="order-item-info">
        <span class="order-item-name">${entry.name}</span>
        <p>You have ${entry.qty} items at ${entry.price} birr each.</p>
      </div>
      <div class="order-item-actions">
        <button class="qty-btn" onclick="decreaseQty('${entry.name}')">decrease</button>
        <span class="qty-value">${entry.qty}</span>
        <button class="qty-btn" onclick="increaseQty('${entry.name}')">increase</button>
        <button class="remove-btn" onclick="removeItem('${entry.name}')">Remove</button>
      </div>
    `;

    listContainer.appendChild(row);
  });

  countLabel.textContent = itemsCount;
  totalLabel.textContent = sumPrice;
  badge.textContent = itemsCount;
}

clearBtn.onclick = () => {
  cart = [];
  updateUI();
};

// Small confirmation popup
function popToast() {
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 1500);
}

function startClock() {
  const now = new Date();
  clockDisplay.textContent = `${now.toLocaleDateString()} ${now.toLocaleTimeString()}`;
}

startClock();
setInterval(startClock, 1000);

cartBtn.onclick = () => {
  panel.classList.toggle('hidden');

  if (!panel.classList.contains('hidden')) {
    panel.scrollIntoView({ behavior: 'smooth' });
  }
};

// Sticky header on scroll
window.onscroll = () => {
  if (window.scrollY > 80) {
    headerBar.classList.add('sticky');
    document.body.classList.add('header-fixed');
  } else {
    headerBar.classList.remove('sticky');
    document.body.classList.remove('header-fixed');
  }
};

// async/await and fetch
submitBtn.onclick = async () => {
  if (cart.length === 0) {
    orderMessage.textContent = 'add something to your cart first';
    return;
  }

  const customer = customerInput.value.trim();
  if (!customer) {
    orderMessage.textContent = 'please enter your name first';
    customerInput.focus();
    return;
  }

  const total = cart.reduce((acc, item) => acc + item.qty * item.price, 0);

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer, items: cart, total })
    });

    const data = await res.json();

    if (data.error) {
      orderMessage.textContent = data.error;
      orderConfirmation.classList.add('hidden');
    } else {
      orderMessage.textContent = 'order placed, thanks!';
      orderConfirmation.textContent = `Your Order ID is #${data.order.id} — save it to track your order status.`;
      orderConfirmation.classList.remove('hidden');
      cart = [];
      customerInput.value = '';
      updateUI();
    }
  } catch (err) {
    orderMessage.textContent = 'could not reach server';
    console.error(err);
  }
};

// Customer order tracking - look up an order by its ID, no login required
trackOrderBtn.onclick = async () => {
  const id = trackOrderId.value.trim();

  if (!id) {
    trackResult.textContent = 'please enter an order ID';
    trackResult.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch(`/api/orders/${id}`);
    const data = await res.json();

    if (!res.ok) {
      trackResult.classList.remove('track-success-box');
      trackResult.classList.add('track-error-box');
      trackResult.innerHTML = `<p class="track-error">✕ ${data.error || 'order not found'}</p>`;
      trackResult.classList.remove('hidden');
      return;
    }

    const itemsList = data.items.map(i => `${i.name} × ${i.qty}`).join(', ');
    trackResult.classList.remove('track-error-box');
    trackResult.classList.add('track-success-box');
    trackResult.innerHTML = `
      <p class="track-success-title">✓ Order found</p>
      <p><strong>Order #${data.id}</strong> — <span class="status-badge status-${data.status.toLowerCase()}">${data.status}</span></p>
      <p>Customer: ${data.customer}</p>
      <p>Items: ${itemsList}</p>
      <p>Total: ${data.total_price} ETB</p>
      <p>Placed: ${data.date_time}</p>
    `;
    trackResult.classList.remove('hidden');
  } catch (err) {
    trackResult.innerHTML = `<p class="track-error">could not reach server</p>`;
    trackResult.classList.remove('hidden');
    console.error(err);
  }
};
