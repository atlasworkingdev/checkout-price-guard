#!/usr/bin/env node
import { main } from '../src/cli.js';
import { check } from '../src/check.js';

await main({
  name: 'checkout-price-guard',
  usage: 'checkout-price-guard [path] [options]',
  description: 'Finds payments whose amount, price ID or quantity are decided by the browser\n(Stripe, PayPal, Lemon Squeezy).',
  positional: 'path',
  run: (opts) => check(opts.path),
});
