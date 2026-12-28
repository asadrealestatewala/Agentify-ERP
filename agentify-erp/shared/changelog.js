// The single source of truth for the product version and the "What's new" page.
// Version key: vMAJOR.MINOR. Every shipped update adds an entry at the TOP and the version goes up by one minor
// step (v1.0 -> v1.1 -> v1.2). A big release moves to the next major (v2.0). The app version is the first entry.
// Items are for the workspace (tenant) by default. Mark platform-only items (Super Admin console, integrations keys,
// billing/inbox operations) with `audience: 'platform'`; they never show in a workspace. See "What's new audiences" in CLAUDE.md.
// Write for customers: plain words, what changed and where to find it. See "Releases and versions" in CLAUDE.md.
export const CHANGELOG = [
  {
    version: 'v1.197', date: '2026-12-27', title: 'Ask uses your country\'s deal and deposit words',
    items: [
      { text: 'When Ask answers from the help guides, Canadian workspaces now read "Initial deposit" and "Firm deposit" (and US, UK and UAE workspaces their own words) instead of Token and Bayana. Pakistani workspaces get the same answers as before.', where: 'Ask', guide: 'brokerage-deals' },
    ],
  },
  {
    version: 'v1.196', date: '2026-12-27', title: 'Deal and deposit words in your country\'s language',
    items: [
      { text: 'Canadian workspaces now say "Initial deposit" and "Firm deposit" instead of Token and Bayana, and the menu reads Deals & deposits. US, UK and UAE workspaces get their own words too (for example Earnest money in the US). Pakistani workspaces are unchanged.', where: 'Customers > Deals & deposits', guide: 'brokerage-deals' },
      { text: 'Help guides, product tours and What\'s New use the same local words in those countries.', where: 'Help, tours and What\'s New', guide: 'brokerage-deals' },
    ],
  },
  {
    version: 'v1.195', date: '2026-12-27', title: 'Sales tax (GST/HST) on commission for Canadian workspaces',
    items: [
      { text: 'Canadian workspaces can charge GST/HST on their commission: enter your GST/HST number and switch it on. The rate follows your province (for example HST 13% in Ontario), or enter your accountant\'s own rates.', where: 'Settings > Payment methods > Sales tax', guide: 'sales-tax' },
      { text: 'Closing a deal adds the tax: taken out of the seller\'s share for the seller\'s commission, added to the buyer\'s total for the buyer\'s commission and the charges you keep. It is booked as tax payable, not income, and kept back before the seller is paid.', where: 'Customers > Token & Bayana > Close sale', guide: 'sales-tax' },
      { text: 'Download a commission invoice for the seller or the buyer, with your GST/HST number and the tax, and see the tax collected this year month by month.', where: 'Customers > Token & Bayana > a closed deal; Settings > Payment methods', guide: 'sales-tax' },
    ],
  },
  {
    version: 'v1.194', date: '2026-12-27', title: 'Canadian workspaces: Interac e-Transfer, photo ID and +1 phone numbers',
    items: [
      { text: 'Canadian workspaces are offered Interac e-Transfer, bank transfer, cheque and cash for receipts, rent and client portal payments. Easypaisa and JazzCash are no longer offered outside Pakistan; past receipts keep their method.', where: 'Receipts, Rentals and the client portal', guide: 'canada-workspace-basics' },
      { text: 'Canadian clients are asked for a photo ID (driver\'s licence, passport or provincial ID) with its type, expiry date and the date you checked it, instead of a SIN. Employee records keep the SIN for payroll.', where: 'Client > Canada details; HRM > Employees', guide: 'canada-workspace-basics' },
      { text: 'Phone numbers saved the Canadian way (416 555 0100) open the right WhatsApp chat and get reminders, and WhatsApp messages outside Pakistan start with "Hi" and end with "Thank you."', where: 'WhatsApp buttons and rent reminders', guide: 'canada-workspace-basics' },
    ],
  },
  {
    version: 'v1.193', date: '2026-12-21', title: 'Field sales: visit log and automatic commission for field agents',
    items: [
      { text: 'Two new console roles, Field Sales Agent and Deployment Agent, open on "My field sales": log an office visit in a few taps (outcome, plan they fit, follow-up date, who you visited with), see follow-ups due, the workspaces you closed or set up, and your earnings line by line. Works in the phone app at agentifyerp.co/platform.', where: 'Console > Field sales > My field sales', audience: 'platform' },
      { text: 'Commission is worked out automatically from paid invoices only (never trials): by default the sales agent earns 50% of the first paid month and 10% of months 2 to 6, plus 50% once for a yearly upfront payment; the deployment agent earns 25% at go-live and 25% when month 3 is paid. Commission is paid on the 5th of the next month once the client\'s 14-day refund window has closed (a payment late in the month waits for the next 5th), and a refund takes it back.', where: 'Console > Field sales > Field team > Pay plan', audience: 'platform' },
      { text: 'Managers confirm which agent closed or set up each workspace, approve lines, mark them paid with the payroll reference, add bonuses or corrections, and change the rates.', where: 'Console > Field sales > Field team', audience: 'platform' },
    ],
  },
  {
    version: 'v1.192', date: '2026-12-17', title: 'Weekly progress emails switched on for One World',
    items: [
      { text: 'Weekly progress emails are switched on for One World Real Estate and Builders only (Mondays from 9:00 local time), once, on the first start after this release. A setting already saved in Console > Email is never changed.', where: 'Console > Email > Weekly progress emails', audience: 'platform' },
    ],
  },
  {
    version: 'v1.191', date: '2026-12-17', title: 'A weekly progress email for managers and every team member',
    items: [
      { text: 'Once a week managers get one email with the whole team: who signed in, new leads, follow-ups done, visits, sales and overdue follow-ups per person, who was most active, and up to three next steps. Every other team member gets their own week, their overdue follow-ups and the clients to call next. Counted only from what is saved in the workspace.', where: 'Your inbox, weekly; switch it off in Settings > Email', guide: 'weekly-progress-email' },
      { text: 'Anyone can stop their own copy from the link at the bottom of the email.', where: 'Weekly progress email', guide: 'weekly-progress-email' },
      { text: 'Console > Email > Weekly progress emails: switch on (off by default), pick the day and local hour, limit it to chosen workspace ids first, and preview any workspace\'s team numbers and each person\'s email, with "Send this preview to me".', where: 'Console > Email', audience: 'platform' },
    ],
  },
  {
    version: 'v1.189', date: '2026-12-11', title: 'Full backup of your workspace in one file, and restore it any time',
    items: [
      { text: 'Download everything in your workspace as one zip file with one click: every record (leads, properties, sales, receipts, accounts and vouchers, rent, team, HR and payroll, settings), every uploaded file, photo, screenshot and document, and a spreadsheet copy of every list that opens in Excel. Big workspaces are packed in the background and you get an e-mail when the file is ready.', where: 'Settings > Backup & Restore', guide: 'workspace-backup' },
      { text: 'Restore from a backup file into this or a new workspace if data is ever lost. The file is checked first, you see what is inside before confirming, and a copy of the current data is saved before anything is replaced. Only the workspace\'s full administrators can do this, after typing their password again.', where: 'Settings > Backup & Restore', guide: 'workspace-backup' },
      { text: 'Console: Platform Owners and Super Admins can make, download and restore a full backup of any workspace from its Backup & restore tab.', where: 'Console > Workspaces > a workspace > Backup & restore', audience: 'platform' },
    ],
  },
  {
    version: 'v1.188', date: '2026-12-11', title: 'Online training with our team is now free',
    items: [
      { text: 'Online sessions with the Agentify team on Google Meet are now free: training, a demo, setup help or an issue. Pick a free time and press Book free session. There is no invoice and nothing to pay; we confirm the time and send the Google Meet link by email and WhatsApp. Every workspace can book them.', where: 'Menu > Book training', guide: 'book-training' },
      { text: 'Onsite visits at your office are still available at the price shown for your city, with the first visit free on Pro plans.', where: 'Menu > Book training', guide: 'book-training' },
      { text: 'Ask can book a free online session for you too: say "book a free online training" and pick a time on the card.', where: 'Ask > Book training', guide: 'book-training' },
      { text: 'Console > Billing > Bookings: new setting "Online sessions are free" (on). Free online bookings arrive ready to confirm with the meeting link; there is no proof to check. Online bookings still waiting for payment were switched to free and their invoices cancelled. An announcement about free online sessions goes to every workspace (pop-up, bell and phone push).', where: 'Console > Billing > Bookings; Console > Content > Announcements', audience: 'platform' },
      { text: 'Announcements can now be personal: write {first_name}, {name}, {workspace} or {onsite_offer} and each workspace and person sees their own name, workspace name and onsite offer (free first visit, or that onsite visits can be booked too; no prices), in the pop-up, the bell and the phone push.', where: 'Console > Content > Announcements', audience: 'platform' },
    ],
  },
  {
    version: 'v1.187', date: '2026-12-09', title: 'More work saves offline, and nothing is sent twice or lost',
    items: [
      { text: 'With no internet you can now also add properties and change their details, schedule visits, and record expense vouchers, receipts and rent payments, besides leads, notes, tasks and attendance. They wait on the phone marked Pending and are sent by themselves when the signal returns; receipts and vouchers get their number then. Sales and plot bookings still need the internet.', where: 'Anywhere in the app or the phone app, when the signal drops', guide: 'offline-work' },
      { text: 'Screens and records you opened before now open offline with their last copy, and the everyday screens are kept on the phone by themselves. Saving offline no longer turns the screen into an error.', where: 'Phone app and browser, offline', guide: 'offline-work' },
      { text: 'Saved items are never recorded twice (for example with two tabs open), and one the server refuses is kept with the reason instead of being dropped. Press View on the offline bar to try again, save a lead anyway, or delete it.', where: 'Offline bar at the top > View', guide: 'offline-work' },
    ],
  },
  {
    version: 'v1.186', date: '2026-12-09', title: 'New sign-in screen in the phone app',
    items: [
      { text: 'The Android app now opens on its own full-screen sign-in: bigger fields and buttons, show/hide password, Forgot password next to the password box, a one-tap "Continue to" your last workspace, and dark mode that follows your phone. Choosing a workspace and opening a workspace address use the same look.', where: 'Agentify ERP app > Sign in' },
    ],
  },
  {
    version: 'v1.185', date: '2026-12-08', title: 'Google Play launch kit, pop-up announcements and announcement notifications',
    items: [
      { text: 'Google Play launch kit, prepared and switched off: a launch blog article (held back from the daily drip), an announcement for every workspace and the Get it on Google Play badge for the website. Press Go live once Google has approved the app: the badge appears on the home page, footer, Download page and the workspace app page, the article is published and every workspace user gets the good news.', where: 'Console > Content > Announcements > Google Play launch', audience: 'platform' },
      { text: 'Announcements can now open as a pop-up window once for each person (closing it counts as read), go to everyone\'s notification bell and phone once when they go live, and carry a button and a picture. Pressing the bell entry opens the announcement again.', where: 'Console > Content > Announcements > New or Edit', audience: 'platform' },
    ],
  },
  {
    version: 'v1.184', date: '2026-12-07', title: 'New console role: Onboarding & Support Manager',
    items: [
      { text: 'New console team role "Onboarding & Support Manager". It sees and manages every workspace (create new ones, also after a workspace was closed, edit profiles, owners and trials, suspend, cancel or reactivate, help users sign in), answers and resolves support tickets, and can use website, content, setup and system pages. It never sees money: billing, payments, invoices, revenue, cost & profit and AI costs are hidden, and amounts are removed from workspace details, search and alerts by the server. It cannot permanently delete a workspace: only the Platform Owner and Super Admin can.', where: 'Console > Team & security > Console users & roles', audience: 'platform' },
      { text: 'Sessions calendar for the support team: booked training, demo and support sessions with who, when and where, without amounts or payment proof. Mark a session done after delivering it. Payment checks and approvals stay with billing.', where: 'Console > Support > Sessions calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.183', date: '2026-12-07', title: 'Office hours, shifts and working hours for each employee',
    items: [
      { text: 'Set your office hours in one place: working days, start and end time, break, how many minutes late still count as on time, early leave grace, and after how late a day counts as a half day.', where: 'HRM > Office Hours & Shifts > Office hours', guide: 'office-hours' },
      { text: 'Add shifts such as Morning, Evening or Night (night shifts that end the next morning work too), and give any employee a shift or their own personal hours. Select several people to change them together, or change one person from their profile.', where: 'HRM > Office Hours & Shifts > Shifts and Employee hours', guide: 'office-hours' },
      { text: 'Attendance now judges late, early leave, half day and overtime against each person’s own hours, shows their hours next to their name, and Mark everyone present skips people on their weekly off day. Leave and the attendance percentage count each person’s own working days.', where: 'HRM > Attendance', guide: 'office-hours' },
      { text: 'Optional payroll rules: deduct absent days and every few late arrivals (for example 3 lates = 1 day) at the day rate. Generate payroll adds the deduction to each draft payslip with a note. Off until you switch it on.', where: 'HRM > Office Hours & Shifts > Late & absent rules', guide: 'office-hours' },
    ],
  },
  {
    version: 'v1.182', date: '2026-12-07', title: 'Agreements in the menu, find any page by typing, and minimize any window',
    items: [
      { text: 'Agreements now has its own page in the menu. It lists every tenancy agreement and agreement to sell with the property, both parties, date and status (draft, signed, cancelled, e-stamp lapsing). Search by number, name, property or e-stamp, filter by type and status, and open one to print or upload the signed copy.', where: 'Customers > Agreements, or Rentals > Agreements', guide: 'agreements' },
      { text: 'Find a page: type part of a menu name in the search box at the top of the menu (or press /) and press Enter. It also finds pages you hid from your menu and common words such as "bayana", "salary" or "rent agreement".', where: 'Top of the menu', guide: 'menu-search' },
      { text: 'Every pop-up window and side panel now has a Minimize button next to the X. The window waits in the bar at the bottom of the screen, with what you typed, while you use the page behind it; press its name to bring it back. Add forms on lists such as vendors, holidays or categories are now also kept in Drafts.', where: 'Any window > Minimize', guide: 'form-drafts' },
    ],
  },
  {
    version: 'v1.181', date: '2026-12-07', title: 'Book training, a demo or support with the Agentify team, and pay online',
    items: [
      { text: 'Book an online session or an onsite visit at your office for training, a demo, setup help or an issue. Only free times are shown, so a booking never clashes with another one. Onsite visits are priced for your own city.', where: 'Menu > Book training', guide: 'book-training' },
      { text: 'Booking makes the invoice at once and holds the time for 24 hours. Pay it, then upload the screenshot and the transaction ID on the booking. Once the team has checked the payment you get a confirmation by email and WhatsApp, with the meeting link for online sessions, and the invoice shows Paid. Add it to your calendar with one tap (Google Calendar, Outlook or Apple). Reminders follow a day and an hour before.', where: 'Menu > Book training > Your bookings', guide: 'book-training' },
      { text: 'Pro plans get their first onsite visit free. A confirmed booking can be moved once, free, up to a day before it starts.', where: 'Menu > Book training', guide: 'book-training' },
      { text: 'Ask can book it for you too: say "book an online training" and pick a free time on the card.', where: 'Ask > Book training', guide: 'book-training' },
      { text: 'Bookings: check each payment screenshot next to its slot and approve (invoice marked Paid, booking confirmed, email and WhatsApp to the client, or a ready WhatsApp message when no template is set) or send it back for new proof. Upcoming and past sessions, Done (asks the client for feedback), resend, cancel. Settings: online price, onsite price per city, working days and hours, travel time, notice, hold time, closed dates, meeting link, team email, WhatsApp template, and per workspace the city and whether the free onsite visit was used (One World is recorded as used).', where: 'Console > Billing > Bookings', audience: 'platform' },
      { text: 'Bookings calendar: a week view of every booking in the team time zone, with travel time for onsite visits, closed days and colours for confirmed, to approve and waiting for payment. Click a booking to check or open it; add any booking to your own calendar.', where: 'Console > Billing > Bookings > Calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.180', date: '2026-12-05', title: 'Invoices from Agentify for each service, and feedback on training',
    items: [
      { text: 'Plan & billing now lists every invoice from the Agentify team, with the date, the service (subscription, account setup, deployment support, customer care, personalised support, training, customisation or other), the amount, whether it is paid and a PDF to download.', where: 'Settings > Plan & billing > Invoices from Agentify', guide: 'agentify-invoices' },
      { text: 'After a training or service you may be asked "How did we do?". Give 1 to 5 stars, say how it went and suggest improvements.', where: 'Settings > Plan & billing > How did we do?', guide: 'agentify-invoices' },
      { text: 'Client invoices: bill a workspace in the One World invoice layout for subscription, setup, deployment support, customer care, personalised support, onsite or online training, customisation or other services. Bill now, or log the charge as unbilled and invoice it later; preview the PDF, mark paid or unpaid, or cancel (its charges become unbilled again). Company, offices, bank and number prefix are editable.', where: 'Console > Billing > Client invoices', audience: 'platform' },
      { text: 'Client feedback: ask a workspace to rate a training or service (also offered when you bill one) and read the ratings, comments and suggestions with the average score.', where: 'Console > Leads & reviews > Client feedback', audience: 'platform' },
    ],
  },
  {
    version: 'v1.178', date: '2026-12-05', title: 'Rent agreements and agreements to sell, in English and Urdu',
    items: [
      { text: 'Prepare a tenancy agreement (kraya nama) from a lease. Owner, tenant, rent, due days, term, yearly increase, security deposit, notice period and the police registration clause are filled in for you; add the e-stamp details and two witnesses, then download it in English, Urdu or both, on your letterhead or laid out for e-stamp paper.', where: 'Rentals > Leases & tenants > a lease > Agreement', guide: 'agreements' },
      { text: 'Prepare an agreement to sell from a Token & Bayana deal: seller, buyer, property, price, bayana received, balance, transfer deadline, what happens if the buyer backs out (bayana forfeited) or the seller refuses (pays double), transfer fee and taxes, and the seller\'s ten assurances.', where: 'Customers > Token & Bayana > a deal', guide: 'agreements' },
      { text: 'Upload the signed copy to file it in Documents and lock the agreement. An unsigned agreement warns you before its e-stamp lapses.', where: 'Agreement tab or card', guide: 'agreements' },
      { text: 'Already signed the agreement on government e-stamp paper? Press File existing agreement to upload its scan with the date and e-stamp number; it is kept in Documents and shown as signed. Deals now have their own Documents too (agreement, e-stamp paper, title documents, CNICs, transfer letter).', where: 'Agreement tab or card, and Customers > Token & Bayana > a deal > Documents', guide: 'agreements' },
      { text: 'Deals now have a balance and transfer deadline with reminders 7, 3 and 1 days before and alerts after it passes, a checklist of the seller\'s assurances, and Refund / cancel asks who backed out. The deal list shows the deadline.', where: 'Customers > Token & Bayana', guide: 'agreements' },
      { text: 'Leases now record the notice period and police registration (pending, submitted, registered) with the police station and receipt number; you are reminded while it is pending.', where: 'Rentals > a lease > Edit', guide: 'agreements' },
    ],
  },
  {
    version: 'v1.176', date: '2026-12-04', title: 'Delete an asset from Assets & inventory',
    items: [
      { text: 'Assets now have a Delete button, in the list and in the asset\'s own window. An asset that nobody holds, with no purchase voucher and no assignment history, is deleted after a quick confirm.', where: 'Menu > Assets & inventory', guide: 'delete-linked-records' },
      { text: 'If the asset is held by an employee, was bought on an expense voucher or was assigned before, the window "What is it linked to?" opens and shows the holder, the voucher and the history. The workspace owner types the asset number to delete it; anyone else presses Request deletion with a reason.', where: 'Menu > Assets & inventory > Delete', guide: 'delete-linked-records' },
      { text: 'Money is never dropped: a purchase voucher that was approved or paid stays in your accounts. If the purchase never happened, void that voucher afterwards under Expenses and its entries are reversed. A voucher that was never approved is deleted with the asset, so approving it later cannot bring the asset back.', where: 'Menu > Expenses', guide: 'delete-linked-records' },
      { text: 'Asset Details now has a Status: In stock, In repair or Retired. Retire a broken, lost or sold asset to keep it on file with its history instead of deleting it.', where: 'Menu > Assets & inventory > Details', guide: 'delete-linked-records' },
    ],
  },
  {
    version: 'v1.175', date: '2026-12-04', title: 'Give a closed sale to another seller, or take it yourself',
    items: [
      { text: 'Sales managers and admins can now press Change seller on a sale to credit it to someone else, or to themselves. Write a reason; both sellers are told and the change is kept in the lead history and audit log.', where: 'Customers > Sales & Bookings > open a sale > Change seller', guide: 'change-sale-seller' },
      { text: 'The commission follows the seller: an unpaid commission is cancelled (an approved one is reversed in the accounts) and a new pending commission is made for the new seller at their rate. A commission already paid is not moved.', where: 'Menu > Commissions', guide: 'change-sale-seller' },
    ],
  },
  {
    version: 'v1.174', date: '2026-12-04', title: 'Recurring bills with reminders before they are due',
    items: [
      { text: 'New Recurring Bills page. Add each bill you pay again and again once: internet, electricity, gas, water, SIM and mobile packages, groceries, software or rent you pay, with who you pay, the amount (or "changes every time") and the day it is due, for example the 1st, the 5th or the last day of the month. It can repeat every month, every few months, every 3 months, every year or every week, with a start date and an optional end date or number of times.', where: 'Accounting > Recurring Bills', guide: 'recurring-bills' },
      { text: 'Reminders come the number of days before that you choose, on the due date, and once a week while a bill is unpaid. They go to everyone who can see expenses or to the people you pick, in the bell, on the phone app and by e-mail where e-mail notifications are on.', where: 'Accounting > Recurring Bills > Add bill', guide: 'recurring-bills' },
      { text: 'Press Pay on a due date to record the payment from your cash or bank account: the expense voucher is made, approved and paid in one step, or turn on a draft voucher that is ready each time the bill comes due. Skip a month that was waived, or link a voucher you already entered.', where: 'Accounting > Recurring Bills > Coming up', guide: 'recurring-bills' },
      { text: 'Add Salaries as a bill to be reminded before pay day. It shows the monthly salary of your active staff and ticks itself off once every payslip for the month is paid in Payroll. The Accounting dashboard now lists the bills due this week.', where: 'Accounting > Recurring Bills; Accounting > Dashboard', guide: 'recurring-bills' },
    ],
  },
  {
    version: 'v1.173', date: '2026-12-04', title: 'Your bank accounts from Payment methods now show under Paid from',
    items: [
      { text: 'Each bank, wallet or online account you add under Payment methods now gets its own account in your books, so you can pick it under Paid from and Deposit to on vouchers, receipts, payouts, token and bayana. When you add or edit a method, choose Account in the books: create one with the same name, or use an account you already have.', where: 'Settings > Payment methods', guide: 'payment-method-accounts' },
      { text: 'Bank and wallet methods you added before this update are listed at the top of Payment methods with an Add to the books button, and the new In the books column shows which account each method uses. Choosing a linked payment method on a receipt or expense voucher now picks its account for you.', where: 'Settings > Payment methods', guide: 'payment-method-accounts' },
    ],
  },
  {
    version: 'v1.171', date: '2026-12-04', title: 'Token, bayana and seller payout for deals where you are the middleman',
    items: [
      { text: 'New Token & Bayana page for selling a property that belongs to someone else. Record a refundable token when a client reserves a property: it goes into your cash or bank account but is held for the client, not counted as your income, and the property is reserved for them.', where: 'Menu > Customers > Token & Bayana > Receive token', guide: 'brokerage-deals' },
      { text: 'If the client backs off, refund the token in full, or keep a deduction. Only the deduction becomes income and the property is available again. When the client confirms, press Confirm bayana: the token becomes part of the bayana, and you can add more bayana money.', where: 'Menu > Customers > Token & Bayana > open a deal', guide: 'brokerage-deals' },
      { text: 'Close sale asks for the total value of the property, the agent commission from the buyer and from the seller, and other charges (CDA, documentation, transfer fee, government fees, miscellaneous, other) and works out the gross payable. Only your commission, and the charges you keep, are booked as income; the property value is owed to the seller.', where: 'Menu > Customers > Token & Bayana > open a deal > Close sale', guide: 'brokerage-deals' },
      { text: 'Pay the seller from your account once your commission and charges are covered, or record that the buyer paid the seller directly so the money never passes through your account. Each deal shows the token, the bayana (token included), the sale price, what the buyer still owes and what the seller is still owed. Every step can be reversed and is kept in the audit log.', where: 'Menu > Customers > Token & Bayana > open a deal > Pay seller', guide: 'brokerage-deals' },
    ],
  },
  {
    version: 'v1.170', date: '2026-12-04', title: 'Switch to something urgent without losing a half-filled form',
    items: [
      { text: 'Forms now keep what you typed as a draft while you work. Close the window, press Back, press the new minimize button or go to another screen (for example to add a lead that just called) and nothing is lost. A Drafts bar at the bottom of the screen lists your unfinished forms; press one to carry on, and the form says Draft restored.', where: 'Manual journal entry, receipt, expense voucher, new sale, add property, add lead/contact and new lease', guide: 'form-drafts' },
      { text: 'Cancel on a form you have typed in now asks: Keep as draft or Discard. The draft is removed by itself once you save the record, and Discard draft clears it at any time.', where: 'Any of those forms', guide: 'form-drafts' },
    ],
  },
  {
    version: 'v1.169', date: '2026-12-04', title: 'See what a record is linked to, and delete it with those records',
    items: [
      { text: 'When a contact, property or lease cannot be deleted because other records use it, a window now opens listing each one by name (sales, receipts, leases as tenant or owner, rent payments, allotment letters, estimates) with a link to open it, instead of a short message. You no longer need to search other modules to find what is holding it.', where: 'Contacts > open a contact > Delete contact; Properties > Delete; Rentals > open a lease > Delete', guide: 'delete-linked-records' },
      { text: 'The workspace owner can delete the record together with what is linked to it from the same window, after typing its name to confirm. Money is never just dropped: confirmed rent payments and owner account entries are voided (their entries reversed, so your books stay balanced), and a sale that still holds money is not deleted and the window says which receipt to void first. Every such delete is written to the Audit Log.', where: 'The same window, for the workspace owner', guide: 'delete-linked-records' },
      { text: 'Everyone else sees the same list and can press Request deletion with a reason. The workspace owner is notified, sees each request with what it is linked to under Settings > Delete Requests, and approves (deletes it) or rejects with a reason. You are notified either way and can withdraw a request while it waits.', where: 'Settings > Delete Requests', guide: 'delete-linked-records' },
      { text: 'Deleting several contacts at once now lists the ones that were kept and why, each with See links.', where: 'Contacts > tick contacts > Delete', guide: 'delete-linked-records' },
    ],
  },
  {
    version: 'v1.168', date: '2026-12-04', title: 'Any staff member can be credited with a sale and earn commission',
    items: [
      { text: 'Sales managers, finance staff, admins and the owner can now be picked as the seller on a new sale and earn commission, not only sales agents. Choose which roles can sell (or all staff) under Who earns commission.', where: 'Menu > Settings > Commission Rules > Who earns commission', guide: 'commission-earners' },
      { text: 'Set a commission % for a whole role, or a personal % for one person. A personal rate beats the role rate, and both beat your commission rules. The Commissions list shows (personal) or (role) next to the rate.', where: 'Menu > Settings > Commission Rules > Who earns commission', guide: 'commission-earners' },
      { text: 'The Sales Agents page now ranks everyone who sells. For safety, nobody can approve their own commission except the workspace owner.', where: 'Menu > CRM > Sales Agents and Menu > Commissions', guide: 'commission-earners' },
    ],
  },
  {
    version: 'v1.167', date: '2026-12-04', title: 'Remove an owner from a lease, and delete a lease entered by mistake',
    items: [
      { text: 'You can now take an owner off a lease: edit the lease and set Rent belongs to: Us (our own property), or pick a different owner. The Rent Register then shows Our property for that tenant, and the owner leaves the Owners list once no lease is theirs. The owner\'s contact is kept. If the owner\'s account still has fees, commission, deductions or payouts for that lease, you are told exactly which so you can void them first.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Edit', guide: 'rent-register' },
      { text: 'New Delete button on a lease, for a tenant entered by mistake (wrong person, duplicate or test). The lease, its charges and reminders are removed and it leaves the Rent Register; the tenant\'s contact is kept. A lease with confirmed payments, payments waiting to be checked or owner account entries is not deleted: you are told exactly what to void first, or use End lease to keep its history. Only roles allowed to delete payments see the button.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Delete', guide: 'rent-register' },
      { text: 'Editing a lease no longer fails with a name or email error when the tenant\'s, owner\'s or agent\'s saved details have unusual characters.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Edit' },
    ],
  },
  {
    version: 'v1.166', date: '2026-12-04', title: 'Waive several rent charges at once, and custom rent plans',
    items: [
      { text: 'On a lease\'s Open charges you can now tick several charges (or all of them with the box at the top) and press Waive selected. You see the list and the total, give one reason, and they are all waived together. Charges that are part paid or have a payment being checked are left as they are and you are told which.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Open charges', guide: 'rent-plan' },
      { text: 'Each open charge also has Edit: change the amount, the due date or what it is shown as (for example a discounted month), with a reason that goes to the audit log.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Open charges', guide: 'rent-plan' },
      { text: 'New Rent plan button on a lease: switch a tenant to a custom plan and build their own schedule. Add months in one go, then change any row: different rent for different months, step-ups, rent-free months, quarterly payments or a one-off charge such as maintenance. Each row is charged and reminded like normal rent when it falls due. Switch back to Standard at any time.', where: 'Menu > Rentals > Leases & Tenants > open a lease > Rent plan', guide: 'rent-plan' },
    ],
  },
  {
    version: 'v1.165', date: '2026-12-04', title: 'Delete a commission, including paid ones',
    items: [
      { text: 'Commissions entered by mistake (wrong agent, test sale) can now be deleted with the bin button on the Commissions list. The commission and its accounting entries are removed and the sale stays as it is. Only roles allowed to delete commissions (workspace owners and admins by default) see the button. A commission that has already been paid can be deleted only by the workspace owner (the top role): its payments are removed too, so the paid amount goes back to the bank or cash account it came from. Commission paid through a payslip cannot be deleted.', where: 'Menu > Commissions' },
    ],
  },
  {
    version: 'v1.164', date: '2026-12-04', title: 'Rental properties no longer need a sale price',
    items: [
      { text: 'When you add a property for rent, the price is no longer required. The Price section becomes "Rent & area" with an optional Monthly rent field (no discount, net price or installments). The rent agreed with each tenant is still set on the lease. Sale properties still need their total price.', where: 'Menu > Properties > Add property' },
    ],
  },
  {
    version: 'v1.162', date: '2026-12-04', title: 'Clear reason when a contact cannot be deleted',
    items: [
      { text: 'Deleting a contact who is a tenant or owner on a lease, or has rent payments, owner account entries, allotment letters or estimates, showed "Internal server error". Agentify now keeps the contact and tells you what it is linked to, because those records need it for their history and accounts. Contacts with nothing linked delete as before, and Delete on several selected contacts removes the others and tells you how many were kept.', where: 'Menu > Contacts' },
      { text: 'Merging two contacts now also moves leases and owner account entries where the merged contact was the owner.', where: 'Settings > Lead Routing > Duplicates' },
    ],
  },
  {
    version: 'v1.161', date: '2026-12-04', title: 'No more "This screen could not be shown" after an update',
    items: [
      { text: 'If you kept Agentify open while we released an update, opening another page (such as Properties) could show "This screen could not be shown" until you reloaded. The app now picks up the new version by itself, and pages you already had open keep working.', where: 'Every page' },
    ],
  },
  {
    version: 'v1.160', date: '2026-12-04', title: 'One sign-in for every workspace',
    items: [
      { text: 'Sign in from the main Agentify website with just your work email and password, or with Google. You no longer need to remember your company\'s address: if you belong to one workspace you go straight in, and if you belong to several you pick one from a list. Your company\'s own sign-in page keeps working as before.', where: 'Agentify website > Sign in', guide: 'main-sign-in' },
      { text: 'Closed workspaces are no longer offered when you sign in, so an old address cannot get in the way. Email me my workspaces now also lists the workspaces you joined as a team member, with a link to reset your password in each.', where: 'Agentify website > Sign in > Forgot password?', guide: 'main-sign-in' },
    ],
  },
  {
    version: 'v1.159', date: '2026-12-03', title: 'Email campaigns, templates and deliverability',
    items: [
      { text: 'Email campaigns: send one email to many contacts, such as a newsletter, a new launch or a price drop. Choose who gets it by smart list, stage, lead source, tags or assigned person, send yourself a test, then send now or schedule. Only contacts who agreed to marketing email receive it, and the unsubscribe link and your business address are added automatically.', where: 'Menu > Email > Campaigns', guide: 'email-campaigns' },
      { text: 'Drag-and-drop email designer: build emails from headings, text, pictures, buttons and property cards, with your colours and a live desktop and phone preview. Save designs as templates to reuse.', where: 'Menu > Email > Templates', guide: 'email-campaigns' },
      { text: 'Test two subject lines on a campaign (A/B) and see which one more people opened. Campaign results show delivered, opened, clicked, replied, bounced, spam reports and unsubscribes, and replies to a campaign land in your Email inbox.', where: 'Menu > Email > Campaigns > open a campaign', guide: 'email-campaigns' },
      { text: 'Email reports by team member and by campaign.', where: 'Menu > Email > Email reports', guide: 'email-campaigns' },
      { text: 'Your email signature, saved replies you can insert in one click (share them with the team if you are a manager), and Send later to schedule an email or reply. A scheduled email can be cancelled before it goes out.', where: 'Contact page > Send email, and Email > Inbox', guide: 'email-inbox' },
      { text: 'An envelope in the top bar shows how many email conversations have unread replies and opens the inbox. Email Inbox now sits in the new Email menu.', where: 'Top bar', guide: 'email-inbox' },
      { text: 'Count opens and link clicks per domain, warm-up for new domains (campaigns start small and grow each day), and a Check deliverability button that checks your SPF, DMARC and mail records and your bounce and spam rates, and says what to fix.', where: 'Settings > Email', guide: 'email-deliverability' },
      { text: 'Follow-up sequences can now start when a lead moves to a stage, when a tag is added, or when a lead is assigned to an agent.', where: 'CRM > Follow-up Sequences > Starts when', guide: 'follow-up-sequences' },
      { text: 'Opened and clicked email events are now requested from the email provider. Press Register webhook again in Tenant email so they arrive.', where: 'Console > Tenant email', audience: 'platform' },
    ],
  },
  {
    version: 'v1.158', date: '2026-12-03', title: 'Email your contacts from your own domain',
    items: [
      { text: 'Send an email to a lead or customer straight from their page: press Send email (or the envelope at the top), pick your From address and write. It goes out from your company address, for example ali@yourcompany.com, and shows on the contact with its delivery state.', where: 'Contact page > Communication', guide: 'email-inbox' },
      { text: 'New Email Inbox: every email conversation with your contacts in one place. Customer replies come back into the same conversation and onto the contact\'s timeline, the assigned person is notified, and you answer from the app. Filter by Mine, Unread or Unassigned and close conversations when done.', where: 'Menu > Email Inbox', guide: 'email-inbox' },
      { text: 'Personal email addresses: give each team member their own address on your domain, or share one such as sales@ with the whole team. A personal address can only be used by its owner.', where: 'Settings > Email > Sender addresses > Used by', guide: 'email-inbox' },
      { text: 'Automatic replies (out of office) are recognised more reliably, so they no longer count as a customer reply on follow-up sequences.', where: 'CRM > Follow-up Sequences' },
    ],
  },
  {
    version: 'v1.157', date: '2026-12-03', title: 'A clearer, quicker Ask window',
    items: [
      { text: 'Ask opens with the tasks it can do for you as buttons, starting with the three your role uses most (More shows the rest). Tap one and a ready-to-fill card opens in the chat.', where: 'Ask', guide: 'ask-show-me-setup' },
      { text: 'Ask can now also add a property, book a visit, record rent received and send a rent reminder for you, besides leads, leases, follow-ups and invitations. Nothing is saved or sent until you press Save or Send on the card.', where: 'Ask', guide: 'ask-show-me-setup' },
      { text: 'Answers are easier to read: lists show one item per line, and when you ask what Ask can do it answers with buttons you can tap.', where: 'Ask' },
      { text: 'A tidier window: Listen, Report and PDF are small icons under each answer, voice settings sit behind the speaker button at the top, and the question box is shorter and never cut off.', where: 'Ask' },
    ],
  },
  {
    version: 'v1.156', date: '2026-12-03', title: 'New look for the sign-in pages',
    items: [
      { text: 'The sign-in pages for staff, customers, vendors and developers have a new layout: your logo and a short summary on a teal panel, with a simple sign-in form beside it. Password reset, sign-up and invitation pages use the same look.', where: 'Sign-in page' },
      { text: 'Clearer wording on a few buttons and messages, for example "Set my password" on first sign-in, "Record who is in today" on the getting-started list, and new Dashboard captions for leave requests and a clear day.', where: 'First sign-in, Dashboard, Ask, Help & Support' },
      { text: 'Help & Support: the New ticket button in the middle of an empty ticket list shows its label again.', where: 'Help & Support' },
      { text: 'The console home page is now called Today: one to-do list (alerts plus payments, tickets, demo requests and health checks that are waiting), this month’s figures beside it, a module table and the latest console actions. Menu groups renamed to Start, Clients, Revenue, Marketing & help and Platform. Console wording rewritten for the AI page (cost note, master switch, per-workspace spend, Flagged AI answers), audit log, maintenance, brands list and health caption. Leftover teal shades in the code now use the Agentify brand teal (#0e7c6b), including the default website theme.', where: 'Console', audience: 'platform' },
    ],
  },
  {
    version: 'v1.155', date: '2026-12-03', title: 'Arrange your own menu',
    items: [
      { text: 'Arrange the menu the way you work: drag groups into your own order, hide what you never use and pin the pages you open every day to the top. Your menu follows you to every device, and Reset brings the default back.', where: 'Menu > Arrange my menu (bottom of the menu)', guide: 'arrange-menu' },
      { text: 'Admins can give each role a simpler starting menu, for example only Leads, Follow-ups, Properties and Help for sales agents. It changes what people see, not what they are allowed to open.', where: 'Settings > Roles & Permissions > Set default menu', guide: 'arrange-menu' },
      { text: 'Choose and reorder the quick action buttons at the top of your Dashboard with the new Arrange button.', where: 'Dashboard > Arrange', guide: 'arrange-menu' },
    ],
  },
  {
    version: 'v1.153', date: '2026-12-03', title: 'Paste or drop a screenshot into Ask',
    items: [
      { text: 'Paste a screenshot or a copied picture straight into Ask with Ctrl+V (Cmd+V on a Mac), or drag a picture or an Excel / CSV sheet onto the Ask window. The attach button works as before.', where: 'Ask', guide: 'ask-attachments' },
    ],
  },
  {
    version: 'v1.152', date: '2026-12-03', title: 'Attach a sheet or a screenshot in Ask',
    items: [
      { text: 'Attach an Excel or CSV sheet in Ask and it goes to the right place: leads and contacts, properties, or your rent register. Ask works out which column is which, even with unusual or Urdu column names, checks every row and shows the problems first. Nothing is saved until you press Import, and only with what your role may add.', where: 'Ask > attach button', guide: 'ask-attachments' },
      { text: 'Attach a screenshot of an error or anything that is not working, and Ask explains what it means and how to fix it, step by step with the menu path. If it looks like a problem on our side, Ask tells you and points you to Help & Support.', where: 'Ask > attach button', guide: 'ask-attachments' },
      { text: 'Ask now reads screenshots and the column names of attached sheets with Claude (purposes ask_image and ask_sheet in the AI ledger, inside the ask_assistant budget). Only headers and masked value shapes are sent for sheets; without Claude the usual column names are matched and Groq vision stays the picture backup.', where: 'Console > AI > Which model does what', audience: 'platform' },
    ],
  },
  {
    version: 'v1.151', date: '2026-12-03', title: 'Rent register, owner accounts and Excel import for rentals',
    items: [
      { text: 'New Rent register: one row per tenant for the month, like the sheet you keep today, with the rent, due date, received or pending, the balance, where the money went (which of your bank accounts, or paid straight to the owner), agreement expiry, the yearly raise month and anything added to or deducted from the owner. Rows are coloured by owner, with totals and an owner summary. Download it to Excel.', where: 'Rentals > Rent Register', guide: 'rent-register' },
      { text: 'Import your existing rent register from Excel or CSV. Check every row first, then import: tenants, owners, leases, balances owed from before, this month\'s received rent and owner deductions are created in one go.', where: 'Rentals > Rent Register > Import from Excel', guide: 'rent-register' },
      { text: 'Owner accounts: see what you hold for each owner, record payouts to the owner, additional payments, expenses paid for them and other deductions, and download a monthly owner statement PDF.', where: 'Rentals > Owners', guide: 'rent-register' },
      { text: 'Leases now take the day rent is due (for example the 5th of the following month), a yearly increase (for example 10%) applied automatically from the raise month, the agreement expiry date with reminders 60, 30 and 7 days before, your letting commission from the tenant and the owner, and a management fee on the owner\'s rent.', where: 'Rentals > New lease', guide: 'rent-collection' },
      { text: 'Record rent that the tenant paid straight to the owner: the tenant gets a receipt and the register shows it, without money entering your accounts.', where: 'Rentals > lease > Record payment', guide: 'rent-register' },
      { text: 'Keep the full tenant record on the lease: CNIC, occupation, emergency contact and family members living there, plus a Documents tab for the signed agreement, CNIC front and back, police registration, e-stamp paper and other files. A row of ticks shows which records are still missing.', where: 'Rentals > lease > Documents', guide: 'rent-collection' },
      { text: 'Say what is rented on the lease: the portion (ground or upper portion, basement, annexe, flat, shop…), size, furnishing, electricity and gas meter numbers, keys handed over and parking. Add the rental property to your inventory from the lease form with + Add a new property, and keep its pictures on the lease\'s Documents tab.', where: 'Rentals > New lease', guide: 'rent-collection' },
      { text: 'Adding a property for rent now asks for the portion (ground floor, upper portion, basement, shop and so on) and no longer needs a project, even in a housing scheme. File and plot-source fields are hidden for rentals.', where: 'Properties > Add property (purpose Rent)', guide: 'rent-collection' },
      { text: 'New lease defaults (due day, yearly increase, grace days, management fee) set once for the whole workspace. Pakistan workspaces start with rent due on the 5th and a 10% yearly increase.', where: 'Rentals > Rent Settings', guide: 'rent-collection' },
    ],
  },
  {
    version: 'v1.150', date: '2026-12-03', title: 'Ask tells you when the AI could not answer',
    items: [
      { text: 'If the AI assistant cannot answer a question (for example it is busy), Ask now says so under the answer, so you know the reply came from the built-in reports and guides and can try again.', where: 'Ask', guide: 'ask-show-me-setup' },
      { text: 'When Claude fails on an Ask question, the reason now shows as "Last Claude problem" on the AI page and in the server log, and the Claude engine test sends the same request real questions use (tools and cached prompt).', where: 'Console > AI > Technical details', audience: 'platform' },
    ],
  },
  {
    version: 'v1.149', date: '2026-12-03', title: 'Ask understands what you want and does the task',
    items: [
      { text: 'Ask now reads every question itself and decides what you need: figures from your live data, steps for how to do something, or help doing it. Requests such as "let us make a rental agreement for my tenant" fill in a card for you instead of showing an unrelated report, and figures still come straight from your data.', where: 'Ask', guide: 'ask-show-me-setup' },
      { text: 'Ask can now prepare a lease (rental agreement): tenant, property, rent, how often it is due, start date and deposit. Check it and press Save; rent is then raised automatically like any lease made in Rentals.', where: 'Ask, and Rentals', guide: 'ask-show-me-setup' },
      { text: 'When Claude is connected it handles every Ask question and calls the fixed reports, help search and record lookup as tools (up to 4 calls per question, cached prompt). The keyword rules and the other engines are used only when Claude fails or is switched off. Cost per question is higher than before; set the Ask model to claude-haiku-5-5 to keep it low.', where: 'Console > AI > Technical details', audience: 'platform' },
    ],
  },
  {
    version: 'v1.148', date: '2026-12-03', title: 'Ask shows you where things are and helps you set up',
    items: [
      { text: 'Ask now answers any question about how the system works in plain words, and a Show me button opens the right screen and highlights the buttons step by step.', where: 'Ask (bottom right, or the Ask button on your phone)', guide: 'ask-show-me-setup' },
      { text: 'Ask can help you set up: ask "help me set up my workspace" for your next steps, or ask it to add a lead, a follow-up task, your company details or a team invitation. It fills in a card for you to check, and nothing is saved until you press Save.', where: 'Ask', guide: 'ask-show-me-setup' },
      { text: 'Claude is now the first engine for Ask, with its own model setting (Sonnet by default, Haiku for lower cost) and an on/off tick in the Ask engine order. Its cost is counted under Ask assistant.', where: 'Console > AI > Technical details', audience: 'platform' },
    ],
  },
  {
    version: 'v1.147', date: '2026-12-03', title: 'Create a project right from Add property',
    items: [
      { text: 'The Project list on Add property now has "+ New project". Type the project name (and type and location if you like) and it is created and picked for you, so you never have to leave the property form.', where: 'Properties > Add Property > Project', guide: 'project-link' },
      { text: 'A project code is no longer required: leave it empty and one is made from the project name (for example "Roots Residencia" becomes RR). You can still type your own.', where: 'Projects > All Projects > Add project', guide: 'project-link' },
      { text: 'Housing societies and developers must link every property to a project, and this is now checked for imports and other ways of adding units too. Agencies with standalone resale or rental homes can leave the project empty. Change it under "Every property needs a project".', where: 'Settings > System settings', guide: 'project-link' },
    ],
  },
  {
    version: 'v1.146', date: '2026-12-03', title: 'Dashboard shows Total revenue and one setup checklist',
    items: [
      { text: 'The first card at the top of the dashboard now always reads "Total revenue" instead of "Collected". It is the customer payments the company keeps plus any developer rebate in the selected period, and clicking it opens Reports > Financial > Revenue by source for that period. The monthly chart on the Overview tab is labelled Revenue as well.', where: 'Dashboard' },
      { text: 'The dashboard no longer shows two setup checklists. Admins see only "Get set up", which ticks itself off from your real data; other staff keep the short "Getting started" tour.', where: 'Dashboard' },
    ],
  },
  {
    version: 'v1.145', date: '2026-12-03', title: 'Blog agent: bulk review and a daily publishing drip',
    items: [
      { text: 'The Blog agent now lists every draft (not just the latest 300), filters them by checks passed or failed, and can publish or reject many at once. A new setting publishes a few of the oldest clean drafts (all checks passed, with a photo) each day, so a big batch reaches the blog gradually. Claude can also be chosen as the writing engine.', where: 'Console > Blog agent > Articles and Settings', audience: 'platform' },
    ],
  },
  {
    version: 'v1.144', date: '2026-12-02', title: 'Claude for the blog agent and bulk training cards',
    items: [
      { text: 'The blog agent can now write with Claude as well as Gemini or Groq. A one-off bulk run writes many blog drafts (never published automatically) or one training card per feature, a few at a time, and stops at a dollar limit, a stop time or by hand.', where: 'Console > Blog agent (API: /api/platform/claude-bulk)', audience: 'platform' },
    ],
  },
  {
    version: 'v1.143', date: '2026-12-02', title: 'Partner tiers: Verified, Silver, Gold, Platinum and Diamond',
    items: [
      { text: 'Your Agentify Partner certificate, badges and website seal now show your partner tier: Verified Partner (Agent Plus, Agency Starter), Silver (Agency Growth), Gold (Agency Pro), Platinum (Developer) or Diamond (Enterprise). The tier follows your plan, so it updates on its own when you upgrade.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
      { text: 'Each plan has a Partner tier setting (automatic by default). Partner certificates list each workspace\'s tier.', where: 'Console > Billing & Payments > Plans > edit plan; Console > Customers > Workspaces > Partner certificates', audience: 'platform' },
    ],
  },
  {
    version: 'v1.142', date: '2026-12-02', title: 'Rent collection: leases, tenant ledger, tenant portal and reminders',
    items: [
      { text: 'Manage rentals: add a lease with the rent, how often it is due, the security deposit and an optional late fee. Rent is raised automatically each period, and every lease has a full ledger with what was charged, paid and still owed.', where: 'Menu > Rentals > Leases & Tenants', guide: 'rent-collection' },
      { text: 'Tenants get their own portal: they see what is due, their statement and receipts, and pay rent by uploading their bank or wallet proof, or online where you have connected a payment gateway. You verify the proof and mark it paid; the receipt is issued and their ledger updates.', where: 'Menu > Rentals > Rent Payments; tenants sign in at /portal', guide: 'tenant-rent-portal' },
      { text: 'Rent reminders go out by email and WhatsApp before the due date, on the due date and while rent is overdue. WhatsApp uses your approved template, and the due list has a one-tap WhatsApp or email reminder for each tenant.', where: 'Menu > Rentals > Rent Reminders', guide: 'rent-reminders' },
    ],
  },
  {
    version: 'v1.141', date: '2026-12-02', title: 'Reinstate terminated employees and delete user logins',
    items: [
      { text: 'Terminated someone by mistake, or rehiring them? Open their profile and choose Reinstate. They go back to Active, and you can switch their login back on in the same step.', where: 'HRM > Employees > filter "terminated" > open the employee > Reinstate', guide: 'reinstate-employee' },
      { text: 'You can now delete a staff login. The person can never sign in again, their email is free to reuse and the seat is released, while their leads, sales and history stay under their name.', where: 'Settings > Users > Delete', guide: 'delete-user' },
    ],
  },
  {
    version: 'v1.140', date: '2026-12-02', title: 'Billing emails are send-only; ask billing questions in Help & Support',
    items: [
      { text: 'Invoices, receipts and billing notices still come from billing@agentifyerp.co, but that address no longer accepts replies. Each billing email now says so and points you to Help & Support in your workspace, where the team answers billing questions.', where: 'Your inbox; Menu > Help & Support' },
      { text: 'billing@agentifyerp.co is now a send-only sender with no inbox. Billing questions arrive in the Support desk instead.', where: 'Console > Billing & Payments > Billing mail', audience: 'platform' },
    ],
  },
  {
    version: 'v1.139', date: '2026-12-01', title: 'Paddle card checkout (sandbox first) and Paddle-ready legal pages',
    items: [
      { text: 'Paddle can now take card payments as merchant of record. Add the sandbox or live API key, client-side token, webhook secret and a Paddle price for each plan; once Paddle is ready, new card checkouts open the Paddle overlay on agentifyerp.co/pay and return to the workspace\'s Plan & Billing. Paddle webhooks activate, renew, cancel and refund plans, and owners manage their card in the Paddle portal. Existing Stripe subscriptions and bank or wallet payments keep working.', where: 'Console > Billing > Paddle', audience: 'platform' },
      { text: 'The Terms, Privacy, Refund (14 days) and Subscription templates name Hifi Marketing and Technologies Pvt Ltd and Paddle as reseller and merchant of record; the footer shows the company legal name. Review and publish them in the console.', where: 'Console > Website & content > Content, partners & legal', audience: 'platform' },
    ],
  },
  {
    version: 'v1.138', date: '2026-12-01', title: 'One workspace per email, clearer "awaiting payment" status',
    items: [
      { text: 'Self-serve signup now allows one workspace per owner email (Gmail dots and +tags count as the same address), so repeat free trials and junk workspaces stop. Super Admins can still create extra workspaces for a customer in the console. Workspaces with no trial now show "Awaiting payment" instead of a red "Paid", and a new "Same email" filter lists workspaces that share an owner email.', where: 'Console > Workspaces', audience: 'platform' },
    ],
  },
  {
    version: 'v1.137', date: '2026-12-01', title: 'New logo header on the partner certificate',
    items: [
      { text: 'The Agentify Partner Network certificate has a refined logo header: the slogan "Property Business, Automated" now sits neatly under the Agentify ERP name with a thin gold line. Download the certificate again to get the new version.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
    ],
  },
  {
    version: 'v1.136', date: '2026-12-01', title: 'Gold seal on the partner certificate',
    items: [
      { text: 'The Agentify Partner Network certificate now carries a gold official seal with the Agentify house mark beside the authorised signatory. Download the certificate again to get the new version.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
    ],
  },
  {
    version: 'v1.135', date: '2026-12-01', title: 'Partner certificate download fixed',
    items: [
      { text: 'The "Download certificate" button for the Agentify Partner Network certificate now downloads the PDF instead of showing an error.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
    ],
  },
  {
    version: 'v1.134', date: '2026-12-01', title: 'Agentify Partner Network certificate and badges',
    items: [
      { text: 'Paying workspaces can now get an Agentify Partner Network membership certificate to print and frame in the office, plus badges (square post, story, wide cover and a round website seal) to share on social media and websites. Each carries a QR code that opens a public page confirming the membership is genuine and still active.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
      { text: 'The certificate and badges stay valid only while your plan is active. If a subscription ends, the check page says so and the website seal turns grey.', where: 'Menu > Plan & billing > Partner certificate and badges', guide: 'partner-certificate' },
      { text: 'Issue, edit, withdraw and reinstate partner certificates, download them for any workspace, and switch workspace self-service on or off. Withdrawn or lapsed certificates show as not valid on the public check page.', where: 'Console > Customers > Workspaces > Partner certificates', audience: 'platform' },
    ],
  },
  {
    version: 'v1.132', date: '2026-12-01', title: 'Plainer health and storage pages in the console',
    items: [
      { text: 'System health now opens with four numbers (healthy, need a look, not checked, last check), each with a one-line explanation.', where: 'Console > Health & backups > System health', audience: 'platform' },
      { text: 'Storage & quotas explains in plain words what happens when a workspace reaches 80% and 100% of its storage, and "Edit limit" now shows the three choices as cards that say what each one does.', where: 'Console > Plans > Storage & quotas', audience: 'platform' },
    ],
  },
  {
    version: 'v1.131', date: '2026-12-01', title: 'Filter tabs with counts on console lists',
    items: [
      { text: 'Workspaces, Payment approvals, Transactions and the Support desk now have one row of filter tabs above the list, with the number in each tab (for example All 12, Free trials 3, Need attention 2). Payment approvals opens on the payments waiting for you.', where: 'Console > Workspaces, Billing and Support', audience: 'platform' },
    ],
  },
  {
    version: 'v1.130', date: '2026-11-30', title: 'New console Overview',
    items: [
      { text: 'The console Overview now shows what needs you today: five plain numbers (workspaces, paying, free trials, money received this month, open alerts), a shortcut card per area with one live line (payments to confirm, open support tickets, new demo requests, AI use today, system checks), a "Needs attention" list and recent console activity. The full set of figures and charts moved to Reports > Platform report.', where: 'Console > Overview', audience: 'platform' },
    ],
  },
  {
    version: 'v1.129', date: '2026-11-30', title: 'Simpler Super Admin console menu',
    items: [
      { text: 'The console menu now has 5 short sections (Overview, Customers, Money, Growth, System) and 13 pages. Pages that used to be separate menu items, such as Alerts, Renewals, Payment approvals, Plan margins and Backups, are now tabs along the top of their page. Every old link still works.', where: 'Console > left menu', audience: 'platform' },
    ],
  },
  {
    version: 'v1.128', date: '2026-11-28', title: 'Free AI credits for trial workspaces',
    items: [
      { text: 'New setting "Free AI credits for trial workspaces": give every trial a monthly number of AI credits so they can try Edit with AI and Creative Studio. Empty or 0 keeps trials without credits; a number set on one workspace still wins.', where: 'Console > AI > Budget and limits', audience: 'platform' },
    ],
  },
  {
    version: 'v1.127', date: '2026-11-28', title: 'Edit your website with AI',
    items: [
      { text: 'Describe a change to your website in plain words and the AI suggests it: "make the hero darker", "add an FAQ before the contact form", "rewrite the home page headline", or a full redesign of the page. You preview the suggestion on the page, apply it to your draft, and nothing goes live until you press Publish. You can undo the last AI change.', where: 'Website > Design > Edit with AI', guide: 'edit-website-with-ai' },
      { text: 'Upload your own logo, favicon and team photos, tick the ones you want the AI to use, and tell it what to do. It can set your logo and favicon, fit the site colours to your logo, and put team photos on the team block.', where: 'Website > Design > Edit with AI > Your pictures', guide: 'edit-website-with-ai' },
      { text: 'The AI can also create new pictures for your website, such as a hero photo, and saves them in your image library. Each AI request uses your workspace AI credits where your plan includes them.', where: 'Website > Design > Edit with AI', guide: 'edit-website-with-ai' },
      { text: 'New favicon setting: the small icon shown in the browser tab of your website.', where: 'Website > Design > Identity > Favicon', guide: 'edit-website-with-ai' },
      { text: 'Claude (Anthropic) is now a platform AI provider for the website editor: add the key, pick the models, test it and switch it off from the AI page. Usage is counted in Cost & profit as "Website editor AI".', where: 'Console > AI > Claude (Anthropic) and the website editor', audience: 'platform' },
    ],
  },
  {
    version: 'v1.126', date: '2026-11-27', title: 'Delete test and wrongly entered sales',
    items: [
      { text: 'The workspace owner can now delete a cancelled sale that never received money, for test entries and mistakes. Its payment plan, commission, allotment letters and accounting entries go with it. Sales that took money still stay cancelled with their full trail.', where: 'Sales & Bookings > open a cancelled sale > Delete permanently', guide: 'delete-test-records' },
      { text: 'Archived plots can now be deleted, not only drafts, as long as no sale points at them.', where: 'Properties > Inventory > Delete', guide: 'delete-test-records' },
      { text: 'A project with no units or contracts can be deleted from its page.', where: 'Projects > open a project > Delete project', guide: 'delete-test-records' },
      { text: 'Deleting a customer now also switches off their customer portal login.', where: 'Contacts > open a contact > Delete contact', guide: 'delete-test-records' },
    ],
  },
  {
    version: 'v1.125', date: '2026-11-25', title: 'Allotment letters with QR verification',
    items: [
      { text: 'Housing societies and developers can issue an allotment letter for any sold plot. It is printed on your own letterhead, inside a border with your logo faintly in the background, and shows the customer name and residential address, plot and block number, plot location, dimensions and area, date, reference number and space for signature and stamp.', where: 'Sales & Bookings > the sale > Allotment letter', guide: 'allotment-letters' },
      { text: 'Each letter can also carry an Urdu page with the same details, the plot position (your project\'s Site Plan image, or the block layout with the plot marked) and a summary of the agreed payment plan. Switch each page on or off when you issue the letter.', where: 'Sales & Bookings > the sale > Allotment letter', guide: 'allotment-letters' },
      { text: 'Each letter carries a QR code. Scanning it opens a page on your own portal address that confirms the letter is genuine and shows the plot details. It never shows CNIC, phone numbers, prices or payments, and shows "not valid" once the letter is cancelled or replaced. Every scan is logged so you can see when a letter was checked.', where: 'Sales & Bookings > the sale > Allotment letter', guide: 'allotment-letters' },
      { text: 'New Allotment Letters screen: every letter issued with its scans, Issue for a block to give letters to every sold plot of a block at once, and Print block to download them as one PDF.', where: 'Customers > Allotment Letters', guide: 'allotment-letters' },
      { text: 'Allotment letters show automatically once you have a development project with numbered plots. Turn them on or off in Settings > System Settings.', where: 'Settings > System Settings', guide: 'allotment-letters' },
      { text: 'Plots now have a Dimensions field (for example 25x45), used on allotment letters.', where: 'Properties > Add or edit property > Price & area' },
    ],
  },
  {
    version: 'v1.124', date: '2026-11-25', title: 'Expense vouchers open again',
    items: [
      { text: 'Opening an approved or paid expense voucher showed "This screen could not be shown". The voucher page opens normally again.', where: 'Expenses' },
    ],
  },
  {
    version: 'v1.123', date: '2026-11-25', title: 'See where your revenue comes from',
    items: [
      { text: 'New report "Revenue by source" lists every customer payment you kept and every developer rebate, with a total for each stream and the overall total revenue. The dashboard Total revenue card now opens this report for the same period.', where: 'Reports > Financial > Revenue by source, Dashboard', guide: 'developer-partners' },
    ],
  },
  {
    version: 'v1.122', date: '2026-11-25', title: 'Dashboard Total revenue card opens the right page',
    items: [
      { text: 'When the dashboard card reads "Total revenue" because a developer rebate is included, clicking it now opens Developers (where the rebate statements are) instead of Receipt Vouchers.', where: 'Dashboard' },
    ],
  },
  {
    version: 'v1.121', date: '2026-11-25', title: 'Enter a payment schedule row by row',
    items: [
      { text: 'When you create a sale you can now give the payment schedule exactly as it appears on a statement: each due date and amount, including half-yearly or final payments of different sizes. The rows must add up to the balance after booking.', where: 'Sales API', audience: 'platform' },
    ],
  },
  {
    version: 'v1.120', date: '2026-11-24', title: 'Add a customer before you have their phone number',
    items: [
      { text: 'When you add a contact who is already a customer, you can now save it without a phone number, WhatsApp or e-mail and add the details later. New leads still need one way to be reached.', where: 'CRM > Contacts' },
    ],
  },
  {
    version: 'v1.119', date: '2026-11-24', title: 'Customer pays you, you pass it on to the developer',
    items: [
      { text: 'On a developer file you can now record that the customer paid your company (choose the wallet or account it reached). The money is held for the developer, is not your income and is not counted as collected.', where: 'Developers > the developer > Record approved payment', guide: 'developer-partners' },
      { text: 'Send to developer records what you handed on, in full or with your rebate kept first, and Record rebate on a file records the rebate the developer pays you afterwards. Both can be undone, and the developer account shows money held, sent on and rebate side by side.', where: 'Developers > the developer > Rebate statement', guide: 'developer-partners' },
    ],
  },
  {
    version: 'v1.118', date: '2026-11-24', title: 'Developer rebate shows in the dashboard total revenue',
    items: [
      { text: 'When a developer has paid you a rebate in the selected period, the green card at the top of the dashboard becomes "Total revenue": customer payments collected plus the rebate, with the rebate shown underneath. Without a rebate it stays "Collected".' },
    ],
  },
  {
    version: 'v1.117', date: '2026-11-24', title: 'Developer rebate now counts in dashboard revenue',
    items: [
      { text: 'The rebate a developer pays you is now included in Net revenue and in the monthly revenue chart on the dashboard, so it no longer disappears from your revenue.' },
    ],
  },
  {
    version: 'v1.116', date: '2026-11-24', title: 'Split a developer payment: part to the developer, part back to you as rebate',
    items: [
      { text: 'When you record a developer-approved payment you can now enter the rebate for that payment by hand, for example 10,000 of a 25,000 installment, and tick where it was already received. The customer\'s installment is settled in full, the rebate is counted once as your income, and the rest stays with the developer.', where: 'Developers > the developer > Record developer-approved payment', guide: 'developer-partners' },
    ],
  },
  {
    version: 'v1.115', date: '2026-11-24', title: 'Developer page no longer counts plots that were combined into another plot',
    items: [
      { text: 'After you combine plots, the developer page counted the original plots as well as the new combined plot. It now counts only the plots you can still sell or have sold.', where: 'Developers > the developer' },
      { text: 'The developer page now shows Rebate earned so far and Rebate still due, so the top boxes match the Developer account. The plot-only rebate boxes were always 0 when the rebate comes from the agreement rates.', where: 'Developers > the developer' },
    ],
  },
  {
    version: 'v1.114', date: '2026-11-24', title: 'Cancelled sales and voided receipts leave the everyday lists',
    items: [
      { text: 'The Sales and Receipts lists now show only active sales and valid receipts. Cancelled sales and voided receipts are kept on record and appear when you pick Cancelled only, Voided only, or Active and cancelled / Valid and voided in the status filter.', where: 'Sales and Receipts, status filter' },
    ],
  },
  {
    version: 'v1.113', date: '2026-11-24', title: 'Combine developer plots and sell them as 4, 5 or 6 marla',
    items: [
      { text: 'Tick two or more of a developer\'s unsold plots and choose Combine to make one plot of the size you are selling, for example two 3-marla plots sold as 6, or as 4 or 5 marla. Any size left over stays as its own plot, so no land goes missing. The combined plot is ready to sell and is not shown on your website.', where: 'Developers > the developer > Plots and files' },
    ],
  },
  {
    version: 'v1.112', date: '2026-11-24', title: 'Developer plots: payments go to the developer, you record only the rebate',
    items: [
      { text: 'Receiving a payment or collecting a booking on a developer plot now goes straight to the developer. It never counts as your cash, bank or income, and new developer plots no longer add a receivable or developer balance to your books; only the rebate does. Plots booked before this update keep their earlier entries. A new Developer account on the developer page lists what customers paid the developer next to the rebate earned, the rebate received and what is still due.', where: 'Developers > the developer > Developer account', guide: 'developer-partners' },
      { text: 'When the developer pays your rebate you can now record cash, cheque (with cheque number and bank) or online transfer, with the date received.', where: 'Developers > the developer > Rebate received', guide: 'developer-partners' },
    ],
  },
  {
    version: 'v1.111', date: '2026-11-23', title: 'Show only the project types you use',
    items: [
      { text: 'Menus, project forms and contract pages now show only the kinds of project your workspace uses. A construction-only workspace no longer sees plots, units and the plot map, and a plot-and-development workspace no longer sees construction contracts. Anything you already created stays visible, and you can choose the project types yourself.', where: 'Settings > System settings > Project types' },
    ],
  },
  {
    version: 'v1.110', date: '2026-11-19', title: 'Clearer duplicate warning when adding a lead',
    items: [
      { text: 'When a new contact matches an existing one, the warning now says which field matched (phone, WhatsApp, email or CNIC) and shows the saved value. Short numbers no longer match by accident, and you can open the existing contact or choose Save anyway to add a separate lead.', where: 'Contacts > Add contact' },
    ],
  },
  {
    version: 'v1.109', date: '2026-11-18', title: 'Full courses wait until the channel may upload long videos',
    items: [
      { text: 'The automatic upload queue now holds the three full courses (longer than 15 minutes) until YouTube states that the channel is allowed long videos, and never treats an unknown answer as permission. Lessons keep uploading meanwhile. A tick box lets you upload the full courses anyway once you know the channel is verified, and Upload again puts a video that YouTube removed back in the queue.', where: 'Console > System > Training videos > Automatic upload queue', audience: 'platform' },
    ],
  },
  {
    version: 'v1.108', date: '2026-11-18', title: 'Upload queue handles videos YouTube refuses',
    items: [
      { text: 'The automatic upload queue now checks that YouTube accepted each video. A video YouTube refuses (for example one longer than 15 minutes on a channel that is not verified) is marked On hold with the reason instead of On YouTube, and goes up again by itself once the channel is verified. Lessons keep uploading meanwhile.', where: 'Console > System > Training videos > Automatic upload queue', audience: 'platform' },
    ],
  },
  {
    version: 'v1.107', date: '2026-11-18', title: 'Training course uploads itself to YouTube',
    items: [
      { text: 'The training course videos already on the server can now go to the YouTube channel on their own: switch on the automatic upload queue, choose how many uploads per day (6 fits Google\'s default limit) and the visibility. It posts the 3 full courses first, then the lessons in English, Urdu and Arabic, sets each thumbnail and adds each video to its language playlist. Playlists need one reconnect of YouTube to give the extra permission.', where: 'Console > System > Training videos > Automatic upload queue', audience: 'platform' },
    ],
  },
  {
    version: 'v1.106', date: '2026-11-17', title: 'Connect Hifi One with a key made in the console',
    items: [
      { text: 'Make a Hifi One key in the console so Hifi One can show its partners and sales agents whether each workspace is on trial, live, overdue, suspended or cancelled, with its plan, paid-until date, active staff and last activity. Only these counts and dates are shared, never customer, lead, sale or payment records. The key is shown once; making a new key or removing it stops the old one at once.', where: 'Console > Integrations > Hifi One', audience: 'platform' },
    ],
  },
  {
    version: 'v1.105', date: '2026-11-16', title: 'Welcome messages with a temporary password',
    items: [
      { text: 'When you add a team member, tick "Send a welcome message with a temporary password". They get an email with the sign-in steps, their login, a one-time password and the Android app link, and you get the same message to copy and send by WhatsApp. At their first sign-in they choose their own password and receive a recovery code that lets them set a new password later without waiting for an email (Forgot password > Use my recovery code).', where: 'Settings > Users > Add user' },
      { text: 'Console invitation links now say why they do not work (already used, replaced by a newer invitation, or expired) instead of one general error, and console users can be created with a welcome message and a temporary password, or given a new one from the same list.', where: 'Console > Security & Access > Console users & roles', audience: 'platform' },
    ],
  },
  {
    version: 'v1.104', date: '2026-11-14', title: 'Content calendar: 100 more Instagram reels, ready to schedule',
    items: [
      { text: 'Add 100 more Instagram reels with one button: new screen-recorded walkthroughs of topics the first 90 did not cover, such as the customer and vendor portals, tenders, receipts on WhatsApp, reports and HR self-service. Each has an Urdu, English or Arabic voiceover that explains every step, plus its caption, hashtags and planned posting time. They are planned two a day from 16 January, after reels 41-90. The button hides once used and never adds the same reels twice. Nothing is posted for you.', where: 'Console > Marketing > Content calendar > Add 100 more Instagram reels', audience: 'platform' },
    ],
  },
  {
    version: 'v1.103', date: '2026-11-14', title: 'Content calendar: 50 more Instagram reels, ready to schedule',
    items: [
      { text: 'Add 50 more Instagram reels with one button: new screen-recorded walkthroughs of features the first 40 did not cover, with Urdu, English or Arabic voiceover that explains each step, plus caption, hashtags and planned posting time. They are planned from 16 December, after the first 40, so the two sets never clash. The button hides once used and never adds the same reels twice. Nothing is posted for you.', where: 'Console > Marketing > Content calendar > Add 50 more Instagram reels', audience: 'platform' },
    ],
  },
  {
    version: 'v1.102', date: '2026-11-14', title: 'Content calendar: training video drafts for YouTube',
    items: [
      { text: 'Add training videos puts 78 YouTube drafts in the calendar (the full course and 25 lessons in English, Urdu and Arabic), each with the video attached plus title, description and chapters. Download the video, upload it in YouTube Studio, then delete the draft. The button hides once used.', where: 'Console > Marketing > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.101', date: '2026-11-14', title: 'Content calendar: the ready-made video buttons hide once used',
    items: [
      { text: 'Add 40 Instagram reels and Add promo video drafts now disappear once the videos are in the calendar, and they never add the same videos again, even after the posted ones are deleted.', where: 'Console > Marketing > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.100', date: '2026-11-13', title: 'Content calendar: 40 Instagram reels ready to schedule, and a Delete button on every post',
    items: [
      { text: 'Add 40 Instagram reels with one button: vertical videos with Urdu, English or Arabic voiceover, each with its caption, hashtags and planned posting time (20:30 Pakistan time, 19:30 UAE time), scheduled over a month. Reels that do not fit the posting limits stay as drafts. Nothing is posted for you.', where: 'Console > Marketing > Content calendar > Add 40 Instagram reels', audience: 'platform' },
      { text: 'Delete now works on every post, including scheduled and posted ones, so the social media manager can clear a reel with one tap once it is published.', where: 'Console > Marketing > Content calendar > Posts', audience: 'platform' },
    ],
  },
  {
    version: 'v1.99', date: '2026-11-13', title: 'FreeLLMAPI: an extra free AI provider for Ask, images and backup voice',
    items: [
      { text: 'FreeLLMAPI card on the AI page: key (saved encrypted, .env as a fallback), address, switches for chat, images, video and speech, a test button and a try-it box for a test image or video. Free calls show in the usage list with the model that answered and cost 0.', where: 'Console > Reports & Analytics > AI > FreeLLMAPI', audience: 'platform' },
      { text: 'Allow workspace data through FreeLLMAPI: off for every workspace by default, turned on one workspace at a time after a warning and a confirm tick, recorded in the audit log, with one emergency switch that turns it off for all workspaces at once.', where: 'Console > Reports & Analytics > AI > FreeLLMAPI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.98', date: '2026-11-12', title: 'Help & Support: raise a ticket inside the app, in your own language',
    items: [
      { text: 'New Help & Support page in the menu: send a question or report a problem, attach a screenshot or PDF, read our replies in the same place and mark the ticket solved. You are e-mailed when we reply.', where: 'Menu > Help & Support', guide: 'support-desk' },
      { text: 'Read the support page and get our e-mails in your own language: English everywhere, Urdu in Pakistan, Arabic in the United Arab Emirates and French in Canada. Urdu and Arabic read right to left.', where: 'Menu > Help & Support > Language', guide: 'support-desk' },
      { text: 'Every ticket shows the time we aim to send the first reply by, so you know what to expect. Administrators in your workspace can see every ticket raised from it.', where: 'Menu > Help & Support', guide: 'support-desk' },
      { text: 'Support desk for the team: the ticket queue with reply and solve clocks per priority, replies, internal notes, priority, assignee and status, plus editable reply targets and a new-ticket alert address.', where: 'Console > Support > Support desk', audience: 'platform' },
      { text: 'New console permission "Answer support tickets", held by Platform Owner, Super Admin, Platform Administrator, Support Manager, Customer Success Manager and Technical Administrator.', where: 'Console > Security & Access > Console users & roles', audience: 'platform' },
    ],
  },
  {
    version: 'v1.97', date: '2026-11-12', title: 'Faster public website with a logo while it loads',
    items: [
      { text: 'The public website opens faster: the page data now arrives with the page itself, the page files and the headline font are fetched straight away, fonts come from our own server, and website pictures stay in the browser cache instead of being checked on every visit. Sign-in and sign-up screens load only when opened.', where: 'Public website (agentifyerp.co)', audience: 'platform' },
      { text: 'While the public website loads, visitors see the teal Agentify logo instead of page text. The text stays in the page for search engines.', where: 'Public website (agentifyerp.co)', audience: 'platform' },
    ],
  },
  {
    version: 'v1.96', date: '2026-11-12', title: 'Public website loads in one step',
    items: [
      { text: 'The grey loading screen no longer appears on the public website while the page content is fetched: the tidy page text stays until the full page is drawn, the page content is requested as soon as the site opens, and moving between public pages draws straight away.', where: 'Public website (agentifyerp.co)', audience: 'platform' },
    ],
  },
  {
    version: 'v1.95', date: '2026-11-12', title: 'Smoother first load of the public website',
    items: [
      { text: 'The public website no longer flashes plain text and then a grey loading screen before the home page appears. A tidy version of the page text shows straight away and stays until the full page is ready, and the page code now starts downloading earlier, so it appears sooner.', where: 'Public website (agentifyerp.co)', audience: 'platform' },
    ],
  },
  {
    version: 'v1.94', date: '2026-11-12', title: 'Stronger sign-in and safer screens',
    items: [
      { text: 'Accounts now lock for 15 minutes after 10 wrong passwords or authenticator codes, and five wrong codes end an authenticator step. Wait, or reset your password by e-mail.', where: 'Sign in', guide: 'sign-in-security' },
      { text: 'Sign out now ends that session straight away, while your other devices stay signed in. When an administrator sets a new password for someone, that person is signed out everywhere.', where: 'Profile menu > Sign out', guide: 'sign-in-security' },
      { text: 'New passwords must not be a very common password or your own e-mail address or name.', where: 'Change password, invitations, password reset', guide: 'sign-in-security' },
      { text: 'If a screen fails to draw, you now see a short message with Reload and Home buttons instead of a blank page.', where: 'Every screen' },
      { text: 'The Ask assistant no longer sends staff salaries or personal phone numbers to the AI service, and sales agents see the same contacts in Ask as in search.', where: 'Ask' },
      { text: 'Sales agents with access to payments now see only the receipts of their own customers and sales.', where: 'Payments > Receipts' },
      { text: 'Security update: web addresses saved for webhooks and integrations are checked more strictly and again when each request is made, the map and website editor libraries are updated, and engine messages in Ask no longer mention platform settings.', where: 'Server', audience: 'platform' },
    ],
  },
  {
    version: 'v1.93', date: '2026-11-11', title: 'Save more on 6-month and yearly plans',
    items: [
      { text: 'Pay for 6 months at once and get 5% off, or pay for 12 months and get 10% off, on every plan and add-on, in every country and currency. The saving is worked out from the monthly price and shown on the pricing page, and under Plan & billing.', where: 'Pricing page, Plan & billing' },
      { text: 'Your current plan does not change by itself. The new prices apply the next time you renew or switch to a 6-month or yearly period.', where: 'Plan & billing' },
      { text: 'The discount percentages now live in one setting (shared/termDiscounts.js) and can differ per currency. After this release, re-create any yearly card prices in Stripe at the new amounts.', where: 'Console > Plans', audience: 'platform' },
    ],
  },
  {
    version: 'v1.92', date: '2026-11-10', title: 'Edit your bank and cash accounts',
    items: [
      { text: 'The built-in accounts (Main Bank Account, Bank Account 2, Online Payment Account and the rest) can now be edited like any other account: rename them, change their opening balance, or delete the ones you never use. Accounts that receipts, expenses and payroll post to automatically can be renamed but not deleted.', where: 'Accounting > Chart of Accounts > Edit', guide: 'edit-bank-accounts' },
    ],
  },
  {
    version: 'v1.91', date: '2026-11-10', title: 'UAE pricing plans',
    items: [
      { text: 'Customers in the United Arab Emirates now see the plan ladder in dirhams: Agent Plus AED 99, Agency Starter AED 299, Agency Growth AED 549, Agency Pro AED 899, Developer AED 1,649 and Enterprise from AED 3,699 a month, with 6-month and yearly discounts and dirham add-ons. The wording for UAE customers lists RERA permit and title deed fields, the Dubai transfer-cost calculator, off-plan and rentals, and leaves out Pakistan-only items.', where: 'Pricing page, Plan & Billing' },
      { text: 'Card payments for the ladder in dirhams need their own Stripe prices. Create an AED price for each plan (monthly and yearly) in Stripe and paste the ids into the new "..._aed" slots on the Stripe page. Until then UAE customers can pay by bank transfer or online gateway. AED is now also available as a price currency in Plans, add-ons and the margin settings.', audience: 'platform', where: 'Console > Billing' },
    ],
  },
  {
    version: 'v1.90', date: '2026-11-09', title: 'USA pricing plans',
    items: [
      { text: 'Customers in the United States now see the plan ladder in US dollars: Agent Plus $29, Agency Starter $79, Agency Growth $149, Agency Pro $249, Developer $449 and Enterprise from $999 a month, with 6-month and yearly discounts and US-dollar add-ons. The wording for US customers drops Pakistan-only items. Plans with no price in a visitor\'s currency are no longer shown to them.', where: 'Public website > Pricing', audience: 'platform' },
      { text: 'Card payments for the ladder in US dollars need their own Stripe prices. Create a USD price for each plan (monthly and yearly) in Stripe and paste the ids into the new "..._usd" slots on the Stripe page. Until then US customers can pay by bank transfer or online gateway.', where: 'Console > Billing > Stripe', audience: 'platform' },
    ],
  },
  {
    version: 'v1.89', date: '2026-11-09', title: 'Plans now start at Agent Plus',
    items: [
      { text: 'The plan ladder now starts at Agent Plus (1,500 rupees a month) with installments, receipts, WhatsApp reminders and the Android and desktop app that keeps working offline for notes, tasks and leads. The Solo Agent plan is retired; its workspaces moved to Agent Plus at the price they pay.', where: 'Console > Plans', audience: 'platform' },
      { text: 'Agency Starter is now 5,000 rupees a month and adds HRM (employees, attendance, leave, salary) and the free website. Meta (Facebook and Instagram) and the social media scheduler come with Agency Pro. The pricing page lists exactly what each plan includes.', where: 'Console > Plans', audience: 'platform' },
    ],
  },
  {
    version: 'v1.88', date: '2026-11-09', title: 'Console: photos on the new Agentify ERP articles',
    items: [
      { text: 'New PageSpeed card: pick the blog index or one of your newest articles and see its Google speed, SEO, accessibility and best-practice scores for phones, plus a short list of things to fix.', where: 'Console > Marketing > Blog agent > PageSpeed', audience: 'platform' },
      { text: 'The Blog agent can now connect to Google Search Console (read-only). The page shows the last 28 days of clicks, times shown, average position, your top searches and top pages, and the agent uses the real searches as inspiration for new topics.', where: 'Console > Marketing > Blog agent > Search Console', audience: 'platform' },
      { text: 'The six new Agentify ERP articles now show Unsplash photos with the photographer credit instead of the plain cover graphic.', where: 'Public website > Blog', audience: 'platform' },
      { text: 'If the Blog agent cannot find a photo for a new draft it tries a simpler search, and if it still finds none the draft shows a note (check the Unsplash key and its hourly limit) and is not auto-published. Every hour the agent also adds photos to articles that still have none, so they fix themselves once the Unsplash limit resets.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
    ],
  },
  {
    version: 'v1.87', date: '2026-11-09', title: 'Console: Blog agent alerts, Groq fix and brand-building articles',
    items: [
      { text: 'Groq retired its old default chat model, so Groq answers failed with "model does not exist". The default is now openai/gpt-oss-120b. A model you typed yourself in the Groq settings is kept.', where: 'Console > AI > Groq and Ask engines', audience: 'platform' },
      { text: 'The Blog agent no longer gives up when Groq returns broken JSON for an article: it asks again in plain mode and retries the article once before reporting an error.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
      { text: 'The alerts bell now tells you when the Blog agent has drafts waiting for review and after every run (how many articles it made and how many went live), so you no longer have to open the page to find out.', where: 'Console > Alerts', audience: 'platform' },
      { text: 'The public blog now says Agentify ERP clearly: every article has an Agentify ERP byline, a short "about Agentify ERP" closing with a link, and a question about it in the FAQ. Six new articles explain what Agentify ERP is and compare it honestly with spreadsheets and generic CRMs for Pakistan property dealers.', where: 'Public website > Blog', audience: 'platform' },
      { text: 'The Blog agent now writes about one in three of its daily articles as an Agentify ERP or comparison piece, names the product in the title and text, and rejects drafts with made-up claims such as prices, rankings, customer counts or testimonials.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
    ],
  },
  {
    version: 'v1.86', date: '2026-11-09', title: 'Ask can look up your records',
    items: [
      { text: 'Ask now answers questions about specific records, for example a customer, a plot, a sale, an instalment, a receipt, a vendor or a staff member, by looking them up in your workspace. It only sees what the person asking is allowed to open, and sales agents only see their own.', where: 'Ask (Data assistant)' },
      { text: 'Admins can switch record look-up off.', where: 'Settings > System settings > Ask assistant' },
    ],
  },
  {
    version: 'v1.85', date: '2026-11-09', title: 'Ask understands spelling mistakes and knows the whole menu',
    items: [
      { text: 'Ask now repairs spelling slips (for example "whastapp") before searching, in English, Urdu and Roman Urdu.', where: 'Ask (Data assistant)' },
      { text: 'When no guide matches a question, Ask now looks at the whole menu and tells you which screen fits, instead of saying it could not match.', where: 'Ask (Data assistant)' },
    ],
  },
  {
    version: 'v1.84', date: '2026-11-09', title: 'Ask sounds more human and knows your business',
    items: [
      { text: 'Ask now answers like a friendly colleague: natural wording, your first name now and then, and everyday Roman Urdu. Admins can switch it to a formal, brief style.', where: 'Settings > System settings > Ask assistant' },
      { text: 'Report answers such as lead counts now start with a short friendly sentence. The exact answer and tables stay unchanged right below it, and the sentence is dropped if it would show any figure that is not in the exact answer. Admins can switch this off.', where: 'Settings > System settings > Ask assistant' },
      { text: 'Teach Ask about your business: add office hours, payment and refund rules or FAQs, and Ask uses them when staff ask about the company. Your company phone, email and address are included automatically.', where: 'Settings > System settings > Ask assistant' },
    ],
  },
  {
    version: 'v1.83', date: '2026-11-08', title: 'Console: choose Gemini or Groq for the blog agent',
    items: [
      { text: 'The Blog agent can now write with Groq as well as Gemini. Pick the writing engine in its settings; if the chosen engine fails, the other one is used when it is connected.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
    ],
  },
  {
    version: 'v1.82', date: '2026-11-08', title: 'Console: Blog agent writes daily blog drafts for you to approve',
    items: [
      { text: 'A new Blog agent page researches topics on the web, writes original articles and saves them as drafts, up to a daily limit you set (5 to start, 10 at most). Each draft shows its quality checks and sources; you edit it, then Approve and publish, or Reject. Nothing reaches the blog without your approval unless you switch on auto-publish.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
      { text: 'Published agent articles join the public blog and the sitemap automatically.', where: 'Console > Marketing > Blog agent', audience: 'platform' },
    ],
  },
  {
    version: 'v1.81', date: '2026-11-08', title: 'Ask: "how do I ..." questions get a step-by-step answer',
    items: [
      { text: 'Questions like "how do I add a lead?" or "me kese appointment add kar sakta hu" now go to the help guides instead of showing lead statistics. New step guides cover adding a lead, scheduling an appointment, adding a property, creating an installment plan and creating a voucher.', where: 'Ask (Data assistant)' },
      { text: 'Data answers now say they are a live report from your ERP, and when no AI engine is switched on Ask still answers from the help guides.', where: 'Ask (Data assistant)' },
    ],
  },
  {
    version: 'v1.80', date: '2026-11-08', title: 'Console: test and switch each Ask engine',
    items: [
      { text: 'Each engine in the Ask engine order now has a Test this engine button. It sends a sample question to that engine only, with no fallback, and shows the answer, model, time and any error.', where: 'Console > AI', audience: 'platform' },
      { text: 'Every Ask engine (Groq, Stable Horde, Gemini) has its own Enabled box, and a Use only this engine button switches the others off. An engine that is off is never called, not even as a backup, until you switch it on again.', where: 'Console > AI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.79', date: '2026-11-08', title: 'Console: Which model does what',
    items: [
      { text: 'A new table on the AI page lists every AI purpose (Ask answers, pictures, voice, Creative Studio images, reels and voices, posting) with the engine and model behind it, whether it is on, and when it was last used.', where: 'Console > AI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.78', date: '2026-11-07', title: 'Ask no longer shows AI "thinking" and says why an engine was skipped',
    items: [
      { text: 'If the AI prints its own notes instead of an answer, Ask now discards it, tries the next engine and, if none gives a clean answer, shows the menu path and steps straight from the help guide.', where: 'Ask (the Ask button on every screen)' },
      { text: 'When an engine is skipped or fails (for example Groq has no key or is switched off), Ask says so in a small note under the answer.', where: 'Ask (the Ask button on every screen)' },
    ],
  },
  {
    version: 'v1.77', date: '2026-11-07', title: 'Ask understands Roman Urdu and answers in your language',
    items: [
      { text: 'Ask now understands questions written in Roman Urdu, Urdu and Hindi, finds the right help page (for example Appointments) and replies in the same language. If the guides do not cover a question it now says so instead of guessing.', where: 'Ask (the Ask button on every screen)' },
      { text: 'Console: the Groq card now shows the last reason an engine failed and why one is being skipped.', where: 'Console > AI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.76', date: '2026-11-07', title: 'Ask gets Groq: better answers, pictures and voice',
    items: [
      { text: 'Ask can now answer faster and better through Groq. Tap the picture button to attach a screenshot and ask about it, and the microphone now works in the Android app too.', where: 'Ask (the Ask button on every screen)' },
      { text: 'Console: a Groq card on the AI page (key, on/off, models, test) and an Ask engine order: Groq, Stable Horde and Gemini can be ranked, and each can be off. If Groq is busy, Ask moves to the next engine.', where: 'Console > AI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.75', date: '2026-11-07', title: 'Speak to Ask and have answers read aloud',
    items: [
      { text: 'Ask now has a microphone button: tap it, speak your question and it is sent. Choose English, Urdu, Arabic, Hindi, French or Spanish. Every answer has a Listen button, and you can tick Read answers aloud. Works in Chrome and Edge; where a browser cannot listen, use your keyboard microphone.', where: 'Ask (the Ask button on every screen)' },
    ],
  },
  {
    version: 'v1.74', date: '2026-11-06', title: 'Watch videos in the content calendar',
    items: [
      { text: 'Posts with a video now have a Watch video button that plays it right in the page (works on phones, vertical and wide videos). Posts with only an image have Preview image. Esc or the Back button closes it.', where: 'Super Admin console > Content calendar > Posts', audience: 'platform' },
    ],
  },
  {
    version: 'v1.73', date: '2026-11-06', title: 'Lead scoring and a follow-up queue',
    items: [
      { text: 'Lead Scoring ranks your open leads hot, warm or cold with the reasons, and a follow-up queue lists overdue follow-ups, follow-ups due today and warm leads that have gone quiet. Call or schedule a reminder from the row.', where: 'CRM > Lead Scoring (where your plan allows it)', guide: 'lead-scoring' },
      { text: 'Plan & billing can now show a 6-month billing period beside monthly and yearly, and extra users and AI credit top-up packs can be added when you pay.', where: 'Settings > Plan & billing' },
      { text: 'Console: seven new hidden plans, Solo Agent to Enterprise, with 6-month and yearly prices, per-plan feature switches the server enforces, extra-user and AI top-up add-ons, and one switch to put the ladder on sale or take it off again.', where: 'Console > Plans', audience: 'platform' },
    ],
  },
  {
    version: 'v1.72', date: '2026-11-06', title: 'Download videos from the content calendar',
    items: [
      { text: 'Posts that have a video or image now have a Download button, so the social media manager can save the file and post it by hand. The file is named after the post and its shape, for example promo-video-instagram-reels-9x16.mp4.', where: 'Super Admin console > Content calendar > Posts', audience: 'platform' },
    ],
  },
  {
    version: 'v1.71', date: '2026-11-03', title: 'Plans with credits and posting limits, and a launch offer',
    items: [
      { text: 'Your plan page now shows your plan, AI credits left, posts left today and this month, emails left and the longest reel your plan allows, with an Upgrade button.', where: 'Settings > Plan & billing', guide: 'plan-credits-limits' },
      { text: 'Reels can be 8, 16 or 24 seconds depending on your plan, and your plan sets how many posts you can publish a day and a month. You see a clear message and an upgrade option when a limit is reached.', where: 'Creative Studio and Content Calendar', guide: 'plan-credits-limits' },
      { text: 'Launch offer: new customers pay a lower price for their first months. The offer, the end date and the monthly price afterwards are shown on the pricing page before you choose.', where: 'Pricing page and Plan & billing', guide: 'plan-credits-limits' },
      { text: 'Prices are now available in Pakistani rupees, US dollars, pounds and Canadian dollars.', where: 'Pricing page' },
      { text: 'Console: three content tiers (Small realtor, Growth, Pro) with credits per country, posting caps, reel length, email caps and feature switches, edited in Plans. They start hidden until you switch them on.', where: 'Console > Plans', audience: 'platform' },
      { text: 'Console: a Plan margins page shows each price against the estimated cost (AI, storage, server, email, payment fees, tax and a commission estimate), with orange and red warnings.', where: 'Console > Plan margins', audience: 'platform' },
      { text: 'Console: a Launch offer page switches the offer on or off, sets the discount and months per country, the banner text, an optional end date and founding spots, with a live preview. The banner, crossed-out prices and checkout all follow it.', where: 'Console > Launch offer', audience: 'platform' },
      { text: 'Console: Zernio automatic posting now defaults to each workspace connecting its own Zernio account, so it is not part of plan costs.', where: 'Console > Social posting', audience: 'platform' },
    ],
  },
  {
    version: 'v1.70', date: '2026-11-03', title: 'Content Calendar: approval and automatic posting',
    items: [
      { text: 'Posts now move through Draft, Waiting approval, Approved, Scheduled and Posted. Only someone with approval rights can approve, and each post shows who approved it.', where: 'Content Calendar', guide: 'content-calendar-posting' },
      { text: 'Where your plan allows it, approved posts publish to your Facebook Page and Instagram by themselves at the chosen time. A failed post shows the reason and a Retry button.', where: 'Content Calendar > Connected accounts', guide: 'content-calendar-posting' },
      { text: 'Drag a post to another day, and use the new week view to see a week in detail.', where: 'Content Calendar', guide: 'content-calendar-posting' },
      { text: 'Send a picture, story or video from Creative Studio to the calendar in one click.', where: 'Creative Studio > My creations', guide: 'content-calendar-posting' },
      { text: 'Console: a Social posting page holds the Zernio key, the billing mode, posting limits, the webhook and the workspaces switched on, plus your own accounts for testing.', where: 'Console > System > Social posting', audience: 'platform' },
    ],
  },
  {
    version: 'v1.69', date: '2026-11-03', title: 'Creative Studio: finished reels with the voice inside',
    items: [
      { text: 'Reels now come as one finished video with the voice inside, instead of a video and a separate audio file.', where: 'Creative Studio > Video reels', guide: 'creative-studio' },
      { text: 'Choose a reel length of 8, 16 or 24 seconds. The credit cost is shown before you confirm and grows with the length.', where: 'Creative Studio > Video reels', guide: 'creative-studio' },
      { text: 'Pick how the voice works: your exact script in English or Urdu, which you can listen to first, or a quick option where the video speaks the line itself.', where: 'Creative Studio > Video reels', guide: 'creative-studio' },
      { text: 'Console: Reel video tools show whether video joining is ready, and a Voice test lab lets the team try Punjabi privately.', where: 'Console > AI', audience: 'platform' },
    ],
  },
  {
    version: 'v1.68', date: '2026-11-02', title: 'A guided tour of the app',
    items: [
      { text: 'The first time you sign in, a short tour points out the search box, the menu, Ask, notifications and appearance. Press Skip any time; it will not start again on your other devices.', where: 'First sign-in', guide: 'product-tour' },
      { text: 'Press the question-mark button at the top of the screen to take the tour again. Creative Studio has its own short tour the first time you open it.', where: 'Top bar > Take the tour', guide: 'product-tour' },
    ],
  },
  {
    version: 'v1.67', date: '2026-11-02', title: 'Ask answers more questions from our guides',
    items: [
      { text: 'When Ask cannot match your question to your data or a guide, it now looks through our help guides and writes a step-by-step answer in your language (English, Urdu or Roman Urdu). It only answers from the guides, says so when it cannot find something, and shows a Watch button when a training video exists.', where: 'Ask button', guide: 'ask-ai-help' },
      { text: 'You can ask follow-up questions in the same chat, and a Report button under AI-written answers lets you flag anything wrong.', where: 'Ask button' },
    ],
  },
  {
    version: 'v1.66', date: '2026-11-02', title: 'Creative Studio: video reels with voice-over',
    items: [
      { text: 'Make a short vertical video reel (8 seconds) from a description, with an optional English or Urdu voice-over. You see the credit cost first and confirm it. The reel is made in the background, you can leave the page, and you get a notification when it is ready. If it fails, your credits are returned.', where: 'Menu > Creative Studio > Video reels', guide: 'creative-studio' },
    ],
  },
  {
    version: 'v1.65', date: '2026-11-02', title: 'Creative Studio: brand stories and post images',
    items: [
      { text: 'New Creative Studio: save your brand once, then have AI write a brand story with captions in English or Urdu and create post images in square, portrait or story size. Save or download what you like.', where: 'Menu > Creative Studio', guide: 'creative-studio' },
      { text: 'Each story or image uses credits from your monthly allowance, and the page shows what is left. A Report button on every result lets you flag anything wrong.', where: 'Menu > Creative Studio' },
    ],
  },
  {
    version: 'v1.64', date: '2026-11-02', title: 'Ask explains how the system works',
    items: [
      { text: 'Ask can now explain how the main flows work from start to finish (lead to sale, installments and receipts, commission, accounting, listing a property, HR and payroll, construction, vendors, the customer portal, your website and access control), and what each role can do.', where: 'Ask button' },
      { text: 'When a training video for the topic has been posted to YouTube, Ask shows a Watch button with its link (only for videos your role may watch).', where: 'Ask button' },
      { text: 'Ask also knows your workspace settings, the default pick-lists such as lead stages and leave types, the chart of accounts, and the options for your country. Try "what does the receipt QR setting do" or "what are the lead stages".', where: 'Ask button' },
    ],
  },
  {
    version: 'v1.63', date: '2026-11-02', title: 'Website assistant knows how property works in your country',
    items: [
      { text: 'The chat assistant on your website can now answer general questions about buying, selling and renting where you work (Pakistan, United States, United Kingdom, UAE and Canada): the usual steps, documents, typical taxes and fees, and home finance. Every such answer says it is general information, not legal, tax or financial advice. Your own answers in the knowledge bank always come first, so add exact local figures there.', where: 'Website > Website Assistant' },
    ],
  },
  {
    version: 'v1.62', date: '2026-11-02', title: 'Ask now knows every screen in the menu',
    items: [
      { text: 'Ask can now tell you where any page or setting is and what it is for, from Dashboard to Audit Log, with a button that opens it. Try "where do I approve leave requests" or "what is the audit log".', where: 'Ask button' },
      { text: 'New step-by-step guides under What\'s new for field location sharing, lead routing and the Lead Conversion report, and follow-up sequences.', where: 'Menu > What\'s new' },
    ],
  },
  {
    version: 'v1.61', date: '2026-11-02', title: 'Step-by-step guides for new features, and Ask can explain them',
    items: [
      { text: 'What\'s new now has a "How to use it" guide under recent features (developer partners, one email per account, maps and Navigate): who it affects, the steps, things to know and common questions.', where: 'Menu > What\'s new' },
      { text: 'Ask can now answer "how do I...", "where is..." and "what changed" questions from these guides, with the steps, where to find it and a link to the training video.', where: 'Ask button' },
      { text: 'New Support knowledge page: every release guide in one searchable place for trainers and support, with support-only notes. New releases must add a guide, a video where it helps, and common questions.', audience: 'platform', where: 'Platform console > System > Support knowledge' },
    ],
  },
  {
    version: 'v1.60', date: '2026-11-01', title: 'Free, smooth street maps and a Navigate button',
    items: [
      { text: 'Maps are now smoother and street-accurate on every device, with no map account needed. Field Coverage shows each agent as a marker that glides to their new position and refreshes about every 15 seconds; on busy teams only the most recent agents are drawn so phones stay fast.', where: 'My Space > Field Coverage', guide: 'maps-navigate' },
      { text: 'The property location pin and the map on public listing pages use the same new map. Searching for a place is faster and kinder to slow connections.', where: 'Properties > Add property; website listing pages' },
      { text: 'New Navigate button on a property and on a visit: it opens Google Maps (or Apple Maps on iPhone and Mac) with directions to the exact spot.', where: 'Properties > a property; Visits; Field Coverage', guide: 'maps-navigate' },
      { text: 'The free map is the default. Google Maps stays available as an option where a Google key is added (MAP_PROVIDER=google); an optional MapTiler key (MAPTILER_API_KEY) adds a Satellite view, and an optional LocationIQ key (LOCATIONIQ_KEY) adds a second place-search source.', audience: 'platform', where: 'Deployment' },
    ],
  },
  {
    version: 'v1.59', date: '2026-11-01', title: 'Live Google Maps for field agents and properties',
    items: [
      { text: 'Field Coverage now shows a live Google map: every agent appears as a marker with their initials and a colour for how fresh the reading is, markers glide to the new position, and the page refreshes about every 15 seconds. Switch between Map and Satellite, zoom to street level, or use Street View.', where: 'My Space > Field Coverage' },
      { text: 'The property location pin and the map on public listing pages use Google Maps for street-accurate results. Where Google Maps is not switched on yet, the existing OpenStreetMap maps keep working.', where: 'Properties > Add property; website listing pages' },
      { text: 'Switching on Google Maps needs a Google Maps browser key on the platform (GOOGLE_MAPS_API_KEY deploy secret).', audience: 'platform', where: 'Deployment' },
    ],
  },
  {
    version: 'v1.58', date: '2026-11-01', title: 'One email, one account',
    items: [
      { text: 'An email address can now belong to only one account. Adding a user, an invitation, an employee, a vendor, a developer or a portal login with an email that is already in use shows "This email already exists" instead of creating a second account. Capital letters and spaces make no difference.', where: 'Settings > Users, HR > Employees, Vendors, Developers', guide: 'one-email-one-account' },
      { text: 'You can still change a user\'s role; the same email just cannot be used for a second role.', where: 'Settings > Users' },
    ],
  },
  {
    version: 'v1.57', date: '2026-11-01', title: 'Developer partners: Plot source on the property form, list fix and a tutorial video',
    items: [
      { text: 'New video in Training videos: "Developer partners (joint-venture plots)" walks through adding a developer and agreement, marking plots as developer plots, selling them and the read-only developer portal. Payment approval by the developer, rebates and cancellations are not part of this update yet.', where: 'Training videos', guide: 'developer-partners' },
      { text: 'The property form now has a Plot source field (Pakistan workspaces with the Developers permission): choose Own, or Developer and then the developer and one of its agreements.', where: 'Properties > Add Property', guide: 'developer-partners' },
      { text: 'The Developers list now shows your developers (it appeared empty after v1.56).', where: 'Developers' },
    ],
  },
  {
    version: 'v1.56', date: '2026-10-31', title: 'Developer partners (joint-venture plots)',
    items: [
      { text: 'New Developers page: record the partner developers whose plots you sell, with an agreement for each (rates, rebate percentages and the cancellation window with its deduction tiers). On a plot, set the source to Developer and choose the developer and agreement.', where: 'Developers', guide: 'developer-partners' },
      { text: 'Selling a developer\'s plot creates a booking ID and keeps the contract out of your revenue: the customer pays the developer, so the sale is held as a pass-through. Direct receipts on these files are switched off until the developer approval step arrives. Your own plots and houses are not affected.', where: 'Sales & Bookings' },
      { text: 'Developers can sign in to their own portal to see the files sold on their plots: booking ID, registration number, plot size, photos, customer name and the payment schedule. Customer CNIC, phone and e-mail are never shown. Create the login from the developer\'s page.', where: 'Developers > developer > Create portal login' },
    ],
  },
  {
    version: 'v1.55', date: '2026-10-31', title: 'Run-from-anywhere promo video in the content calendar',
    items: [
      { text: 'The "Add promo video drafts" button now also adds drafts for the 32-second "run your agency from anywhere" promo, in vertical and horizontal versions for the same channels. Drafts you already have are left as they are. Nothing is posted until you do it.', where: 'Platform console > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.54', date: '2026-10-31', title: 'Receipt and partner promo videos in the content calendar',
    items: [
      { text: 'The "Add promo video drafts" button now also adds drafts for the 27-second receipts promo and the 32-second Sync Technologies partner promo, in vertical and horizontal versions for the same channels. The partner drafts are marked ON HOLD and "DO NOT POST" until you confirm the partner has agreed to the use of its logo and name. Drafts you already have are left as they are. Nothing is posted until you do it.', where: 'Platform console > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.53', date: '2026-10-31', title: 'Second promo video in the content calendar',
    items: [
      { text: 'The "Add promo video drafts" button now also adds drafts for the short 26-second promo video, in vertical and horizontal versions for the same channels. Drafts you already have are left as they are. Nothing is posted until you do it.', where: 'Platform console > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.52', date: '2026-10-31', title: 'Promo videos in the content calendar',
    items: [
      { text: 'New "Add promo video drafts" button: adds draft posts for the Agentify character promo video (vertical for Instagram, TikTok, YouTube Shorts and WhatsApp Status; horizontal for YouTube, LinkedIn, Facebook and X) with captions, hashtags and a public video address. Nothing is posted; review, schedule and publish each one yourself.', where: 'Platform console > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.51', date: '2026-10-31', title: 'Shared library, brand groups and AI limits',
    items: [
      { text: 'New Shared library: ready-made contract wording, standard clauses, brochure layouts and email templates kept up to date for every workspace. Read them in place, or choose "Use my own version" to keep your own text for any item. Only your workspace sees your version, and you are told when the shared text has been updated since.', where: 'Documents > Shared library' },
      { text: 'New Brands page: put several workspaces of one owner in a brand group that shares a logo and colour. The logo and colour are applied to every member straight away; data, staff, clients, fees and accounts stay separate in each workspace. A workspace page shows which brand it belongs to.', where: 'Platform console > Workspaces > Brands', audience: 'platform' },
      { text: 'New Template library page to add, edit and retire the shared items, with a note of which workspaces use their own version and whether the shared text has moved on since.', where: 'Platform console > System > Template library', audience: 'platform' },
      { text: 'New Workspace AI controls: a kill switch for all workspaces, a monthly cap on estimated workspace AI spend, on/off switches per AI feature, and an on/off switch and daily call limit per workspace, with calls today and cost this month for each.', where: 'Platform console > Reports & Analytics > AI usage & credits', audience: 'platform' },
    ],
  },
  {
    version: 'v1.50', date: '2026-10-29', title: 'Private files in secure storage',
    items: [
      { text: 'Your private files (documents, payment slips, recordings and content images or videos) are now kept in secure cloud storage, in a folder that only your workspace can reach. Links to open them work for a short time and are only given to signed-in people with access.', where: 'Documents, Payments, Recordings and Content' },
      { text: 'File storage is checked before every upload. At 80% of your plan\'s storage you get an email and a notice, and at 100% new uploads pause with a prompt to delete files or upgrade. Your existing files stay safe.', where: 'Settings > Plan & Billing' },
      { text: 'New Storage & quotas page: used storage against the limit for every workspace, the storage in each plan, a limit for one workspace, and a live count of the storage bucket against its 250 GB total.', where: 'Platform console > Plans & Subscriptions > Storage & quotas', audience: 'platform' },
    ],
  },
  {
    version: 'v1.49', date: '2026-10-28', title: 'Cost and profit report',
    items: [
      { text: 'New Cost & profit page: recognised revenue per workspace and plan against the costs you enter (monthly cost per plan, platform overhead) and AI recorded with Agentify\'s key, with margin and net profit. Figures that cannot be worked out, such as a missing cost or exchange rate, show a dash and are listed instead of guessed.', where: 'Platform console > Reports & Analytics > Cost & profit', audience: 'platform' },
    ],
  },
  {
    version: 'v1.48', date: '2026-10-28', title: 'AI usage and credits',
    items: [
      { text: 'New AI usage & credits page: connect Agentify\'s Gemini key, set a monthly budget and the provider prices, and see credits used and left, plus AI use by workspace, by subscription plan and by purpose. Costs are estimates from the prices you enter.', where: 'Platform console > Reports & Analytics > AI usage & credits', audience: 'platform' },
      { text: 'The Content calendar can draft a post with AI from a short brief, within a daily limit and the monthly budget. Drafts are marked as AI drafts and are never scheduled automatically.', where: 'Platform console > Marketing > Content calendar', audience: 'platform' },
    ],
  },
  {
    version: 'v1.47', date: '2026-10-28', title: 'Content calendar for social posts',
    items: [
      { text: 'New Content calendar: plan, schedule and record Agentify\'s own social posts, with a month view, Not yet posted and Posted lists, posting limits (per day, per channel, gap and hours) and the next time a post can go out. Scheduling is refused when a limit would be broken and names the next free time.', where: 'Platform console > Marketing > Content calendar', audience: 'platform' },
      { text: 'New Social Media Manager console role: can use only the Content calendar, with no access to billing, workspaces or settings. Only a Super Admin can change the limits.', where: 'Platform console > Console users & roles', audience: 'platform' },
    ],
  },
  {
    version: 'v1.46', date: '2026-10-28', title: 'Phone and receipt fixes',
    items: [
      { text: 'On a receipt voucher the QR code no longer covers the Next due date; on a narrow screen it moves below the ledger summary. In dark mode the ledger summary on a phone is readable again.', where: 'Accounting > Receipt Vouchers' },
      { text: 'The current page is highlighted in the menu, including on pages opened from a list (for example a lead).', where: 'Menu and bottom tabs' },
      { text: 'The website menu on a phone reads correctly in dark mode, the demo tab strip scrolls sideways instead of wrapping, and headings and text are a little smaller on small screens.', where: 'Website, mobile app' },
    ],
  },
  {
    version: 'v1.45', date: '2026-10-28', title: 'Console sign-in: show password and reset',
    items: [
      { text: 'The console sign-in page has an eye button to show or hide the password you type, and a Reset password link that emails a one-time link (valid for 30 minutes) to choose a new password. Resetting signs out other sessions; two-factor sign-in stays on.', where: 'Platform console sign-in', audience: 'platform' },
    ],
  },
  {
    version: 'v1.44', date: '2026-10-27', title: 'Your own colour and logo',
    items: [
      { text: 'Choose your workspace brand colour and upload your logo. The colour replaces the default on buttons, links and highlights, and the logo appears at the top left of the menu. Colours that make white text hard to read are refused. Leave both empty to keep the default look.', where: 'Settings > Receipts & Branding > Workspace colour & logo' },
    ],
  },
  {
    version: 'v1.43', date: '2026-10-27', title: 'Download a training video from the console',
    items: [
      { text: 'Console > Training videos has a Download MP4 button on every video that still has a server copy, so you can upload it to YouTube by hand and then link it.', audience: 'platform' },
    ],
  },
  {
    version: 'v1.42', date: '2026-10-27', title: 'See which YouTube channel training videos go to',
    items: [
      { text: 'After connecting YouTube the page shows the channel uploads will go to, and you can save an expected channel ID so posting is refused if the wrong channel is connected. A video uploaded by hand in YouTube Studio can be linked with its YouTube address.', audience: 'platform', where: 'Console > System > Training videos' },
    ],
  },
  {
    version: 'v1.41', date: '2026-10-27', title: 'Choose the YouTube channel and re-post training videos',
    items: [
      { text: 'Connecting YouTube now always asks which account and channel to use (so a brand channel can be chosen), each posted video shows the channel it went to, and Unlink from YouTube lets you forget a link and post the video again.', audience: 'platform', where: 'Console > System > Training videos' },
    ],
  },
  {
    version: 'v1.40', date: '2026-10-27', title: 'Training videos open on YouTube',
    items: [
      { text: 'Training videos can now open on YouTube. Where a video shows Watch on YouTube, it opens in a new tab with the title and description shown here, and loads faster because nothing is downloaded from Agentify. The two Field Coverage videos move there first.', where: 'Training Videos' },
      { text: 'New Training videos page: post each video to your YouTube channel (unlisted, public or private) and every workspace then shows the YouTube link with the title and description saved here. Reports "not configured" until the Google client and a YouTube channel are connected, and the server copy of a posted video can be deleted.', audience: 'platform', where: 'Console > System > Training videos' },
    ],
  },
  {
    version: 'v1.39', date: '2026-10-27', title: 'Training videos for field coverage',
    items: [
      { text: 'Two new training videos: one for administrators and HR on setting up and reading field coverage, and one for field staff on agreeing to the notice, sharing their location only when they choose, and stopping.', where: 'Training Videos' },
    ],
  },
  {
    version: 'v1.38', date: '2026-10-27', title: 'The Android app now updates itself from the website',
    items: [
      { text: 'Colours of the status bar, Back behaviour and the in-app update notice are now controlled from the website, so the Android app improves without anyone reinstalling it. Only a rare change to the app file itself asks you to install a new one, and the app tells you when.', where: 'Android app' },
      { text: 'New Mobile app page: set the status bar and bottom bar colours for light and dark mode, the recent-apps title, safe-area handling, and an optional update banner or minimum version.', audience: 'platform', where: 'Console > System > Mobile app' },
    ],
  },
  {
    version: 'v1.37', date: '2026-10-27', title: 'Cleaner phone screens and a Back button that steps back',
    items: [
      { text: 'On phones the tables become one card per row, so nothing is cut off or blank when you scroll sideways. Report lists no longer push the table off screen.', where: 'Reports, Commissions, Leads and other lists on a phone' },
      { text: 'The floating Ask button no longer covers Cancel, Save or fields. Ask now sits in the top bar, and every page ends clear of the bottom tabs.', where: 'Top bar, on phones' },
      { text: 'The Back button closes an open menu, notifications or Ask panel first, then goes to the previous screen, and only leaves the app from the home screen. The Android app needs the updated app file for this and for the status bar fix.', where: 'Phones and the Android app' },
      { text: 'Contact page: the duplicate vertical icon strip is hidden on phones, and the menu drawer is more compact.', where: 'Contacts, menu on phones' },
    ],
  },
  {
    version: 'v1.36', date: '2026-10-27', title: 'Account statement, receipt PDFs and payment history in Plan & Billing',
    items: [
      { text: 'Download an account statement as PDF or Excel (CSV) for any date range, with every charge, payment and refund and a running balance.', where: 'Settings > Plan & Billing > Account statement' },
      { text: 'Every invoice now has a receipt PDF, whether you paid by card, bank transfer, wallet or an online gateway.', where: 'Settings > Plan & Billing > Invoices & receipts' },
      { text: 'See all your payments in one list, including ones waiting for confirmation and ones we could not accept, with the reason.', where: 'Settings > Plan & Billing > Payment history' },
      { text: 'When you pay by bank or wallet transfer you can attach a photo or PDF of your payment receipt (up to 5 MB) so we can confirm it faster. You can add or replace it while the payment is waiting.', where: 'Settings > Plan & Billing > Pay' },
    ],
  },
  {
    version: 'v1.35', date: '2026-10-27', title: "What's new now shows each audience only its own updates",
    items: [
      { text: "Workspaces see only updates that concern their own work; console administration updates appear only here, in the console What's new and Alerts. A version with nothing for workspaces sends them no notification.", audience: 'platform', where: "Super Admin console > Dashboard > What's new" },
    ],
  },
  {
    version: 'v1.34', date: '2026-10-27', title: 'WhatsApp templates: start a chat or write after 24 hours',
    items: [
      { text: 'WhatsApp only lets a business start a chat, or write again after 24 hours of silence, with a template WhatsApp has approved. You can now list the templates from your Botlinkd account, and send one to one person from the inbox (New chat with a template, or Send a template when the window is closed). Limits, do-not-message blocks and the consent tick still apply.', where: 'Settings > WhatsApp > Message templates, and the WhatsApp inbox' },
      { text: 'The console WhatsApp test can now send an approved template, and explains that "customer service window is closed" means the keys work but a template is needed.', audience: 'platform', where: 'Super Admin console > Integrations > WhatsApp (Botlinkd) > Change keys' },
    ],
  },
  {
    version: 'v1.33', date: '2026-10-26', title: 'Clearer place to add the WhatsApp keys',
    items: [
      { text: 'The WhatsApp (Botlinkd) and QR gateway cards now have a highlighted "Add keys" button, and tell you plainly when your console role cannot change integrations.', audience: 'platform', where: 'Super Admin console > Integrations' },
    ],
  },
  {
    version: 'v1.32', date: '2026-10-26', title: 'Failed-payment emails, and all billing mail from billing@agentifyerp.co',
    items: [
      { text: 'If a card payment fails, the owner gets one email saying so, with the date they keep access until and a button to fix it. Payment reminders, renewal and trial notices and failed-payment emails all come from billing@agentifyerp.co, and end with where to ask a question.', where: 'Your inbox' },
    ],
  },
  {
    version: 'v1.31', date: '2026-10-26', title: 'Payment receipts by email from billing@agentifyerp.co',
    items: [
      { text: 'Every time a payment is recorded for your workspace (card, bank or wallet transfer) you get one email titled "Payment received successfully" with the amount, plan, date and reference. Billing emails now come from billing@agentifyerp.co, and you can reply or write there with any billing question.', where: 'Your inbox' },
      { text: 'The Agentify administrator can see every receipt sent, send one again, and read and answer billing mail.', audience: 'platform', where: 'Super Admin console > Billing & Payments > Billing mail & receipts' },
    ],
  },
  {
    version: 'v1.30', date: '2026-10-26', title: 'Warning when someone keeps guessing your password, and a list of where you signed in',
    items: [
      { text: 'If there are 5 wrong password attempts on your account within 15 minutes, you get an email with the address they came from, and a button to reset your password. You get at most one such email an hour.', where: 'Your inbox' },
      { text: 'See the browsers and addresses your account has signed in from, and sign out of every other device in one click.', where: 'My Space > Security > Where you have signed in' },
    ],
  },
  {
    version: 'v1.29', date: '2026-10-26', title: 'Email codes, new sign-in alerts and no more throw-away emails',
    items: [
      { text: 'Creating a workspace now needs a 6-digit code we email to the owner, so only a real mailbox the person can read can start a workspace. Temporary and disposable email services, and domains that cannot receive mail, are refused.', where: 'Sign-up page' },
      { text: 'Administrators can ask for an emailed code after the password: for every sign-in, or only when someone signs in from a new browser. People who use an authenticator app keep using that.', where: 'My Space > Security > Email sign-in code' },
      { text: 'When your account is signed in from an address and browser we have not seen before, you get an email with the time, address and browser, and a button to change your password.', where: 'Your inbox' },
      { text: 'Staff invitations and users added by an administrator also refuse disposable email addresses.', where: 'Settings > Users' },
      { text: 'The Agentify administrator can switch each rule on or off, add their own blocked domains, allow a domain the list gets wrong, and try an address to see if it would be accepted.', audience: 'platform', where: 'Super Admin console > Security & Access > Email safety' },
    ],
  },
  {
    version: 'v1.28', date: '2026-10-26', title: 'Optional QR connection for WhatsApp',
    items: [
      { text: 'Where your plan allows it, you can link a number by scanning a QR code instead of the official connection. It is unofficial, so WhatsApp can ban the number; you must tick a warning to switch it on, and you can switch it off any time.', where: 'Settings > WhatsApp > QR connection' },
    ],
  },
  {
    version: 'v1.27', date: '2026-10-26', title: 'New versions now announce themselves in your notifications',
    items: [
      { text: 'Whenever Agentify ERP gets a new feature for you, everyone on your team gets one notification in the bell with a link to What\'s new, so nobody misses a new feature. It appears once per version and stays until you read it.', where: 'Notifications (bell); Menu > What\'s new' },
      { text: 'Console users get the same notice, with its own read state for each person.', audience: 'platform', where: 'Super Admin console > Alerts' },
    ],
  },
  {
    version: 'v1.26', date: '2026-10-26', title: 'Property map shows the street map again',
    items: [
      { text: 'Fixed the property map showing "Access blocked" instead of the street map. Matches for a typed location are now a clean list, one per line, with repeats merged.', where: 'Properties > Add or edit property > Location' },
    ],
  },
  {
    version: 'v1.25', date: '2026-10-26', title: 'Android app download is live',
    items: [
      { text: 'The Android app (APK) is rebuilt for current Android versions and ready to download from the Download app buttons on the website and in your workspace. This is a test build for installing directly on a phone; the Google Play version comes later.', where: 'Download app' },
    ],
  },
  {
    version: 'v1.24', date: '2026-10-26', title: 'WhatsApp inbox for your customers\' chats',
    items: [
      { text: 'Connect your own WhatsApp Business number through your Botlinkd account (official WhatsApp Cloud API) and read and answer customer chats next to their CRM record. Chats are matched to contacts by phone number, can be assigned to an agent, closed, or turned into a lead.', where: 'WhatsApp; Settings > WhatsApp' },
      { text: 'Built to protect your number: replies are one-to-one and possible for 24 hours after the customer\'s last message, there is no bulk sending, STOP and similar words block a customer until they write START, and each person and each day and month is capped.', where: 'WhatsApp' },
      { text: 'Available when your plan includes it.', where: 'Settings > WhatsApp' },
    ],
  },
  {
    version: 'v1.23', date: '2026-10-26', title: 'Android app for Google Play, privacy policy and account deletion',
    items: [
      { text: 'Paying workspaces can download the Android app (Google Play when it is live, or the direct file) from the Download app button and the Install the app page. The public website has a Download our app page too.', where: 'My Space > Install the app; website footer' },
      { text: 'A full draft Privacy Policy that covers the apps, and a public Delete your account page that works without signing in.', where: 'Website footer > Legal; /delete-account' },
      { text: 'Inside the Android app, subscriptions are not sold: Plan & Billing shows your plan and the account closure request, and buying or changing a plan happens on the website.', where: 'Android app > Plan & Billing' },
      { text: 'The Super Admin can paste the Google Play link once the listing exists, and the buttons appear everywhere at once.', audience: 'platform', where: 'Super Admin console > Website builder > Mobile app' },
    ],
  },
  {
    version: 'v1.22', date: '2026-10-26', title: 'Street-level location search and a draggable map pin',
    items: [
      { text: 'Location search now narrows down to the street or colony: it finds the city or area first, then looks for each street or colony you typed inside it, whichever box you typed it in, and also tries common alternate spellings. The search shows several matches you can click, in English, marked as street or area.', where: 'Properties > Add or edit property > Location' },
      { text: 'The map is now an interactive map: drag the pin (or click the map) to the exact spot and the GPS latitude and longitude update. The "approximate" warning only appears when the street really could not be found.', where: 'Properties > Add or edit property > Location' },
    ],
  },
  {
    version: 'v1.21', date: '2026-10-26', title: 'Latitude, longitude and map fill in as you type',
    items: [
      { text: 'As you type the City, Area, Location and Address, the map finds the place and drops the pin on it, and the GPS latitude and longitude fill in by themselves. Find on map does it on demand, other matches are offered, and you are told when nothing is found. Coordinates you typed yourself are never replaced automatically.', where: 'Properties > Add or edit property > Location' },
    ],
  },
  {
    version: 'v1.20', date: '2026-10-26', title: 'Tidier Lead conversion tables',
    items: [
      { text: 'The By source and By owner tables now have a header row and aligned columns for Leads, Responded, Appointment and Won. Each rate shows the percentage with the count underneath, and "No data" when there is nothing to measure yet.', where: 'CRM > Lead Conversion' },
    ],
  },
  {
    version: 'v1.19', date: '2026-10-26', title: 'See email use by plan and workspace',
    items: [
      { text: 'Two new tables show how much email each plan and each workspace has used against its allowance in the current period, with warning and used-up markers.', audience: 'platform', where: 'Super Admin console > Mailbox > Tenant email' },
    ],
  },
  {
    version: 'v1.18', date: '2026-10-26', title: 'Tenant email page opens again',
    items: [
      { text: 'Fixed the Tenant email page showing a blank screen after the last update, so the Resend connection tools (test, webhook, test email) work again.', audience: 'platform', where: 'Super Admin console > Mailbox > Tenant email' },
    ],
  },
  {
    version: 'v1.17', date: '2026-10-26', title: 'Resend setup reuses what you already have',
    items: [
      { text: 'Registering the Resend webhook now finds one already at your address and uses it instead of making a second. Missing events are added and your own extra events are kept, and the panel says which of the three happened.', audience: 'platform', where: 'Super Admin console > Tenant email > Resend connection' },
      { text: 'Save the webhook signing secret straight from the panel if Resend does not hand it over. It is stored encrypted and never shown again; you can rotate it in Resend first.', audience: 'platform', where: 'Super Admin console > Tenant email > Resend connection' },
      { text: 'Domains you already verified at Resend are listed with sending and receiving status and are never re-created. Reply detection stays off until you choose the reply address.', audience: 'platform', where: 'Super Admin console > Tenant email' },
    ],
  },
  {
    version: 'v1.16', date: '2026-10-26', title: 'Connect Resend from the console',
    items: [
      { text: 'Super Admins can test the Resend connection (domains, webhooks, usage), register the delivery webhook in one click, and send a test email to themselves. The API key stays encrypted and is never shown.', audience: 'platform', where: 'Super Admin console > Tenant email' },
      { text: 'The plan list now shows each plan\'s monthly email allowance, warning points and stop behaviour at a glance. Nothing is preset: a plan with no allowance cannot send tenant email.', audience: 'platform', where: 'Super Admin console > Plans' },
    ],
  },
  {
    version: 'v1.15', date: '2026-10-26', title: 'Faster, fairer lead follow-up',
    items: [
      { text: 'Share new leads between your agents by rules (take turns, weighted, by source, city or team), skip agents who are away or full, and see why each lead went to its owner. Existing leads never move when you change a rule.', where: 'Settings > Lead Routing' },
      { text: 'Set how fast an owner must accept and personally answer a new lead, using your working hours and holidays. Reminders, a manager alert and an optional reassignment follow only when a target is missed. Automated emails never count as a response.', where: 'Settings > Lead Routing' },
      { text: 'Repeated enquiries are recorded once, and two different people who share a phone number are kept apart for a manager to review before anything is merged.', where: 'Settings > Lead Routing > Duplicates' },
      { text: 'Build follow-up sequences of emails and tasks from ready templates. They stop when the customer replies, books a viewing, opts out or the lead closes, and wait if there is no verified sender or allowance.', where: 'CRM > Follow-up Sequences', guide: 'follow-up-sequences' },
      { text: 'See how leads convert from enquiry to response, viewing and sale, with the numbers each percentage is based on.', where: 'CRM > Lead Conversion', guide: 'lead-routing-conversion' },
    ],
  },
  {
    version: 'v1.14', date: '2026-10-26', title: 'Send email from your own address',
    items: [
      { text: 'Verify your company domain and create sender addresses so appointment reminders and follow-ups come from you. Only verified addresses can send.', where: 'Settings > Email', guide: 'follow-up-sequences' },
      { text: 'See your monthly email allowance, what is used and waiting, when it resets, and the delivery status of every message. Unsubscribes, bounces and complaints are respected automatically.', where: 'Settings > Email' },
      { text: 'A setup checklist on the dashboard ticks itself as you add your business details, first lead, team and follow-up, and Agentify sends a few helpful setup tips by email (you can switch them off).', where: 'Dashboard' },
    ],
  },
  {
    version: 'v1.13', date: '2026-10-26', title: 'Online payments for your customers',
    items: [
      { text: 'Connect your own Stripe, PayPal or Tap account so customers can pay installments online from their portal. Receipts are created automatically once the payment is confirmed. Start in test mode.', where: 'Settings > Payment Gateways' },
      { text: 'Bank accounts and wallets still work: customers pay, upload the slip, and your team confirms.', where: 'Settings > Payment Methods' },
    ],
  },
  {
    version: 'v1.12', date: '2026-10-26', title: "What's new in the Super Admin console",
    items: [
      { text: "The Super Admin console has the same What's new page and shows the current version.", audience: 'platform', where: "Super Admin console > Dashboard > What's new" },
    ],
  },
  {
    version: 'v1.11', date: '2026-10-26', title: "What's new page and version numbers",
    items: [
      { text: "A What's new page lists every update with its version number. The current version is shown at the bottom of the menu.", where: "Menu > What's new" },
    ],
  },
  {
    version: 'v1.10', date: '2026-10-26', title: 'Cleaner customer and vendor sign-in',
    items: [
      { text: 'The demo customer and vendor hints on the portal sign-in pages now appear only in demo workspaces.', where: 'Customer and vendor portal sign-in' },
    ],
  },
  {
    version: 'v1.9', date: '2026-10-26', title: 'Company-branded staff sign-in',
    items: [
      { text: "Your workspace sign-in page shows your own company name and logo, without Agentify marketing.", where: 'Workspace sign-in page' },
      { text: 'There is no staff door on your public website. Staff use a private link that you can change.', where: 'Settings > System Settings' },
    ],
  },
  {
    version: 'v1.8', date: '2026-10-26', title: 'Sign in menu on your website',
    items: [
      { text: 'Your website header and footer can show a Sign in menu for staff, customers and vendors. You can switch it on or off.', where: 'Website > Website Editor' },
    ],
  },
  {
    version: 'v1.7', date: '2026-10-26', title: 'Offline work stays with the right person',
    items: [
      { text: 'Actions saved while you are offline are now tied to your user and workspace, and are sent only when you are signed back in.', where: 'Works across the app' },
    ],
  },
  {
    version: 'v1.6', date: '2026-10-26', title: 'Field agent location sharing',
    items: [
      { text: 'Field agents can choose to share their location while working. Managers see a coverage view. It is off until an admin switches it on, and employees see a consent notice first.', where: 'My Space > My Location, Field Coverage', guide: 'field-location' },
    ],
  },
  {
    version: 'v1.5', date: '2026-10-26', title: 'Property visits',
    items: [
      { text: 'Check in and out of property visits, record the outcome, set follow-ups and get reminders.', where: 'Properties and the property page' },
    ],
  },
  {
    version: 'v1.4', date: '2026-10-26', title: 'Employee onboarding checklists',
    items: [
      { text: 'HR can build onboarding checklists for new employees and follow their progress. Employees see their own list.', where: 'HRM > Onboarding, My Space > My Onboarding' },
      { text: 'A working calendar lets each workspace choose its weekend.', where: 'Settings > System Settings' },
    ],
  },
  {
    version: 'v1.3', date: '2026-10-26', title: 'AI writer for property ads',
    items: [
      { text: 'Write a property title and description from the facts you entered. You review the text before it is used.', where: 'Properties > Add Property > Ad information' },
    ],
  },
  {
    version: 'v1.2', date: '2026-10-25', title: 'Sharper icons on your website',
    items: [
      { text: 'Website sections now use a clean, consistent icon set instead of emoji. You can pick icons in the website editor.', where: 'Website > Website Editor' },
    ],
  },
  {
    version: 'v1.1', date: '2026-10-25', title: 'New website themes',
    items: [
      { text: 'Two new website themes with sample pages: Horizon Luxury and Urban Living.', where: 'Website > Website Editor > Themes' },
    ],
  },
  {
    version: 'v1.0', date: '2026-10-24', title: 'Recordings filters and branded emails',
    items: [
      { text: 'Find call recordings by keyword (including the transcript), customer, host or agent, date, time of day, transcript state and minimum length.', where: 'Recordings' },
      { text: 'Emails from your workspace carry your own company details. Emails from Agentify carry the Agentify look.', where: 'Works across the app' },
    ],
  },
];

export const APP_VERSION = CHANGELOG[0].version;

/** Items a workspace user may see. Releases with none are dropped. */
export const tenantChangelog = (log = CHANGELOG) => log
  .map((r) => ({ ...r, items: r.items.filter((i) => i.audience !== 'platform') }))
  .filter((r) => r.items.length);
