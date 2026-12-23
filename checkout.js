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
  box.style.cssText = "width:min(360px,90vw);padding:20px;border:0;border-radius:12px";
  box.innerHTML = `
    <form style="display:grid;gap:10px">
      <strong>Delivery details</strong>
      <input name="name" placeholder="Full name" required>
      <input name="email" type="email" placeholder="Email" required>
      <input name="phone" type="tel" placeholder="Phone number" required>
      <textarea name="address" placeholder="Delivery address, city and region" required></textarea>
      <small>You will pay in Ghana cedis on Paystack.</small>
      <button type="submit">Pay with Paystack</button>
      <button type="button" data-close>Cancel</button>
    </form>`;
  document.body.appendChild(box);
  box.querySelector("[data-close]").onclick = () => box.close();
  box.onclose = () => box.remove();
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const pay = e.target.querySelector("[type=submit]");
    pay.disabled = true;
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
      alert(err.message || "Unable to start checkout.");
      pay.disabled = false;
    }
  };
  box.showModal();
};
