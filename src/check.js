import { collectFiles, lineAt } from './walk.js';
import { finalize } from './report.js';

const REQ = String.raw`(?:body|req\.body|request\.body|json|data|params|input|payload|args)\s*(?:\.|\?\.)\s*`;
const PAYMENT_CONTEXT = /checkout\.sessions\.create|paymentIntents\.create|invoiceItems\.create|paymentLinks\.create|orders\.create|createOrder|purchase_units|createCheckout|custom_price|prices\.create/;

const RULES = [
  {
    id: 'PRICE001',
    severity: 'high',
    title: 'The amount charged comes from the request',
    re: new RegExp(String.raw`\b(?:unit_amount|amount|unit_amount_decimal|custom_price|value)\s*:\s*(?:Math\.round\(\s*)?(?:Number\(\s*|parseInt\(\s*|parseFloat\(\s*)?${REQ}\w+|\b(?:unit_amount|amount|custom_price)\s*:\s*(?:Math\.round\(\s*)?(?:price|amount|total|cost)\s*\*?\s*100?\b`, 'g'),
    detail: 'Anyone can edit the request in the browser dev tools and pay 1 cent for your product. The server charges whatever number it receives.',
    fix: 'Look the price up on the server (a Stripe price ID you chose, or your products table) from the product ID, never from an amount sent by the client.',
  },
  {
    id: 'PRICE002',
    severity: 'medium',
    title: 'The Stripe price ID comes from the request without an allowlist',
    re: new RegExp(String.raw`\bprice\s*:\s*${REQ}(?:price|priceId|price_id)\b`, 'g'),
    detail: 'The client can send any price ID from your Stripe account: an old cheaper plan, a test price, a one-off discount price.',
    fix: 'Accept a plan name ("pro", "team") and map it to price IDs on the server, or check the ID against a list of allowed ones.',
    allowlist: /ALLOWED_PRICES|allowedPrices|PRICE_IDS|PRICES\[|plans\[|\.includes\(\s*(?:priceId|price_id|body\.priceId)/,
  },
  {
    id: 'PRICE003',
    severity: 'low',
    title: 'The quantity comes from the request without bounds',
    re: new RegExp(String.raw`\bquantity\s*:\s*${REQ}\w+`, 'g'),
    detail: 'Negative, zero or huge quantities can break totals, stock or seat counts.',
    fix: 'Validate it on the server: an integer between 1 and a sensible maximum. Or set adjustable_quantity with min and max in Stripe Checkout.',
    allowlist: /Math\.min|Math\.max|clamp|z\.number\(\)[^;]*\.(?:min|max|int)|adjustable_quantity/,
  },
];

// Client-side code that computes a total and sends it to the server.
const CLIENT_SENDS_TOTAL = /JSON\.stringify\(\s*\{[^}]*\b(?:amount|total|price|unit_amount)\s*[:,}][^}]*\}\s*\)/;

export function check(root) {
  const files = collectFiles(root);
  const findings = [];
  let paymentFiles = 0;

  for (const file of files) {
    const c = file.content;
    const client = /^\s*['"]use client['"]/m.test(c) || /(^|\/)(components|hooks|pages(?!\/api))\//.test(file.relPath);

    if (client) {
      const m = CLIENT_SENDS_TOTAL.exec(c);
      if (m && /fetch\(|axios|\$fetch|invoke\(/.test(c) && /checkout|payment|order|pay/i.test(c)) {
        findings.push({
          id: 'PRICE004',
          severity: 'medium',
          title: 'The browser computes the total and sends it to the server',
          location: `${file.relPath}:${lineAt(c, m.index)}`,
          detail: 'If the server uses this number to create the payment, the price can be changed by the user. Check the endpoint that receives it.',
          fix: 'Send product IDs and quantities only. Compute the total on the server.',
        });
      }
      continue;
    }

    if (!PAYMENT_CONTEXT.test(c)) continue;
    paymentFiles++;
    for (const rule of RULES) {
      if (rule.allowlist?.test(c)) continue;
      for (const m of c.matchAll(rule.re)) {
        findings.push({
          id: rule.id,
          severity: rule.severity,
          title: rule.title,
          location: `${file.relPath}:${lineAt(c, m.index)}`,
          detail: `${rule.detail} (${m[0].trim()})`,
          fix: rule.fix,
        });
        break;
      }
    }
  }

  return finalize({
    tool: 'checkout-price-guard',
    header: [`${paymentFiles} file(s) creating payments, in ${files.length} source files`],
    findings,
    okMessage: paymentFiles ? 'Prices are decided on the server.' : 'No payment creation found in this folder.',
  });
}
