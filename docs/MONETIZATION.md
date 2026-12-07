# Private Owner Monetization Guide (Not Shown on Website)

All revenue, payouts, and billing records stay strictly off the public SILENT VPN website and inside your private Control Plane database (`billing_orders` table) + owner payment accounts.

---

## How the Main Admin Earns Money

1. **SILENT Pro Individual Subscriptions (\$4.99–\$7.99/month)**
   - **Free Tier (`$0`):** Users register free, auto-connect to Free-tier servers only (`local-dev-01`, `in-bom-01`, `sg-sin-01`), limited to `1` device and no `wireguard-over-tls443` / Split Tunneling.
   - **Pro Tier (Paid):** Unlocks Premium locations (`Germany`, `United States`, `United Kingdom`), dual-layer `wireguard-over-tls443`, Split Tunneling, and up to `10` active devices.
   - **Admin Exemption:** Any trusted user you promote with **Make Admin** in `/admin` automatically receives full Pro + Admin Console permissions (`25` devices) free of charge.

2. **Two Ways to Accept Payments Without Exposing Revenue Online**
   - **Option A — Automated Checkout Links + Signed Webhook (`POST /api/v1/billing/webhook`):**
     1. Create a payment link in **Stripe**, **Razorpay** (for UPI/cards in India), **LemonSqueezy**, or **BTCPay** that collects the buyer's account email.
     2. Set `PAYMENT_WEBHOOK_SECRET=<your_secret>` in `backend/.env`.
     3. Point your webhook forwarder to send signed JSON `{ "event": "payment.succeeded", "email": "<buyer_email>", "amount_cents": 499, "currency": "USD", "provider": "stripe", "external_reference": "<txn_id>" }` with HMAC-SHA256 signature in header `X-Billing-Signature`.
     4. Backend immediately unlocks `plan_tier = "premium"` on the buyer's account and logs the order privately.
   - **Option B — Direct Payment (UPI / PayPal / Bank / Crypto) + Private CLI / Admin Activation:**
     1. Accept direct transfer from the customer for their SILENT Pro plan.
     2. Run our private CLI script (no UI needed) OR toggle `Switch to PREMIUM` in `/admin`:
        ```powershell
        python scripts/record_payment.py activate --email buyer@example.com --amount 4.99 --currency USD --provider upi --ref TXN_99182
        ```
     3. Inspect your private totals anytime strictly locally via terminal:
        ```powershell
        python scripts/record_payment.py ledger
        ```

3. **Higher-Margin B2B Streams**
   - **Small Team / Studio Packs:** Sell multi-seat bundles (e.g. 5–20 Pro accounts or custom VPS exit nodes).
   - **Dedicated Private Exit Nodes:** Spin up an isolated Ubuntu 24.04 VPS per enterprise client using `vpn-server/install_vm_node.sh` for monthly retainer fees.
