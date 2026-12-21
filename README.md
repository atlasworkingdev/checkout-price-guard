# checkout-price-guard

[![test](https://github.com/atlasworkingdev/checkout-price-guard/actions/workflows/test.yml/badge.svg)](https://github.com/atlasworkingdev/checkout-price-guard/actions/workflows/test.yml)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![dependencies](https://img.shields.io/badge/dependencies-0-blue)
[![license](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

The cart computes the total in the browser, sends it to `/api/checkout`, and the server creates a Stripe session with that amount. It works, and anyone who opens the dev tools can change the total to 0.01 before it is sent. This pattern shows up all the time in shops built quickly.

`checkout-price-guard` finds the payments whose amount, price or quantity are decided by the client.

![checkout-price-guard output](docs/screenshot.png)

## What it checks

| ID | Severity | Problem |
| --- | --- | --- |
| `PRICE001` | high | The amount charged comes from the request (`unit_amount: body.price * 100`, a `price` destructured from `req.json()`, PayPal `value: req.body.total`, Lemon Squeezy `custom_price`) |
| `PRICE002` | medium | The Stripe price ID comes from the request and is not checked against a list |
| `PRICE003` | low | The quantity comes from the request with no bounds |
| `PRICE004` | medium | A client component computes a total and posts it to a payment endpoint |

It looks at files that create payments: Stripe Checkout sessions, Payment Intents, Payment Links and invoice items, PayPal orders, and Lemon Squeezy checkouts. Server-side lookups (`PRICES[plan]`, a product read from the database) and bounded quantities (`Math.min`, zod `.max()`, `adjustable_quantity`) are not reported.

## Installation

No install needed and no dependencies. You need Node.js 18 or newer.

```bash
npx github:atlasworkingdev/checkout-price-guard
```

Or clone it and run it directly:

```bash
git clone https://github.com/atlasworkingdev/checkout-price-guard.git
node checkout-price-guard/bin/checkout-price-guard.js path/to/your/app
```

## Usage

```bash
npx github:atlasworkingdev/checkout-price-guard
npx github:atlasworkingdev/checkout-price-guard ../shop --fail-on medium
```

Every command also accepts `--json` for machine-readable output and `--fail-on <high|medium|low|none>` to choose when the exit code is 1 (default: `high`). Exit code 2 means a usage error.

## Example fix

Before:

```ts
const body = await req.json();
await stripe.checkout.sessions.create({
  line_items: [{ price_data: { currency: 'eur', unit_amount: body.total * 100, product_data: { name: 'Order' } }, quantity: 1 }],
});
```

After:

```ts
const { items } = await req.json(); // [{ productId, quantity }]
const products = await db.product.findMany({ where: { id: { in: items.map((i) => i.productId) } } });

await stripe.checkout.sessions.create({
  mode: 'payment',
  line_items: items.map((i) => {
    const product = products.find((p) => p.id === i.productId);
    if (!product) throw new Error('Unknown product');
    return { price: product.stripePriceId, quantity: Math.min(Math.max(1, i.quantity), 10) };
  }),
});
```

## Limits

Pattern-based: it follows values read directly from the request body (`const { price } = await req.json()`), but when the amount goes through several functions before reaching Stripe, it may not be traced. A clean result means the obvious patterns are absent, not that every flow is safe. Test it yourself too: change the amount in the request with your browser's dev tools and see what Stripe charges.

## Development

```bash
npm test
```

The tests use the built-in Node test runner and throwaway projects created at runtime.

## Contact

If it finds something and you'd rather have someone fix it, I'm on X: [@rivesandev](https://x.com/rivesandev).

## License

[MIT](LICENSE)
