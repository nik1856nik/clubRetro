# Club Retro | Owner's Usage Manual

Everyday instructions for a non-technical owner. Edition 1.0 | 14 December 2026.

## 1. Start here

**Website:** https://shop.clubretro.workers.dev

**Owner editor:** https://shop.clubretro.workers.dev/admin

Club Retro is an online jersey catalog. Customers browse products and send you a WhatsApp inquiry. You confirm stock, payment and delivery yourself.

### What runs the shop

- **Cloudflare** shows the website to visitors.
- **Supabase** stores product details and uploaded photos, checks the owner's login, and saves edits.
- **WhatsApp** carries the customer's inquiry. Opening a link does not send the message automatically.

Your computer can be off after saving. The hosted shop keeps running while its services are available.

### Your first five minutes

1. Bookmark the website and owner editor above.
2. Sign in with the owner email and password supplied privately by the developer. Public registration is disabled.
3. Make one small edit, click the matching **Save** button, and wait for confirmation.
4. Open the public website in a private/incognito window and check the result.
5. Sign out of the editor when using a shared device.

### Find the right instructions

| Page | Topic |
| --- | --- |
| 2 | What customers and the owner can do |
| 3 | Add, edit, publish and hide jerseys |
| 4 | Homepage, offers and Store filters |
| 5 | Photos and upload rules |
| 6 | Current free-plan allowances |
| 7 | Staying free and understanding capacity |
| 8 | Check usage and resume a paused shop |
| 9 | Fix common problems |
| 10 | Maintenance, backups and account care |
| 11 | Help, reference links and glossary |

**Free with conditions:** this setup is designed for Free plans. It has usage limits and can experience downtime. The numbers in this manual are published allowances checked on 14 December 2026, not a measurement of your remaining balance. Check the dashboards before a large promotion.

<!-- pagebreak -->

## 2. What this website can and cannot do

### For a customer

1. Open the website and select **Store**, or browse **Featured** stories.
2. Open a jersey, view its photos, and check its price, availability and measurements when provided.
3. Choose a size if sizes are listed, then choose a quantity.
4. Use the product's WhatsApp option, or add items to the cart.
5. In the cart, select the items to ask about and choose **Ask About Selected on WhatsApp**.
6. Review the prepared message in WhatsApp and press **Send**.

An inquiry is not a confirmed order. Reply to confirm size, quantity, stock, total price, delivery charges, payment method and expected dispatch date. Keep your own order and payment records.

### Available now

| You can do this | Where or how |
| --- | --- |
| Add products, prices, sizes and measurements | Owner editor: Jerseys |
| Save drafts, publish, hide or remove products | Owner editor: Jerseys |
| Upload photos and choose cover images | Owner editor: Jerseys |
| Choose products for Featured | Show in Featured, then save the jersey |
| Create named groups for Store browsing | Store Filters, then assign jerseys |
| Change the homepage banner and offer text | Homepage Banner and Offer Strip |
| Update displayed contact and social details | Homepage footer |

### Requires developer work or a separate process

There is no online payment gateway, order database, automatic invoice, shipment tracking, refund system, stock counter, inventory reservation, coupon checkout or customer account area. An offer message does not calculate a discount. Changing the footer's delivery partner does not book a courier.

Carts stay in that browser on that website address. They do not move to another device or domain. Clearing browser data or closing a private session can remove them. The shop owner cannot see a visitor's cart unless they send the inquiry.

**Need a different WhatsApp number, currency, layout, new page, owner login or domain?** Contact the developer. These are not ordinary editor settings. Provider features do not become website features automatically; upgrading a plan alone will not add checkout or orders.

<!-- pagebreak -->

## 3. Manage your jerseys

### Add a jersey safely

1. Sign in at the owner editor and choose **Jerseys**.
2. Click **Add jersey**. Fill in **Name** and **Team**. Add Season, Edition and Description as useful.
3. Enter **Price (INR)** if you want to show a price. Use rupees, for example `1499.00`. A blank price leaves it unspecified; it does not mean free.
4. Choose Availability: **Available**, **Available on inquiry**, or **Currently unavailable**. This is a status label, not a count of remaining stock.
5. Choose the available sizes. Add custom sizes if needed. For a size guide, enter chest width and length in **centimetres**. Chest width is a flat width, not chest circumference.
6. Upload photos and select a cover. A published jersey must have a cover. Choose a hover photo or Featured cover if needed.
7. Assign any Store filters. Enable **Show in Featured** if you want a featured story entry.
8. Leave **Published** unchecked and click **Save jersey** to keep a draft. Wait for the saved confirmation.
9. Reopen the saved draft and check everything. Check **Published**, then click **Save jersey** when it is ready for customers.
10. Refresh the public Store in a private window and open the product to verify it.

### Edit an existing jersey

Select its name from the jersey list, make changes, and click **Save jersey**. Uploading photos or changing a checkbox alone does not save the entire jersey. Save before switching to another item, closing the tab or refreshing.

Saved edits reach the live catalog without the owner running deployment commands. Customers with an already-open page may need to refresh. A developer rebuild may still be needed to refresh search-engine preview files after major catalog changes.

### Hide, mark unavailable, or remove?

| Action | Use it when |
| --- | --- |
| Currently unavailable + Save jersey | Keep the page visible, disable Add to Cart and exclude it from cart inquiries. The direct WhatsApp inquiry link can still appear. |
| Unpublish jersey | Hide it from the public catalog while keeping the saved record for later. |
| Remove jersey | Permanently remove the record. There is no editor undo or recycle bin. |

**Prefer unpublishing when unsure.** Previously issued image links can remain usable briefly, so unpublishing is not an instant recall of copies already downloaded.

<!-- pagebreak -->

## 4. Change the homepage and Store groups

Each editor has its own Save button. Wait for its confirmation, then check the customer view.

### Store Filters

1. Choose **Store Filters**, then **Add filter**.
2. Enter a clear name, such as `International` or `Retro Classics`, and click **Save filter**.
3. Return to **Jerseys**, open each matching product, select the filter and click **Save jersey**.

Creating a filter does not automatically fill it with products. Use the editor's existing controls; ask the developer if you need filter deletion or custom ordering that the editor does not offer.

### Homepage Banner

1. Choose **Homepage Banner** and turn on the banner using its enable checkbox.
2. Upload a JPEG, PNG or WebP poster. Enter the campaign label and title.
3. Choose **Single jersey**, **Filtered Store** (selected deal jerseys), or **Saved Store filter**. Select the matching published jersey or group.
4. Choose the button text and position. Check the preview before clicking **Save banner**.
5. Open the homepage on a phone and click the banner button to confirm the destination.

**Logo hold time** controls how long the logo remains before the banner appears. **Fade duration** controls how quickly it changes. Leave the existing timings if you are unsure. If an animation looks broken, report the browser and a recording to the developer.

Disable and save to hide the banner while keeping its settings. **Remove banner** deletes the saved banner settings. A campaign display does not automatically change jersey prices.

### Offer Strip

1. Choose **Offer Strip** and check **Show offer strip**.
2. Enter an optional title and a short offer message. The message is required when enabled.
3. For a clickable offer, provide both **Link text** and **Link destination**. Use `/store` for the Store, or a full `https://` web address for an external page. Leave both blank for plain text.
4. Click **Save offer strip**. To end the offer, uncheck Show offer strip and save again.

### Homepage footer

Edit the owner name/title, contact email, Facebook/Instagram links and delivery partner name, then click **Save footer**. Use complete social links and test them. These fields change displayed information; they do not change the admin email, WhatsApp destination or delivery integrations.

<!-- pagebreak -->

## 5. Use photos without wasting your allowance

### Upload rules in this website

| Rule | What to do |
| --- | --- |
| Accepted formats | JPEG/JPG, PNG or WebP. |
| File size | Each image must be 5 MB or smaller in the editor; the exact limit is 5 MiB (5,242,880 bytes). |
| Jersey gallery | At most 8 photos per jersey. |
| Homepage poster | Uses the same image format and per-file size rules. |
| Phone photos in HEIC/HEIF | Convert to JPEG or WebP first. Renaming the extension does not convert an image. |
| Videos, GIF animations and PDFs | Not accepted by the product image uploader. |

These are the application's rules. A higher provider upload limit or a paid subscription does not change them automatically.

### A practical photo routine

1. Keep the original photograph in a folder on your computer.
2. Make a separate copy for the website. Crop empty space, keep the jersey clear and avoid huge camera originals.
3. As a starting target, export at about **1,200-1,600 pixels** on the long edge and **150-400 KB** per image. This is advice, not a hard limit. Check detail and readability before uploading.
4. Prefer a good JPEG or WebP for photographs. Upload only useful views, not several near-identical shots.
5. Wait for upload completion, choose the cover, and click **Save jersey**. For a poster, click **Save banner**.
6. Check loading on mobile data as well as Wi-Fi.

The current uploader validates images; it does not automatically resize or compress your large originals. A smaller file uses less storage and less data every time a customer downloads it.

### Removing a photo does not guarantee freed storage

Removing a photo from a jersey changes that jersey's selection after saving. Removing a product also does not guarantee its uploaded files are erased. Old registered images can remain in Supabase storage.

Ask the developer to identify unused uploads and clean them safely. The existing cleanup job handles incomplete uploads; it is not a complete unused-photo cleaner. Do not delete files directly from Supabase just because the filenames look unfamiliar: another product or the banner may still use them.

<!-- pagebreak -->

## 6. The free-plan limits that matter

Published allowances checked **14 December 2026**. They can change. These figures are not your current usage. Sources: [S1]-[S7], page 11.

| Service / allowance | Free allowance | Meaning for this shop |
| --- | --- | --- |
| Supabase database | 500 MB per project | Product details and system records; photos use separate file storage. |
| Supabase file storage | 1 GB | Uploaded photos and posters share this space. |
| Supabase data transfer | 5 GB uncached + 5 GB cached per billing cycle | Separate buckets, not one interchangeable 10 GB pool. Applies to outgoing backend data. |
| Supabase signed-in users | 50,000 monthly active users | Counts authenticated users; it is not a limit of 50,000 anonymous shop visitors. |
| Supabase backend function calls | 500,000 per billing cycle | Admin requests include upload preparation; this is not an order or visitor count. |
| Supabase active Free projects | Up to 2, subject to account rules | Do not create replacement projects just to bypass usage limits. |
| Cloudflare static website requests | Free and unlimited | Covers the static frontend; Supabase limits still apply. |
| Cloudflare static deployment size | 20,000 files; 25 MiB per file | Developer build limits, separate from the editor's 5 MiB upload rule. |
| Cloudflare Builds, if enabled | 3,000 build minutes/month; 1 build at a time | Applies to Cloudflare's hosted build service, not routine catalog edits. |

Most Supabase usage allowances are shared across projects in the organization; database size is per project. Review the organization total as well as the shop project. Storage capacity is occupied space, not a fresh extra 1 GB every month. Monthly transfer and call allowances renew with their relevant cycle. [S2][S3]

Cloudflare also has a **100,000/day Worker-script request** allowance on Free. The current site serves static assets without an application Worker script, so this is not its visitor cap. A future server-side change can make that limit relevant. [S4][S5]

**Read before promising capacity:** unlimited frontend requests and unlimited Supabase API requests do not mean unlimited storage, bandwidth, processing power or guaranteed uptime.

<!-- pagebreak -->

## 7. Stay on a zero hosting budget

### Keep these choices

- Keep the Supabase organization and Cloudflare Workers subscription on **Free**. Check their plan/billing pages rather than assuming.
- Keep using `shop.clubretro.workers.dev`; a purchased domain is optional.
- Compress photos before upload and review usage before advertising widely.
- Ask the developer to optimize or clean up before choosing an upgrade. Under a strict zero-cost budget, accept reduced capacity or downtime when a free limit is reached.

### Things that can introduce costs

A paid provider plan, domain registration/renewal, extra paid services, external email/SMS delivery, payment processing, courier charges, advertising and developer work are outside the free hosting arrangement. Do not activate an add-on or upgrade just to dismiss a warning. A paid Supabase organization's plan applies to its projects. [S2]

This app only opens ordinary WhatsApp inquiry links; it has no paid WhatsApp automation integration. Your internet/mobile charges and any separate business services are outside this hosting setup.

### If a limit is reached

Supabase can notify the billing email and apply service restrictions if overuse continues. Reducing use or waiting for the relevant transfer allowance to renew may help; deleting photos does not erase data transfer already consumed. Storage remains occupied until files are actually removed. Different limits have different recovery paths. Check the warning with the developer. [S3][S8]

### How many customers can visit?

There is no honest fixed visitor number. Photo size, pages viewed, caching, repeat visits, bots and other backend activity all matter.

**Illustration, not a capacity promise:** if one visit transfers 2 MB from Supabase entirely from a single 5 GB uncached allowance, the rough arithmetic is 5,000 MB / 2 MB = 2,500 such visits before other usage. At 10 MB per visit, the same rough budget is 500 visits. Actual accounting and cache hits change the result.

Use the dashboard's real figures to decide whether to run a promotion. The first constrained resource may be bandwidth, file space or shared backend performance, not customer count.

### Free does not mean always available

Supabase Free can pause after low activity over seven days, and has no uptime SLA or included automatic backups. Community support does not promise an immediate fix. The website shell may still open while catalog data, photos or login fail. [S1][S6][S9]

<!-- pagebreak -->

## 8. Check usage and handle a paused project

You do not need provider dashboards for everyday product edits. Use them to check service health, usage and plan status. Their labels may change.

### Once a week, and before a promotion

1. Sign in at https://supabase.com/dashboard with the Supabase account, not the shop's customer website.
2. Select the **club-retro** organization and shop project. If names are similar, verify the project address is **nurfsjxontcaawzqnujh.supabase.co**.
3. Open the organization's **Usage** page. Select the shop project and the current cycle. Review total usage too, because other projects can share allowances.
4. Check outgoing data (**Egress**, cached and uncached), file **Storage**, database size and **Edge Function** calls. Save a screenshot for the developer if a warning appears.
5. Check the organization plan/billing page still says **Free**. Read provider emails, including pause and quota notices.
6. In https://dash.cloudflare.com, open **Workers & Pages**, select **shop**, and check deployment status. If Workers Builds is connected, review its build usage. Keep Workers on Free.

**Suggested action points, not provider rules:** tell the developer at about 70% of a storage/transfer allowance. At 85%, postpone large photo uploads or a new promotion until usage is reviewed. A slow shop can still need attention below those percentages.

### If Supabase says the project is paused

1. Open the Supabase dashboard and select the existing shop project.
2. Click **Resume project** and confirm. Wait until the dashboard reports the project ready.
3. Refresh the Store, open a product image, and test owner login.
4. If it does not recover, send the developer the message and time. Do not create a new project or change connection keys as a quick fix.

A low-activity Free project can pause even if the static homepage has been visited. Check warning emails and actual catalog activity. A weekly check is maintenance, not a guarantee against pausing; this setup does not promise an always-on backend. [S6]

### If usage is restricted rather than paused

Resuming is not a universal fix. Read the exact quota notice. Ask the developer to reduce future data transfer, safely remove unused files, or identify another cause. Under a strict free-only policy, do not choose a paid recovery option without a budget decision. [S3][S8]

<!-- pagebreak -->

## 9. Common problems and the next step

Try one refresh and check your internet connection first. Avoid repeatedly clicking Save or Upload while an operation is running.

| What you see | What to do |
| --- | --- |
| Homepage opens, but products or images do not | Open Store in a private window. Check Supabase for pause/usage warnings. If it persists, contact the developer; the page opening alone does not prove the backend is healthy. |
| Owner login fails | Use the owner editor address and the correct owner email/password. The shop has no public signup or password-recovery screen. Ask the developer for account recovery; do not create a replacement account. |
| Account is not authorized | A Supabase account alone does not grant editing access. The developer must authorize the intended shop owner. |
| Upload is rejected | Use JPEG, PNG or WebP, within 5 MB each and 8 photos per jersey. Convert HEIC; compress large files. Keep your originals. |
| Upload finishes but the jersey has no new photo | Select the intended image and cover, then Save jersey. Wait for the confirmation and reopen the item. |
| Product does not appear publicly | Check Published and a valid cover, then save. Refresh a private window; check your Store filters. A draft is hidden. |
| Save reports an error | Keep a copy of unsaved text. Read the message for missing fields. Retry once after checking connectivity. If it repeats, send the message to the developer. |
| WhatsApp button is absent or goes to the wrong number | Ask the developer to check the configured business number. For cart inquiries, select available items and valid sizes. Footer contact changes do not change the destination number. |
| Cart is empty on another phone | Carts belong to one browser and website address. Re-add the products on that device. Private sessions and cleared browser data can lose carts. |
| Customer sent a message, but no order appears | This site has no order dashboard. Handle the inquiry in WhatsApp and record the confirmed order separately. |
| Google/social preview has old details | The live product may already be updated. Ask the developer to refresh generated search files if needed; search engines and social sites also cache previews. |
| Logo transition stutters or freezes | Record the issue and note device/browser/version. Send it to the developer. Changing hosting plans does not automatically fix an animation. |

For a provider-wide incident, check https://status.supabase.com and https://www.cloudflarestatus.com. A green status page does not rule out an issue limited to this shop.

<!-- pagebreak -->

## 10. Keep the shop safe and recoverable

### Your daily and weekly routine

- **After edits:** wait for Save confirmation, check the public product in a private window, and test any changed link.
- **Daily when trading:** check WhatsApp inquiries and keep separate records of orders, payments, stock and dispatches.
- **Weekly:** review provider warnings and usage; check phone-sized pages, prices, product images and the inquiry destination.
- **Before a campaign or major change:** ask the developer for a current backup and a capacity check.

### Agree on a backup routine

Ask the developer for a weekly backup while the catalog is changing, and an extra backup before bulk edits or maintenance. Keep at least one separate copy outside the hosting accounts. These are recommended operating habits, not an automatic feature already scheduled by the app.

A useful recovery package includes the product/settings database export, **separate uploaded photo files**, website source code, and a secure record of configuration needed to restore service. Passwords, keys and personal data belong in protected storage, not public GitHub files. Ask the developer to test a restore periodically. [S9]

**GitHub backs up committed code, not live catalog edits, Auth users, uploaded images or visitors' carts.** A database export alone does not contain the uploaded image files. Cloudflare code rollback does not undo catalog edits. [S9]

### Accounts and access

The website owner login, Supabase dashboard login, Cloudflare dashboard login and GitHub login are different accounts. Keep them in a password manager. Use separate provider access for the developer rather than sharing your own password; enable provider account two-factor authentication and protect its recovery codes.

Do not share admin passwords, API secrets, database connection strings or recovery codes in customer chats or screenshots. The owner editor should not be used on a customer's device. Sign out on shared devices.

### Leave these changes to the developer

Changes to account ownership, domain, WhatsApp number, keys, database structure, Storage permissions, login rules, deployments and new integrations need coordinated updates. The catalog image bucket should remain private. Do not delete the Supabase project, recreate its database, or make the bucket public to fix a display issue.

Deleting a product has no editor undo. Ask for a backup before large removals. If the previous Cloudflare website is later deleted, delete only that old Worker; this shop still depends on the existing Supabase project. Routine catalog editing requires no terminal commands.

<!-- pagebreak -->

## 11. Help, reference and useful words

### Send the developer a useful problem report

Include the page address, what you clicked, what you expected, the exact error, approximate time, and device/browser version. Add a screenshot or short recording when useful. Remove passwords, keys and customer information first.

For urgent shop downtime, stop promoting the broken link, keep handling existing inquiries in WhatsApp, and contact the developer. Do not promise a recovery time until the cause is known.

### Useful words

| Word | Plain meaning |
| --- | --- |
| Draft / Published | Saved for the owner / visible in the public catalog. |
| Storage | Space occupied by uploaded files. |
| Egress / bandwidth | Data sent from the backend to visitors and other clients. |
| Cached / uncached | Delivered from a saved network copy / fetched without that cache hit. Separate allowances can apply. |
| Deployment | A developer publishes a new version of the website or backend code. |
| Backup | A separate copy that can be used for recovery, if tested and complete. |

### Official sources for the free-plan facts

Checked 14 December 2026. Follow the linked pages for current terms and amounts; provider dashboards determine your account's actual plan and usage.

- **[S1] Supabase pricing:** https://supabase.com/pricing
- **[S2] Supabase billing and shared allowances:** https://supabase.com/docs/guides/platform/billing-on-supabase
- **[S3] Supabase data transfer:** https://supabase.com/docs/guides/platform/manage-your-usage/egress
- **[S4] Cloudflare static asset billing:** https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- **[S5] Cloudflare platform limits:** https://developers.cloudflare.com/workers/platform/limits/
- **[S6] Supabase pausing and resuming:** https://supabase.com/docs/guides/platform/free-project-pausing
- **[S7] Cloudflare Builds allowances:** https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/
- **[S8] Supabase quota restrictions:** https://supabase.com/docs/guides/platform/billing-faq
- **[S9] Supabase backups and image exclusions:** https://supabase.com/docs/guides/platform/backups

The editor instructions describe the current Club Retro codebase. For developer procedures, use README.md, DEPLOY.md and LOCAL.md. This manual contains no credentials and can be shared with the shop owner.
