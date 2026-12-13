# Nexora Store Engineering Notes

This file is the source of truth for future code updates. Read it before changing backend, frontend, database, payment, auth, or admin flows.

## Current Architecture

- Frontend: Next.js App Router in `frontend/`.
- Backend: Express/TypeScript in `backend/`, intended to run on Railway.
- Primary database: one Supabase project.
- Current data provider: `DATA_STORE_PROVIDER=supabase`.
- Firestore is intentionally disabled with `FIRESTORE_ENABLED=false`.
- Product images and visual assets must be stored outside Supabase, currently Cloudinary or another CDN URL.
- Supabase currently uses the generic JSONB document table in `supabase/schema.sql`:
  - `public.app_documents(mode, collection, doc_id, data, created_at, updated_at)`.
  - Keep all Auth, Product, Payment, Order, Stock, Voucher, and CMS data in the same Supabase project.

## Payment Gateway

- Production payment gateway is Pakasir.
- `.env` must use:
  - `PAYMENT_GATEWAY=pakasir`
  - `PAKASIR_ENABLED=true`
  - `PAKASIR_BASE_URL=https://app.pakasir.com`
  - `PAKASIR_PROJECT_SLUG=<project-slug>`
  - `PAKASIR_API_KEY=<secret-api-key>`
  - `PAKASIR_METHOD=qris`
- Pakasir integration lives in `backend/src/services/pakasir-gateway.ts`.
- Gateway selection lives in `backend/src/services/payment-gateway.ts`.
- Runtime uses `createPaymentGateway()` in `backend/src/services/runtime.ts`.
- Pakasir webhook endpoint:
  - `/webhooks/pakasir`
  - `/webhook`
- Payment status must be verified by backend with Pakasir transaction detail API before releasing stock/access.
- Pakasir fee logic is intentionally split into product/order amount, gateway amount, and buyer payable amount:
  - `baseAmount`: product subtotal after voucher, before Pakasir/app fee.
  - `serviceFee`: app-side Pakasir fee estimate added into the store transaction amount.
  - `order.total`: store transaction amount, `baseAmount + serviceFee`; this is the amount used for invoice, revenue, finance, order summaries, and Pakasir `transactioncreate` request amount.
  - `paymentSession.gatewayAmount`: Pakasir transaction amount expected in webhook/status detail; this should match Pakasir webhook payload `amount`.
  - `paymentSession.amount`: buyer-facing payable amount returned by Pakasir, which can be higher than `gatewayAmount` when Pakasir adds buyer fee because fee by merchant is OFF.
  - Example: product `5000`, app/Pakasir estimate fee `347`, `order.total = gatewayAmount = webhook amount = 5347`, buyer may pay `5695` on Pakasir. Do not record `5695` as order/revenue total.
- Pakasir webhook payload `amount` must be treated as the gateway transaction amount (`gatewayAmount`), not necessarily the final amount paid by buyer on the Pakasir page.
- Webhook `200` only means the webhook was accepted. Stock/access may be released only after backend verifies Pakasir transaction detail and confirms a paid/success/completed status.
- Pakasir status checks must try the webhook amount first when present, then `paymentSession.gatewayAmount`, then safe historical fallback amounts so older sessions can still settle.
- If a session document has expired/been archived, admin/manual success handling must restore enough payment session context from `order.paymentSessionArchive` instead of failing with `Payment session not found`.
- Do not expose `PAKASIR_API_KEY` to frontend.
- Do not commit real secret keys. If a secret was pasted into chat or logs, rotate it before production.

## OCR And Manual Proof Upload

- OCR/manual proof upload is disabled for external gateway payment sessions.
- For Pakasir sessions, user must not see upload proof UI.
- Frontend must treat any `paymentGateway !== "manual_qris"` as external gateway.
- Backend must reject proof upload for external gateway sessions.
- New checkout/payment-session creation must use the active payment gateway. Do not create new manual QRIS sessions or fallback to manual QRIS.
- Sandbox payment simulation has been disabled for customer UI; payment testing should use the active gateway flow.
- Do not store payment proof images as base64 in Supabase.
- If payment proof support is ever reintroduced, upload image to external storage/CDN and store only a small URL plus metadata.

## Admin Developer Session

- Admin "Pinjam Sesi" / Developer Session must remain available, but it must use Supabase/store user profiles, not Firebase Auth or Firestore.
- The admin resolve endpoint is `/admin/developer/impersonation/resolve`.
- The endpoint must lookup the target by email from the active data store user profile collection (`users` in Supabase JSONB documents).
- Frontend may send `x-developer-impersonate-email` on non-admin storefront requests only after the admin has resolved the target profile.
- Backend auth may honor `x-developer-impersonate-email` only for active `owner` or `developer` users, and must resolve the impersonated user through Supabase/store profiles.
- Do not use Firebase Auth `getUserByEmail` or Firestore for developer session lookup.

## Egress And Payload Rules

Supabase Free has limited egress, so payload discipline is mandatory.

- Never use or introduce `select('*')` style queries.
- Never send entire collections to the browser.
- Every list endpoint must use pagination or hard limits.
- Default public/customer list limit should be 20 items or less.
- Admin list limit should stay summary-first; fetch detail only when an admin opens one item.
- Do not store or return binary/base64 images from Supabase.
- Store product image references as short URLs such as Cloudinary URLs in `productLogoUrl`.
- Keep product/order summaries small:
  - Product catalog should include only UI fields needed by catalog cards.
  - Order list should exclude delivered credentials, payment proof images, OCR diagnostics, recovery errors, and long descriptions.
  - Admin transaction bootstrap should send summaries only; detail comes from `/admin/transactions/:id`.
- Keep checkout and tracking payment polling at 10 seconds or slower.
- Stop polling when order/payment is terminal:
  - `success`
  - `refund`
  - `expired`
  - `rejected_proof`
  - `failed_verification`
- Poll only while the document is visible when possible.

## Current Egress Estimate

Because images are stored on Cloudinary, Supabase mainly serves JSON.

Approximate Supabase egress after the current optimizations:

- Catalog/home bootstrap with 20 products: 40-90 KB.
- Cart mutation: 5-20 KB.
- Create checkout with Pakasir: 20-60 KB.
- Tracking order list with 20 compact orders: 30-100 KB.
- One order detail: 15-80 KB.
- Payment polling request: 3-15 KB.
- Admin transaction summary with 100 orders: 100-300 KB.

Approximate customer checkout journey:

- Catalog: 70 KB.
- Cart updates: 30 KB.
- Checkout/payment creation: 50 KB.
- Six payment polls: 60 KB.
- Order detail: 50 KB.
- Total: about 260 KB before overhead.

With 5 GB Supabase egress, this can handle roughly 8,000-10,000 checkout journeys per month after overhead, or 30,000-40,000 catalog-only visitors per month. These are estimates, not billing guarantees.

## Realtime Behavior

- The app should feel realtime, but it is not pure websocket realtime.
- Catalog uses short cache and may update within 15-60 seconds.
- Cart updates are immediate API mutations.
- Payment status is updated through Pakasir webhook plus controlled polling.
- Tracking page polling should remain around 10 seconds.
- Admin dashboard should use manual refresh or summary reload, not full realtime detail streaming.
- Do not add Supabase Realtime subscriptions for whole products/orders collections. If realtime is needed later, subscribe only to tiny event rows such as `payment_status_changed`.

## Validation Before Database Access

- Validate inputs in backend memory before touching Supabase.
- Bad input must return `400 Bad Request`.
- Reject invalid or empty ids, emails, page/limit values, negative quantities, and overlarge payloads.
- Helper guard file: `backend/src/lib/request-guards.ts`.
- Keep request limits strict:
  - `limit` max 20 for public/customer lists.
  - Text query fields must be bounded.
  - Image data URLs are not allowed for gateway payment flow.

## Important Backend Files

- `backend/src/services/pakasir-gateway.ts`: Pakasir API adapter.
- `backend/src/services/payment-gateway.ts`: chooses the active payment gateway.
- `backend/src/services/runtime.ts`: builds runtime services.
- `backend/src/routes/checkout.ts`: checkout, payment sessions, payment status, proof upload rejection.
- `backend/src/routes/webhooks.ts`: gateway webhook handling.
- `backend/src/routes/orders.ts`: customer order list/detail with compact list payload.
- `backend/src/routes/catalog.ts`: catalog bootstrap/product pagination and compact product serialization.
- `backend/src/routes/admin.ts`: admin summaries, detail-on-demand transaction flow.
- `backend/src/services/supabase-rest-client.ts`: Supabase REST access. Keep selects specific.
- `backend/src/services/supabase-store.ts`: Supabase document store.

## Important Frontend Files

- `frontend/lib/api.ts`: API client, cache, default pagination.
- `frontend/components/checkout-page.tsx`: checkout and Pakasir payment UI.
- `frontend/components/tracking-page.tsx`: order tracking and controlled polling.
- `frontend/components/account-settings-page.tsx`: reseller upgrade payment flow.
- `frontend/components/admin-page.tsx`: admin dashboard summary/detail flow.
- `frontend/components/auth-provider.tsx`: Supabase auth integration.
- `frontend/lib/supabase-auth-client.ts`: Supabase client auth helpers.

## Rules For Future Changes

- Prefer backend/server-side data loading over client-side fetch loops.
- Do not add `useEffect` data fetching without a correct dependency array and a clear stop condition.
- Do not reduce polling interval below 10 seconds without a strong reason.
- Do not re-enable Firestore unless explicitly requested.
- Do not add new Firestore/Firebase dependencies to backend runtime, auth, admin, payment, stock, or product flows. Legacy Firebase store files may still exist for compilation compatibility only and must not be selected at runtime.
- Keep `backend/src/services/firestore-toggle.ts` returning Supabase/local only; production must stay on Supabase.
- Do not split Auth, Product, and Payment into different Supabase projects.
- Do not store product images, payment proofs, QR images, or binary/base64 blobs in database rows.
- Do not return full admin transaction details in bootstrap/list endpoints.
- Do not expose service role, Pakasir API key, admin key, or backend-only secrets to frontend.
- Run verification after changes:
  - `npm --prefix backend run typecheck`
  - `npm --prefix backend run build`
  - `npm --prefix frontend run lint`
  - `npm --prefix frontend run build`

## Recent Progress Notes

- Pakasir webhook/status flow was updated so completed webhook events are accepted, then verified against Pakasir transaction detail before finalizing orders.
- Pakasir amount handling was corrected to keep `order.total` aligned with webhook `amount`/`gatewayAmount`, while allowing `paymentSession.amount` to show a higher buyer-payable Pakasir total when fee by merchant is OFF.
- Admin status update for expired/archived sessions was adjusted to restore payment session context from `order.paymentSessionArchive`.
- Runtime data provider selection was simplified to Supabase/local only; Firestore is disabled at runtime.
- Admin "Pinjam Sesi" was migrated to Supabase/store profile lookup and must remain available.
- Manual QRIS creation and sandbox payment simulation were removed from new customer payment flows; Pakasir is the production gateway.
- Product lists in the public/reseller catalog and admin stock/catalog editors should be ordered alphabetically by product name.
- Mobile catalog cards now show a compact two-line product description instead of hiding product descriptions on small screens.
- Latest required verification after these payment/auth/admin changes passed:
  - `npm --prefix backend run typecheck`
  - `npm --prefix backend run build`
  - `npm --prefix frontend run lint` (passes with existing non-blocking warnings)
  - `npm --prefix frontend run build`

## Known Technical Debt

- The current Supabase schema uses JSONB documents. It works, but normalized tables would reduce egress and improve indexed filtering.
- Best next database step:
  - `products`
  - `orders`
  - `payment_sessions`
  - `inventory_accounts`
  - `vouchers`
  - `user_profiles`
- Keep the current JSONB schema until a planned migration is done carefully.
- If normalized schema is introduced, migrate with backward compatibility and avoid downtime.
