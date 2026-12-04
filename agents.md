# Club Retro agent instructions

Maintain both the customer storefront and the private staff admin. Read [design.md](design.md) for the interface and [architecture.md](architecture.md) for setup, data ownership, and verification.

- Keep the storefront connected to published database records. Draft and archived jerseys, their private images, unpublished collections, and unpublished banners must stay out of public responses.
- Reuse the same catalog price rules in browsing and checkout. Use integer paise. Preserve the historical product, price, size, and quantity on each order.
- Commit the order, stock update, and initial WhatsApp alert together. Identical retry requests must return the same order. Cancelling an eligible order must restore inventory once.
- Keep private admin writes behind the same-origin staff session. Keep customer phone numbers, addresses, and credentials out of public responses, alert bodies, and logs.
- Keep the WhatsApp worker and API easy to run separately. Do not resend an ambiguous request automatically. Use simulation or mocked provider responses in automated tests.
- Keep dependencies pinned. Get the user's approval before adding or installing dependencies. The storefront and admin currently use native HTML, CSS and JavaScript with FastAPI.
- Verify behavior across desktop and phone layouts. Run both SQLite and PostgreSQL tests for changes to pricing, order transactions, or queue work.
