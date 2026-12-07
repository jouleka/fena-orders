# How AI was used

The code and tests were written by AI coding agents, with Claude Code for the interface and its reviews. I set the requirements, decided what had to be checked, and had each finding fixed, most with a new test. The product photos come from one generated image.

## What I specified

- Stock is reserved inside the order transaction and released on expiry and on refund.
- Currency, VAT and stock are decided by the API. The interface never computes a payable amount.
- Confirmation email goes through a durable outbox, is idempotent, and lands in a mailbox that can be inspected.
- Once the tests existed, an independent review of the backend for specific defects and regressions.

## Where I sent the work back

- **Passing tests were not enough.** After the interface was rebuilt I asked for a bug, performance and dead-code audit. It found an Undo offer that outlived its draft, a refresh that blanked the order list, and a keyboard shortcut that could submit an order twice.
- **Checked against the brief itself.** The new order list had merged order status and payment status into one label. They are separate again and a test asserts both.
- **Less code through reuse.** The interface worked but repeated itself. I asked for the same behaviour with shared pieces and the logic in one place. The draft now lives in one hook and the front end went from 4,919 lines to 3,155. Comparing screenshots before and after also caught a stamp animation that made phone screens scroll sideways.
- **Backend review.** It found request validation done in two places, a payment that could slip past its deadline while waiting on a lock, and a lost checkout response that could strand the last unit in stock. Each now has a regression test.
