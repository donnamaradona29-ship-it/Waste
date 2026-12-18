VaalLift | Private pilot
========================
This is a server app. Opening index.html directly will not work.
Extract the zip. Install Node.js 24 LTS. In the extracted folder run

    node server.mjs

Open http://localhost:3000 on the host. Use separate browser profiles for customer and driver. Register both. After checking the driver's identity, vehicle and eligibility offline, open a second terminal in the same directory and run

    node server.mjs approve driver@example.com

Replace the example with the registered lowercase email. Refresh the driver screen.

Phone deployment
----------------
Use one persistent Node server and a private HTTPS reverse proxy. Keep the application directory outside any public web root. Proxy all paths to 127.0.0.1:3000, preserving Origin. Set ORIGIN to the exact HTTPS origin without a trailing slash before starting the server. Restrict access to pilot testers, rate limit requests at the proxy and back up pilot.sqlite securely. Example PowerShell configuration

    $env:ORIGIN = "https://pilot.example.org"
    node server.mjs

Example Caddyfile for a domain pointed to the host (replace the example domain and restrict access upstream)

    pilot.example.org {
        reverse_proxy 127.0.0.1:3000
    }

Both phones open the same HTTPS URL. Customer books, driver accepts and starts driving. Tap Share GPS and allow location. Keep the driver page visible. The customer screen checks every five seconds and offers a map link for the latest fix. Reopen the link for updated coordinates. Stop sharing before closing the app. A stale fix disappears from the customer screen after 45 seconds but the database retains the last point until sharing stops or collection is confirmed.

Payments
--------
Cash is the default. Drivers confirm only after receiving cash. For hosted checkout set PAYSTACK_SECRET in the server secret manager to a South African Paystack test secret (sk_test_...) and restart. Never put keys in HTML. Use a separate test database (DB environment variable). Select Paystack when booking. After collection, pay with test credentials and return to the app. Use Check payment status if the redirect is interrupted. The server verifies reference, currency, amount and transaction status. See https://paystack.com/docs/api/transaction/
No automated payouts, webhooks, refunds or abandoned checkout recovery. Reconcile unresolved payments in Paystack before retrying. Do not use live keys for this pilot.

Before wider rollout
--------------------
Use fictitious details during testing. Review registration and account recovery, driver screening, waste handling and disposal procedures, location consent, data retention and deletion, payment reconciliation and access controls before real bookings. Prices are examples. Disposal is self-reported. No background tracking, automatic matching or notifications.
