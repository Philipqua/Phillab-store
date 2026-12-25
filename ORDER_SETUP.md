# Paid order storage and notifications

Paid orders are saved by the Paystack verification endpoint and the Paystack webhook. Both verify the transaction with Paystack before inserting the order. The order reference is unique, so webhook retries and the customer return page do not create duplicate orders or duplicate merchant emails.

## Cloudflare Pages setup

1. Create a D1 database in Cloudflare and apply [`migrations/0001_create_orders.sql`](migrations/0001_create_orders.sql) in the D1 console.
2. In the Pages project, add a D1 database binding named `ORDERS_DB` pointing to that database. Add it to the Production environment (and Preview too if you test checkout on preview deployments), then redeploy.
3. Create a Resend API key and verify the sending domain/address in Resend. Set these Pages variables:
   - `RESEND_API_KEY` — Resend API key (secret).
   - `RESEND_FROM_EMAIL` — verified sender, for example `Phillab Store <orders@phillab.store>`.
   - `ORDER_NOTIFICATION_EMAIL` is optional; if unset, order alerts go to `support@phillab.store`.
4. In Paystack dashboard, set the webhook URL to `https://phillab.store/api/paystack-webhook`. Paystack signs webhook requests with the same `PAYSTACK_SECRET_KEY` already used by checkout.
5. Redeploy the Pages project after adding the binding and variables.

The customer return page clears the cart only after Paystack confirms payment and the server confirms the order was saved. The webhook provides a second server-to-server path if the customer closes the page before returning. If Resend is not configured, the verified order is still stored and the order's notification status is marked `not_configured`; no email can be delivered until the sender settings are added.

## Checking saved orders

In the Cloudflare D1 console, query the `orders` table. It stores the Paystack reference, payment amount/currency, customer and delivery details, purchased item JSON, paid time, and merchant notification status. Restrict database access because this table contains customer personal information.
