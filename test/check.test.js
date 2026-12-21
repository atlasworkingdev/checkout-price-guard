import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { check } from '../src/check.js';
import { makeProject } from './helpers.js';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'checkout-price-guard.js');
const ids = (r) => r.findings.map((f) => `${f.id}@${f.location}`).sort();

test('Stripe checkout trusting the client amount, price and quantity', () => {
  const p = makeProject({
    'app/api/checkout/route.ts': [
      'export async function POST(req: Request) {',
      '  const body = await req.json();',
      '  const session = await stripe.checkout.sessions.create({',
      "    mode: 'payment',",
      '    line_items: [',
      "      { price_data: { currency: 'eur', product_data: { name: body.name }, unit_amount: body.price * 100 }, quantity: body.qty },",
      '      { price: body.priceId, quantity: 1 },',
      '    ],',
      '  });',
      '}',
    ].join('\n'),
    'src/components/Cart.tsx': "'use client';\nconst pay = () => fetch('/api/checkout', { method: 'POST', body: JSON.stringify({ items, total: cartTotal }) });",
  });
  try {
    assert.deepEqual(ids(check(p.root)), [
      'PRICE001@app/api/checkout/route.ts:6',
      'PRICE002@app/api/checkout/route.ts:7',
      'PRICE003@app/api/checkout/route.ts:6',
      'PRICE004@src/components/Cart.tsx:2',
    ]);
  } finally {
    p.cleanup();
  }
});

test('PayPal order and Lemon Squeezy custom price from the request', () => {
  const p = makeProject({
    'server/paypal.js': "app.post('/orders', async (req, res) => {\n  const order = await paypal.orders.create({ purchase_units: [{ amount: { currency_code: 'USD', value: req.body.total } }] });\n});",
    'supabase/functions/ls-checkout/index.ts': "const { data } = await createCheckout(storeId, variantId, { customPrice: 0, custom_price: Number(body.amount) });",
  });
  try {
    assert.deepEqual(ids(check(p.root)), ['PRICE001@server/paypal.js:2', 'PRICE001@supabase/functions/ls-checkout/index.ts:1']);
  } finally {
    p.cleanup();
  }
});

test('server-side prices and allowlists pass', () => {
  const p = makeProject({
    'app/api/checkout/route.ts': [
      "const PRICES = { pro: process.env.STRIPE_PRICE_PRO, team: process.env.STRIPE_PRICE_TEAM };",
      'export async function POST(req: Request) {',
      '  const { plan, seats } = await req.json();',
      '  const price = PRICES[plan];',
      "  if (!price) return new Response('Unknown plan', { status: 400 });",
      "  return stripe.checkout.sessions.create({ mode: 'subscription', line_items: [{ price, quantity: Math.min(Math.max(1, body.seats), 50) }] });",
      '}',
    ].join('\n'),
    'app/api/intent/route.ts': "const product = await db.product.findUnique({ where: { id: body.productId } });\nawait stripe.paymentIntents.create({ amount: product.priceCents, currency: 'eur' });",
  });
  try {
    assert.deepEqual(check(p.root).findings, []);
  } finally {
    p.cleanup();
  }
});

test('CLI', () => {
  const p = makeProject({ 'api/pay.js': 'export default async (req, res) => stripe.paymentIntents.create({ amount: req.body.amount, currency: "usd" });' });
  try {
    const r = spawnSync(process.execPath, [cli, p.root], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /req\.body\.amount/);
  } finally {
    p.cleanup();
  }
});

test('values destructured from the request body are traced to the payment', () => {
  const p = makeProject({
    'app/api/checkout/route.ts': [
      'export async function POST(req: Request) {',
      '  const { price, qty } = await req.json();',
      '  return stripe.checkout.sessions.create({',
      "    line_items: [{ price_data: { currency: 'eur', unit_amount: price * 100 }, quantity: qty }],",
      '  });',
      '}',
    ].join('\n'),
    'api/intent.js': 'export default async (req, res) => {\n  const amount = Number(req.body.amount);\n  await stripe.paymentIntents.create({ amount, currency: "eur" });\n};',
  });
  try {
    assert.deepEqual(ids(check(p.root)), [
      'PRICE001@api/intent.js:3',
      'PRICE001@app/api/checkout/route.ts:4',
      'PRICE003@app/api/checkout/route.ts:4',
    ]);
  } finally {
    p.cleanup();
  }
});
