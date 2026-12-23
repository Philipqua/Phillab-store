// Loaded after the storefront script; replaces its addToCart and checkout
window.addToCart = function (id, btn) {
  const p = allProducts.find((x) => String(x.id) === String(id));
  if (!p) return;
  let line = cart.find((c) => String(c.id) === String(id));
  if (line) line.qty++;
  else cart.push((line = { id: p.id, qty: 1, image: p.image }));
  Object.assign(line, { name: p.title, price: p.price_usd, exp: p.exp, sig: p.sig });
  saveCart();
  if (btn) {
    const html = btn.innerHTML;
    btn.textContent = "✓ Added";
    setTimeout(() => (btn.innerHTML = html), 1200);
  }
};

window.checkout = function () {
  if (!cart.length) return alert("Your cart is empty.");
  const box = document.createElement("dialog");
  const total = cart.reduce((sum, item) => sum + Number(item.price) * Number(item.qty), 0);
  box.innerHTML = `
    <style>
      .ph-checkout-dialog {
        width: min(480px, calc(100% - 28px)); max-height: min(92vh, 760px); padding: 0;
        overflow: auto; border: 1px solid #353a4c; border-radius: 18px;
        background: #1a1d28; color: #e4e6f0; box-shadow: 0 24px 80px #0009;
        font: 15px/1.5 'Segoe UI', system-ui, sans-serif;
      }
      .ph-checkout-dialog::backdrop { background: #070910c9; backdrop-filter: blur(5px); }
      .ph-checkout-dialog * { box-sizing: border-box; }
      .ph-checkout-head { padding: 24px 26px 20px; background: linear-gradient(135deg,#25213e,#1a1d28 72%); border-bottom: 1px solid #353a4c; }
      .ph-checkout-brand { color: #a29bfe; font-size: 12px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
      .ph-checkout-title { margin: 5px 0 4px; font-size: 24px; line-height: 1.25; }
      .ph-checkout-subtitle { margin: 0; color: #a6a9b9; font-size: 13px; }
      .ph-checkout-close { float: right; width: 34px; height: 34px; border: 1px solid #44495b; border-radius: 9px; color: #c6c8d3; font-size: 21px; line-height: 1; }
      .ph-checkout-body { display: grid; gap: 16px; padding: 22px 26px 26px; }
      .ph-checkout-total { display: flex; justify-content: space-between; align-items: center; padding: 13px 15px; border: 1px solid #37334f; border-radius: 11px; background: #211f32; }
      .ph-checkout-total span:first-child { color: #b5b4c5; font-size: 13px; }
      .ph-checkout-total strong { color: #c1baff; font-size: 20px; }
      .ph-checkout-methods { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .ph-checkout-method { display: flex; align-items: center; gap: 10px; min-height: 62px; padding: 10px 12px; border: 1px solid #383d4e; border-radius: 11px; background: #20232f; }
      .ph-checkout-method-icon { display: grid; place-items: center; width: 34px; height: 34px; flex: 0 0 34px; border-radius: 9px; background: #302b51; color: #c1baff; font-size: 11px; font-weight: 800; }
      .ph-checkout-method strong { display: block; font-size: 13px; }
      .ph-checkout-method small { display: block; color: #9398aa; font-size: 11px; }
      .ph-checkout-label { margin: 0 0 -10px; color: #b5b8c7; font-size: 13px; font-weight: 700; }
      .ph-checkout-form input, .ph-checkout-form textarea { width: 100%; padding: 12px 13px; border: 1px solid #383d4e; border-radius: 9px; background: #12141c; color: #e4e6f0; font: inherit; outline: none; }
      .ph-checkout-form input::placeholder, .ph-checkout-form textarea::placeholder { color: #777d90; }
      .ph-checkout-form input:focus, .ph-checkout-form textarea:focus { border-color: #8074f0; box-shadow: 0 0 0 3px #6c5ce733; }
      .ph-checkout-form textarea { min-height: 78px; resize: vertical; }
      .ph-checkout-fields { display: grid; gap: 10px; }
      .ph-checkout-pay { width: 100%; padding: 13px 16px; border: 0; border-radius: 10px; background: linear-gradient(135deg,#7667ef,#5a4bd1); color: #fff; font: inherit; font-weight: 800; box-shadow: 0 8px 20px #5a4bd133; }
      .ph-checkout-pay:hover:not(:disabled) { filter: brightness(1.1); }
      .ph-checkout-pay:disabled { cursor: wait; opacity: .72; }
      .ph-checkout-note { margin: -7px 0 0; color: #9297a9; font-size: 11px; text-align: center; }
      .ph-checkout-error { margin: 0; color: #ff938b; font-size: 13px; }
      @media (max-width: 420px) { .ph-checkout-head { padding: 20px; } .ph-checkout-body { padding: 18px 20px 22px; } .ph-checkout-methods { grid-template-columns: 1fr; } }
    </style>
    <form class="ph-checkout-form">
      <header class="ph-checkout-head">
        <button class="ph-checkout-close" type="button" data-close aria-label="Close checkout">×</button>
        <div class="ph-checkout-brand">Phillab Store · Secure checkout</div>
        <h2 class="ph-checkout-title">Almost yours.</h2>
        <p class="ph-checkout-subtitle">Add your delivery details to continue to Paystack.</p>
      </header>
      <div class="ph-checkout-body">
        <div class="ph-checkout-total"><span>Your order total</span><strong>$${total.toFixed(2)}</strong></div>
        <div class="ph-checkout-methods" aria-label="Available payment methods">
          <div class="ph-checkout-method"><span class="ph-checkout-method-icon" aria-hidden="true">MoMo</span><span><strong>Mobile Money</strong><small>Pay with your MoMo wallet</small></span></div>
          <div class="ph-checkout-method"><span class="ph-checkout-method-icon" aria-hidden="true">CARD</span><span><strong>Debit or credit</strong><small>Visa, Mastercard &amp; more</small></span></div>
        </div>
        <p class="ph-checkout-label">Delivery details</p>
        <div class="ph-checkout-fields">
          <input name="name" autocomplete="name" placeholder="Full name" required>
          <input name="email" type="email" autocomplete="email" placeholder="Email address" required>
          <input name="phone" type="tel" autocomplete="tel" placeholder="Phone number" required>
          <textarea name="address" autocomplete="street-address" placeholder="Delivery address, city and region" required></textarea>
        </div>
        <p class="ph-checkout-error" role="alert" hidden></p>
        <button class="ph-checkout-pay" type="submit">Continue securely with Paystack →</button>
        <p class="ph-checkout-note">Choose Mobile Money or card on Paystack. Payments are securely processed in Ghana cedis.</p>
      </div>
    </form>`;
  box.className = "ph-checkout-dialog";
  document.body.appendChild(box);
  box.querySelector("[data-close]").onclick = () => box.close();
  box.onclose = () => box.remove();
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const pay = e.target.querySelector("[type=submit]");
    const error = e.target.querySelector(".ph-checkout-error");
    pay.disabled = true;
    pay.textContent = "Connecting to Paystack…";
    error.hidden = true;
    try {
      const res = await fetch("/api/paystack-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart, customer: Object.fromEntries(new FormData(e.target)) })
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "Unable to start checkout.");
      location.href = data.url;
    } catch (err) {
      error.textContent = err.message || "Unable to start checkout.";
      error.hidden = false;
      pay.disabled = false;
      pay.textContent = "Continue securely with Paystack →";
    }
  };
  box.showModal();
};
