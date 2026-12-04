# Club Retro agent instructions

## Project scope

Maintain the guest checkout, order recording, and store WhatsApp alert flow. Keep the staff order view usable for people who do not write code. Read [design.md](design.md) for interface behavior and [architecture.md](architecture.md) for data flow and verification.

## Implementation rules

- Keep checkout, stock updates, and the initial alert record in one transaction. Replays of a checkout key must return the same receipt and leave stock untouched.
- Calculate totals on the server using integer paise and saved stock prices. Preserve item, size, quantity, and price snapshots on orders.
- Route alerts to the server-configured store number. Keep customer names, phone numbers, and addresses in the signed-in order view. Keep credentials and customer data out of logs, commits, demo fixtures, and test outputs.
- Use the database-backed alert worker. Keep unknown delivery outcomes separate from confirmed failures and require reconciliation before resending an ambiguous alert.
- Retain the Figma-derived visual treatment and editable form fields. Support keyboard navigation and narrow mobile screens. Put server errors close to the relevant action and explain how to retry.
- Obtain the user's approval before installing or adopting new dependencies. List exact versions and distinguish runtime packages from development tools. Keep the project limited to requested features.
- Use simulated WhatsApp in local and automated tests. Ask before sending a test message to a real number unless the user has explicitly authorized that recipient and send.
- Run the checkout tests and check affected screens on laptop and phone widths. When changing SQL or notification concurrency, run the tests against PostgreSQL as well as SQLite.
