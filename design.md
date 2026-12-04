# Club Retro checkout design

The checkout and staff order screens use the Club Retro v0.1 [Figma design](https://www.figma.com/design/vT7vpP4rSrpheIPwnTKrCh) as their visual reference. The original parchment backdrop and transparent wordmark are separate assets. Warm paper panels, burgundy actions, and serif headings carry the existing storefront style into the checkout flow.

## Customer flow

| Screen or state | Behavior |
| --- | --- |
| Checkout | Review the jersey sizes, quantities, subtotal, delivery charge, and cash due. Enter a name, phone, street address, city, state, and six-digit Indian PIN. |
| Placing order | Disable the submit action while the request is in progress. Keep the checkout reference for a retry. |
| Stock or total changed | Refresh the summary and present a message so the customer can review the new quantity or total before submitting again. |
| Order placed | Show the order reference and amount due on delivery immediately after the order commits. Reopening the same browser tab can recover its receipt without recovering private delivery details. |

The summary is beside delivery details on wider screens and above them on narrow screens. Form controls have descriptive labels and visible keyboard focus.

The bundled checkout can build its own cart from the catalog API because the existing storefront source was unavailable. It supports several jersey sizes in one order. Demo inventory is seeded explicitly for local testing. When integrating the full storefront, the same checkout API can accept cart lines from that experience.

## Staff flow

Staff open **Staff orders**, sign in with their configured staff password, and select an order by reference. An order shows delivery details, jersey sizes and quantities, amount due, and the WhatsApp alert status. Staff can refresh the list, open the link from a WhatsApp alert, or retry an alert after a confirmed failure.

| Alert status | Meaning |
| --- | --- |
| Pending | The database has the alert. A worker will send it when due. |
| Sending | A worker has claimed the alert. |
| Accepted by WhatsApp | Meta accepted it. Delivery confirmation is still pending. |
| Delivered | Meta reported delivery or read status. |
| Check delivery | The send outcome is uncertain. Staff should reconcile it with WhatsApp before resending. |
| Failed | Meta confirmed rejection or a delivery failure, or the retry limit was reached. |
| Simulated | The local worker completed the alert without contacting Meta. |
