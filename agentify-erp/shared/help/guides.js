// Step guides, FAQs and known limits for what each release added. One source for: What's new (Guide links), the
// console's Support knowledge base (training + customer support), and the Ask assistant's "how do I ..." answers.
// A changelog item points at a guide with `guide: 'key'`. `video` is the key of a training video (server/assets/training/manifest.json
// or the console's Training videos library). Write for customers: plain words, no mention of the console or platform admins
// in tenant guides (shared/test enforces this). `internal` lines are for support staff only and never reach a workspace.
import { CHANGELOG, tenantChangelog } from '../changelog.js';
import { SCREENS } from '../screens.generated.js';
import { SCREEN_NOTES } from '../screenNotes.js';

export const GUIDES = {
  'email-inbox': {
    title: 'Email contacts from your own domain and read their replies', since: 'v1.158', module: 'CRM',
    who: 'Everyone who works with leads and customers; admins who set up the addresses',
    keywords: ['email inbox', 'send email', 'email lead', 'company email', 'own domain', 'personal email address', 'reply to customer', 'email replies', 'sales@', 'gohighlevel email', 'signature', 'saved reply', 'snippet', 'canned response', 'send later', 'schedule email', 'unread email'],
    steps: [
      'An admin opens Settings > Email, adds your company domain (for example yourcompany.com), publishes the DNS records it shows at your domain provider and presses Check now until it says Verified.',
      'Still in Settings > Email, the admin adds addresses on that domain. Under "Used by" choose Whole team for a shared address such as sales@, or one person for their personal address such as ali@.',
      'Open a contact or lead and press Send email (on the Communication tab, or the envelope icon at the top of the contact). Choose the From address, write a subject and message and press Send email.',
      'The email goes out from your own address and appears on the contact\'s Communication tab and in Menu > Email > Inbox, with its delivery state (sending, sent, delivered, bounced).',
      'When the customer replies, the reply arrives in Email > Inbox under the same conversation and on the contact\'s timeline, and the person the conversation is assigned to gets a notification.',
      'Open the conversation, write your answer and press Send reply. Close a conversation when it is done; a new reply from the customer reopens it.',
      'Under the message: tick Add my signature (Create a signature the first time), pick Insert saved reply for text you type often, or tick Send later and choose a time. A scheduled email shows "Goes out ..." with a Cancel sending button until then.',
      'The envelope in the top bar opens the inbox and shows how many conversations have unread replies.',
    ],
    limits: [
      'One email to one person at a time from the inbox. To email many contacts at once use Email > Campaigns.',
      'Send later works up to 60 days ahead. A signature is plain text up to 1,000 characters.',
      'Each email counts toward your plan\'s monthly email allowance (operational email).',
      'A personal address can only be used by the person it belongs to. Sales agents see only conversations assigned to them or about their own leads.',
      'Replies come back into the app where your plan allows it. Until then they go to your own mailbox (the address you sent from, or its Reply-To), and the page says so.',
      'This sends and receives email inside the CRM; it is not a full mailbox like Gmail or Outlook. Keep those for the rest of your company mail.',
    ],
    faq: [
      { q: 'Do I have to move my company email to Agentify?', a: 'No. Your Gmail, Outlook or other mailbox keeps working. The DNS records only let Agentify send for your domain.' },
      { q: 'The Send email button is missing.', a: 'It shows when your plan includes workspace email and you can edit contacts. If the box says no address is available, ask an admin to add a shared address or your personal one in Settings > Email.' },
      { q: 'Can my team share standard answers?', a: 'Yes. Managers can tick Share with the whole team when saving a reply under Insert saved reply > Manage saved replies. Everyone else\'s saved replies are their own.' },
      { q: 'A reply says "sent from a different address".', a: 'Someone other than the contact answered (for example a family member or a colleague of the customer). Check before sharing private details.' },
    ],
    internal: ['services/emailConversations.js (tenant tables email_threads, email_messages in emailSchema.js). Sends via tenantEmail.enqueue category operational, ref_kind conversation, trackReplies. Replies: emailInbound.handleInbound -> onInbound -> receiveReply; needs console Tenant email > Reply domain (inbound_reply_domain) with Resend receiving on it, else replies go to the sender\'s Reply-To/From. email_senders.user_id = personal address (sendersForUser). API /api/email/compose, /send, /threads (plan feature tenant_email).'],
  },
  'email-campaigns': {
    title: 'Email campaigns, templates and reports', since: 'v1.159', module: 'CRM',
    who: 'Managers and admins who send newsletters, launches and offers to many contacts; everyone can see email reports for their own email',
    keywords: ['email campaign', 'bulk email', 'newsletter', 'email blast', 'mass email', 'broadcast', 'email template', 'drag and drop', 'email builder', 'a/b test', 'subject test', 'open rate', 'click rate', 'email report', 'unsubscribe', 'gohighlevel campaign', 'mailchimp'],
    steps: [
      'Open Menu > Email > Templates and press New template to design a reusable email: drag Heading, Text, Image, Button, Divider, Space or Property card blocks onto the email, reorder them by dragging (or the arrows), and edit each one on the right. The preview shows exactly what customers get, on desktop or phone.',
      'Open Menu > Email > Campaigns and press New campaign. Give it a name, choose the From address and write the subject. Tick Test two subject lines to send half the contacts subject A and half subject B.',
      'Under Who gets it, choose a smart list and/or filter by leads or customers, stage, lead source, tags and assigned person. The count shows how many can receive it and why others are skipped.',
      'Under Design, start from a template or build the email with blocks. Use {{first_name}} to greet each person by name.',
      'Under Review and send, press Send me a test, check it in your own mailbox, then press Send now or Schedule.',
      'Open the campaign to follow it: sent, delivered, opened, clicked, replied, bounced, spam reports and unsubscribes, plus which subject line did better. Stop it at any time; emails not yet sent are cancelled.',
      'Menu > Email > Email reports shows each team member\'s personal email (sent, opened, replies received) and every campaign side by side.',
    ],
    limits: [
      'Only contacts with recorded marketing consent receive campaigns. Unsubscribed, bounced and spam-reporting addresses are skipped automatically, now and later.',
      'Your business address (Settings > Receipts & Branding) and an unsubscribe link are added to every campaign; a campaign cannot be sent without the address.',
      'Up to 20,000 contacts per campaign. Every email counts toward your plan\'s marketing email allowance; a campaign pauses when the allowance runs out and can be resumed.',
      'A new sending domain warms up for 30 days: campaigns send 50 emails on day one, rising each day, and the rest go out automatically on the next days.',
      'Opens and clicks are counted only when switched on for your domain, and opens are estimates (some mail apps block pictures, others load them automatically).',
      'Sales agents cannot send campaigns or edit templates; they see email reports for their own email.',
    ],
    faq: [
      { q: 'Why are so many contacts skipped?', a: 'Most often there is no recorded marketing consent. Importing contacts never counts as consent. Record consent on the contact, or collect it through your website forms.' },
      { q: 'Where do replies to a campaign go?', a: 'Into Email > Inbox as a conversation with that contact, where your plan has reply capture; otherwise to the From address\'s mailbox.' },
      { q: 'The campaign says "Warming up the domain".', a: 'That is normal for a new domain. Sending slowly at first protects your reputation with Gmail, Outlook and Yahoo. Nothing needs doing; the rest goes out over the next days.' },
    ],
    internal: ['services/emailCampaigns.js (tables email_templates, email_campaigns, email_campaign_recipients in emailSchema.js), blocks renderer shared/emailBlocks.js. Runner runCampaigns() in the 60 s lead tick: materialise + shuffle recipients, A/B alternate, warm-up cap per domain (emailSenders.WARMUP_SCHEDULE) counted from email_queue marketing rows today, batch 300, enqueue marketing with List-Unsubscribe headers, idem camp:<id>:<contact>, ref_kind campaign, trackReplies. Opens/clicks need Resend webhook events email.opened/email.clicked (operator: press Register webhook again) and per-domain open_tracking/click_tracking (PATCH /domains/:id). Campaign replies become inbox threads (receiveReply ref_kind campaign).'],
  },
  'email-deliverability': {
    title: 'Email deliverability: tracking, warm-up and the domain check', since: 'v1.159', module: 'Settings',
    who: 'Admins who manage Settings > Email',
    keywords: ['deliverability', 'spam', 'junk', 'dmarc', 'spf', 'dkim', 'warm up', 'warmup', 'bounce rate', 'spam complaints', 'open tracking', 'click tracking', 'email health', 'inbox placement'],
    steps: [
      'Open Settings > Email. Under each verified domain, tick Count opens and Count link clicks to see opens and clicks in campaign reports and on sent emails.',
      'Leave Warm up campaigns ticked for a new domain. For 30 days campaigns send in growing daily portions (50 on day one up to 10,000 a day), which keeps your mail out of spam folders.',
      'Press Check deliverability. It checks the domain records, your SPF and DMARC records, whether your domain can receive mail, and your bounce and spam complaint rates over 30 days.',
      'Anything marked Fix this or Check comes with "What to do", such as the exact DMARC record to add at your domain provider.',
      'Bounced addresses and spam complaints are blocked automatically and listed under Do-not-email list.',
    ],
    limits: ['The check only reads; it never changes your DNS.', 'Gmail and Yahoo expect a DMARC record and a spam complaint rate under 0.3%; the check warns from 0.1%.', 'Some strict spam filters dislike rewritten links; switch off click counting if campaigns land in spam.'],
    faq: [
      { q: 'My campaigns go to spam. What first?', a: 'Run Check deliverability and fix anything red, add a DMARC record if missing, only email people who agreed, and keep warm-up on for a new domain.' },
      { q: 'Does counting opens slow down my email?', a: 'No. It adds a tiny invisible picture to each email; nothing else changes.' },
    ],
    internal: ['services/emailDeliverability.js checkDomainHealth (DNS via node:dns, injectable with setDnsResolver), sendingRates from email_queue (committed, 30 d). Options PUT /api/email/domains/:id/options -> emailSenders.setDomainOptions -> provider.updateDomain (Resend PATCH /domains/:id open_tracking/click_tracking).'],
  },
  'payment-method-accounts': {
    title: 'Payment methods and the Paid from / Deposit to accounts', since: 'v1.173', module: 'Settings',
    who: 'Admins who set up payment methods, and finance staff who pay vouchers or record receipts.',
    keywords: ['paid from', 'deposit to', 'pay from', 'payment method', 'bank account', 'bank not showing', 'account missing', 'meezan', 'hbl', 'wallet', 'easypaisa', 'jazzcash', 'chart of accounts', 'treasury', 'add to the books'],
    steps: [
      'Open Settings > Payment methods and press Add payment method (or Edit on an existing one).',
      'Choose the type Bank, Wallet or Online and fill in the account details your customers see under How to pay.',
      'Under Account in the books choose Create an account with this name, or Use existing to tie it to an account you already have (for example Main Bank Account).',
      'Save. The account now shows under Paid from and Deposit to on expense vouchers, vendor payments, receipts, payouts and Token & Bayana.',
      'Methods added before v1.173 are listed at the top of the page: press Add to the books to give them all their accounts in one go.',
    ],
    limits: [
      'Cash, Cheque and Other methods are not bank accounts, so they do not get their own account. Cash payments use your cash accounts (Company Cash Till, Petty Cash).',
      'Renaming a method also renames the account it created. An account you linked with Use existing keeps its own name.',
      'Paid from lists only active cash, bank and online accounts. Deactivated accounts under Accounting > Chart of accounts do not show.',
    ],
    faq: [
      { q: 'Why did my bank not show under Paid from before?', a: 'Payment methods were only the details shown to customers. Paid from lists the accounts in your books. Since v1.173 each bank or wallet method has its own account in the books.' },
      { q: 'Will this change my balances?', a: 'No. New accounts start at zero. Set an opening balance under Accounting > Chart of accounts if money was already in that bank.' },
    ],
    internal: ['v1.173 services/paymentMethodAccounts.js. lookups(type=payment_method).meta.account_id links to accounts.id; meta.account_auto=1 when the method created it (rename follows). New accounts go under 1200 Bank, codes 1240..1290 then any free 12xx; kind Bank -> subtype bank, Wallet/Online -> online. An active cash/bank account with the same name is reused. Body field account_choice on POST/PUT /api/settings/lookups: new | <account id> | none. GET /api/settings/payment-methods/unlinked, POST /api/settings/payment-methods/link-accounts (settings:edit). Paid from lists come from meta.accounts filtered by subtype cash/bank/custody/online; staff without accounting/payments/vendors view get an empty list.'],
  },
  agreements: {
    title: 'Tenancy agreements and agreements to sell (with e-stamp, witnesses and deadlines)', since: 'v1.178', module: 'Rentals',
    who: 'Agencies that write a rent agreement (kraya nama) for a lease or an agreement to sell (iqrar nama / bayana agreement) for a Token & Bayana deal. Rent agreements follow Rentals permissions; sale agreements follow the deal (agents on their own deals).',
    keywords: ['agreement', 'agreements', 'agreement tab', 'agreements page', 'rent agreement', 'tenancy agreement', 'kraya nama', 'kiraya nama', 'iqrar nama', 'agreement to sell', 'bayana agreement', 'sale agreement', 'e-stamp', 'estamp', 'stamp paper', 'psid', 'witness', 'witnesses', 'urdu agreement', 'police registration', 'notice period', 'transfer deadline', 'double bayana', 'forfeit', 'seller assurances', 'signed copy'],
    steps: [
      'To find an agreement, open Agreements in the menu (Customers > Agreements or Rentals > Agreements): every agreement is listed with its parties, property and status; press one to open it.',
      'For a new rent agreement open the lease (Rentals > Leases & tenants) and go to the Agreement tab. For a sale open the deal (Customers > Token & Bayana).',
      'Press Prepare agreement. Everything is filled from the records: owner and tenant (or seller and buyer) with father name, CNIC and address, rent and due days, term, yearly increase, deposit and notice; or price, bayana, balance, deadline and penalties. Correct any wording on the form.',
      'Enter the e-stamp number, PSID, value, issue date and valid-until date, and the two witnesses (name, S/O, CNIC, address). Add any extra clause, one per line.',
      'Choose English, Urdu or both, and Our letterhead or E-stamp paper (the top of page 1 is left blank for the stamp). Press Prepare agreement, then download the PDF and print it.',
      'After both parties and the witnesses sign and put their thumbs, press Upload signed copy. The scan is filed in Documents and the agreement shows Signed and can no longer be edited.',
      'If the agreement was already made and signed on government e-stamp paper (for example by a deed writer), press File existing agreement instead: upload the scan and enter the date and e-stamp number. It is filed in Documents and shown as signed.',
      'On a deal, set Deadline and penalties: balance and transfer date, buyer backs out (bayana forfeited or refunded), seller refuses (pays double, or another multiple), who pays the transfer fee and taxes, and the seller\'s title document. Tick the seller\'s assurances as you check them.',
      'On a lease, set the notice period and the police registration status (pending, submitted, registered) with the police station and receipt number.',
    ],
    limits: [
      'Reminders go to the agent and to staff who can see payments: 7, 3 and 1 days before the deal deadline, on the day, then 1, 3, 7, 14 and 30 days after while it is open; 3 and 1 days before an unsigned agreement\'s e-stamp lapses; 3, 10 and 30 days after a lease starts while police registration is pending.',
      'A signed agreement cannot be edited. Cancel it with a reason and prepare a new one (for example on renewal).',
      'Urdu agreements and police registration are for Pakistan workspaces; other countries get the English agreement with their own ID name and a stamp duty / registration reference.',
      'The agreement is a standard template. Have a lawyer check unusual deals.',
    ],
    faq: [
      { q: 'If I change the rent or the tenant\'s CNIC later, does the agreement change?', a: 'No. Each agreement keeps the text it was prepared with. Edit the draft, or cancel a signed one and prepare a new one.' },
      { q: 'The seller backed out. What do I record?', a: 'Press Refund / cancel on the deal and choose The seller under Who backed out. Refund the buyer what you hold; the deal then shows what the seller still owes the buyer under the double-bayana clause.' },
      { q: 'Where is the signed copy?', a: 'In the lease\'s or deal\'s Documents, under Tenancy agreement (signed) or Agreement to sell (signed), and linked from the agreement row.' },
    ],
    internal: ['v1.178 services/agreements.js, routes/agreements.js (/api/agreements?lease_id|deal_id, POST, PUT /:id, GET /:id/pdf?lang=en|ur|both, POST /:id/signed {document_id}, POST /:id/cancel). Table agreements (data JSON snapshot, estamp_no, estamp_valid_until, status draft|signed|cancelled, numbers TA-/AS-). Leases: notice_months, police_status/police_station/police_ref/police_date. Deals: balance_due_date, buyer_default, seller_default_multiple, costs_by, title_reference, assurances JSON {checked, by, at}, default_by (set on cancel). PUT /api/deals/:id/terms. Ticks runDealDeadlineTick + runAgreementTick run with the 30-minute rent job; alerts dedupe per day. Documents entity_type deal added (sales permission).'],
  },
  'brokerage-deals': {
    title: 'Token, bayana and paying the seller (deals where you are the middleman)', since: 'v1.171', module: 'Sales',
    who: 'Agencies selling a property that belongs to an owner (seller). Agents record the token and confirm bayana on their own leads; finance staff refund, pay the seller and reverse entries; staff who can create sales close the deal.',
    keywords: ['token', 'bayana', 'biyana', 'earnest money', 'refundable token', 'reserve', 'seller', 'owner', 'seller payout', 'pay seller', 'brokerage', 'middleman', 'commission', 'gross payable', 'cda charges', 'transfer fee', 'government fee', 'documentation charges', 'paid directly to seller', 'deduction', 'forfeit'],
    steps: [
      'Open Menu > Customers > Token & Bayana and press Receive token. Pick the buyer, the property and, if you know them, the seller (owner). Enter the token amount and where it was deposited.',
      'The property is now reserved for the buyer. The token sits in your bank or cash but is held for the client: it is not your income.',
      'If the client backs off, press Refund / cancel. Split what is held into a refund to the buyer, a deduction you keep, and (after bayana) a part passed to the seller. The three must add up to what is held.',
      'When the client confirms, press Confirm bayana. The token becomes part of the bayana, and you can record extra bayana money at the same time.',
      'Press Close sale. Enter the total value of the property, the agent commission from the buyer and/or from the seller, and any other charges. For each charge choose We pay it on (CDA, transfer, government) or We keep it (documentation). The gross payable is worked out for you; the token and bayana count towards it.',
      'Record the buyer\'s further payments with Record buyer payment. Press Pay seller to pay the owner from your account: your commission and charges are kept back first.',
      'If the buyer paid the seller directly, press Buyer paid seller directly. Nothing moves through your accounts; it clears what the buyer owes and what the seller is owed.',
      'Press Pay a charge on when you pay CDA, transfer or government fees to the authority.',
    ],
    limits: [
      'Only your commission and the charges you keep are income. The token, bayana and seller\'s money are always shown as money held, not income.',
      'You cannot pay the seller more than they are owed, or before your commission and charges are covered by what the buyer has paid you.',
      'The agent\'s own commission on these sales is worked out on the agency\'s commission, not on the full property price.',
      'Your normal sales of your own property (Sales & Bookings) work as before.',
    ],
    faq: [
      { q: 'Is the token my income?', a: 'No. Until the sale closes the token and bayana are client money held in your account. If the client backs off, only the deduction you keep becomes income.' },
      { q: 'How do I undo a mistake?', a: 'Press Reverse next to a token, bayana, seller payment or charge payment. A cancelled deal can be reopened. A closed sale can be undone by voiding its Token & bayana applied receipt and cancelling the sale; the deal goes back to bayana with the money held.' },
      { q: 'Can the seller be paid straight by the buyer?', a: 'Yes. Use Buyer paid seller directly. Your account only receives your commission and charges.' },
    ],
    internal: ['v1.171 services/deals.js, routes/deals.js (/api/deals), tables deals + deal_entries, sales.deal_id/brokerage/property_value/commission_buyer/commission_seller/charges_total. Accounts (added on first use): 2680 Client Deposits (token & bayana), 2690 Seller Payable, 2695 Charges Collected for Authorities, 4700 Brokerage Commission Income, 4710 Deal Service Charges Income, 4510 Cancellation Deduction Income. Token/bayana: Dr bank / Cr 2680. Close: Dr 1300 gross / Cr 2690 (value - seller commission), 4700, 2695, 4710; held deposits applied by a receipt from account 2680. Direct to seller: receipt from 2690 (Dr 2690 / Cr 1300). Payout: Dr 2690 / Cr bank, capped at min(seller balance, cash in - commission - charges - payouts). Cancel: Dr 2680 / Cr bank refund, 4510 kept, 2690 to seller. Setting brokerage_commission_base (commission | price, default commission) sets the staff commission base.'],
  },
  'change-sale-seller': {
    title: 'Give a lead or a closed sale to another seller (or to yourself)', since: 'v1.175', module: 'Sales',
    who: 'Sales managers, admins and the workspace owner (anyone who can edit sales and approve commissions). Sales agents cannot move sales or leads.',
    keywords: ['assign lead', 'reassign lead', 'assign myself', 'take lead', 'change agent', 'change seller', 'sold by', 'closed by', 'credit sale', 'move commission', 'sales manager', 'wrong agent'],
    steps: [
      'Lead that is not sold yet: open the lead (CRM > Leads), press Edit and change Sales agent to yourself or another agent. To move many leads, tick them in the list and use Assign.',
      'Sale that is already closed: open it under Customers > Sales & Bookings and press Change seller.',
      'Pick the new seller (pick yourself, marked (me), to take the sale) and write the reason.',
      'Leave Also make them the sales agent on the customer ticked to move the lead too.',
      'Press Change seller. The old commission is cancelled and a new pending commission is made for the new seller at their own rate.',
      'Another approver (or the workspace owner) approves the new commission on Menu > Commissions as usual.',
    ],
    limits: [
      'A commission that has already been paid, even in part, is not moved. The workspace owner can delete that commission first (this reverses the payment) and then change the seller.',
      'An approved commission is cancelled and its accounting entry reversed before the new one is made.',
      'The new seller must be in a role allowed under Settings > Commission Rules > Who earns commission.',
      'Changing Sales agent on the lead alone does not move a sale that is already made; use Change seller on the sale.',
      'Nobody can approve their own commission, except the workspace owner.',
    ],
    faq: [
      { q: 'How does the sales manager assign a lead to himself?', a: 'Open the lead, press Edit and choose your own name under Sales agent. If the lead is already sold, open the sale and press Change seller, choose your name and give a reason.' },
      { q: 'The lead was closed by an agent but the manager closed the deal. Who gets the commission?', a: 'Whoever is the seller on the sale. Use Change seller on the sale: the agent\'s unpaid commission is cancelled and a new one is made for the manager.' },
      { q: 'Who can see that the seller was changed?', a: 'Both sellers get a notification, and the change, reason and who made it are in the lead history and the audit log.' },
    ],
    internal: ['v1.175 POST /api/sales/:id/agent {agent_id, reason, move_lead} -> changeSaleAgent (services/sales.js). Route needs sales:edit; service also needs commissions:approve and not own_scope. Refused: cancelled sale, same seller, inactive/portal user, role not in commission_seller_roles, active commission with paid_amount > 0. Active commission cancelled via cancelCommission (approved -> reversal journal) and generateCommission re-run for the new seller (sellerRate/pickRule). deals.agent_id follows when sale.deal_id. contacts.agent_id moved unless move_lead=false (activity + recordAssignment). audit "Changed sale seller".'],
  },
  'commission-earners': {
    title: 'Let any staff member earn commission on a sale', since: 'v1.168', module: 'Commissions',
    who: 'Workspaces where managers, finance staff, admins or the owner also sell. Only the workspace owner can change the settings; anyone who can view settings can see them.',
    keywords: ['commission', 'seller', 'sold by', 'sales manager', 'finance manager', 'admin', 'super admin', 'staff sales', 'personal rate', 'role rate', 'who earns commission', 'credit sale'],
    steps: [
      'Open Menu > Settings > Commission Rules and scroll to Who earns commission.',
      'Switch on All staff can be credited with sales, or tick only the roles that sell (for example Sales Agent, Sales Manager, Finance Manager, Admin).',
      'Optional: enter a Role rate % for a whole role, for example 1% for every Finance Manager.',
      'Optional: under Personal rates, enter a % for one person. A personal rate beats the role rate.',
      'Press Save. On a new sale, the Sold by list now shows everyone you allowed, and the commission uses their rate.',
      'Approve and pay the commission as usual on Menu > Commissions or through the payslip.',
    ],
    limits: [
      'Leave a rate empty to use your commission rules and the default %. A personal or role rate applies to every sale by that person, whatever the project.',
      'Rates only apply to new sales. Commissions already generated keep their amount.',
      'Nobody can approve their own commission, except the workspace owner.',
      'One sale has one seller. Splitting a sale between two sellers is not available yet.',
    ],
    faq: [
      { q: 'Our sales manager is not in the Sold by list.', a: 'Ask the workspace owner to tick the Sales Manager role (or switch on All staff) under Settings > Commission Rules > Who earns commission.' },
      { q: 'Which rate is used?', a: 'First the person\'s own rate, then their role\'s rate, then the most specific commission rule (property, project, property type), then the default % in System settings.' },
      { q: 'Why is my own commission refused?', a: 'To keep payouts honest, someone else with approval rights, or the workspace owner, must sign off a commission you earned.' },
    ],
    internal: ['v1.168 settings rows commission_seller_roles (\'*\' or JSON role names; unset = Sales Agent only), commission_role_rates (JSON {role: pct}), commission_person_rates (JSON {userId: pct}). GET/PUT /api/commission-settings (PUT Super Admin only, saveCommissionSettings). generateCommission uses sellerRate() before pickRule; rate_type person|role. createSale refuses an explicit agent_id whose role is not allowed unless it is the contact\'s own agent. approveCommission refuses agent_id === req.user.id unless Super Admin. /meta returns commission_sellers; client lookups.sellers. /api/agents lists allowed roles plus anyone with sales or commissions. Rates hidden from own_scope users in /meta.'],
  },
  'partner-certificate': {
    title: 'Agentify Partner Network certificate and badges', since: 'v1.134', module: 'Plan & billing',
    who: 'Paying workspaces; the owner or a staff member who can edit settings gets the certificate, anyone who can view settings can download it',
    keywords: ['certificate', 'partner', 'registered partner', 'badge', 'seal', 'frame', 'social media', 'logo', 'verify', 'qr', 'authorization', 'authorisation', 'agentify partner', 'tier', 'gold partner', 'silver partner', 'platinum partner', 'diamond partner', 'verified partner'],
    steps: [
      'Open Menu > Plan & billing and find the Partner certificate and badges card.',
      'Choose Get my certificate. It is ready straight away once your first payment is confirmed.',
      'Choose Download certificate to get a print-ready A4 landscape PDF. Print it on good paper and frame it for your office.',
      'Pick a style (Midnight, which matches the certificate, or white), then download a badge as PNG for Facebook, Instagram, WhatsApp status or LinkedIn. Use the story size for portrait posts, the wide size for covers and link previews, and the round seal for your website.',
      'To put the live seal on your website, open "Add the live seal to your website", copy the code and paste it where you want the seal. It turns grey on its own if your subscription ends.',
      'Anyone can scan the QR code, or type the verification code at the check page, to see that the certificate is genuine and still active.',
      'Your partner tier (Verified, Silver, Gold, Platinum or Diamond) is shown on the card. It comes from your plan, and the certificate, badges, website seal and check page change on their own when you change plan.',
    ],
    limits: [
      'Only paying workspaces qualify. Free trials, free websites and ended subscriptions do not, and downloads pause while the subscription is not active.',
      'The certificate recognises a commercial partnership with Agentify ERP. It is not a government licence, regulatory registration or professional accreditation, and should not be described as one.',
      'The public check page shows only the company name, location, partner tier, certificate number and the date the membership began. It never shows your plan name, price, owner or customers.',
      'Tiers by plan: Agent Plus and Agency Starter are Verified Partner, Agency Growth is Silver, Agency Pro is Gold, Developer is Platinum and Enterprise is Diamond. A badge you already downloaded keeps the tier it had; download it again after changing plan.',
      'The company name is printed as it is in your workspace. Ask support to correct the wording. Names in non-Latin scripts may not print correctly.',
    ],
    faq: [
      { q: 'What happens if I stop paying?', a: 'The certificate stops being in force: the check page says so, the seal on your website turns grey and downloads pause. Renew and it is valid again with the same number.' },
      { q: 'Can someone fake my certificate?', a: 'Each certificate has a random verification code that only exists for real partners. A copied or edited paper certificate with a wrong code shows "No matching certificate" on the check page.' },
      { q: 'How do I become a Gold Partner?', a: 'Gold starts at the Agency Pro plan. Change your plan in Plan & billing; your tier, certificate and seal update as soon as the payment is confirmed. The card shows which plan reaches the next tier.' },
      { q: 'I do not see the Get my certificate button.', a: 'You may still be on a trial, or only the owner or an administrator can claim it. If your plan is paid and you cannot see it, contact support.' },
    ],
    internal: ['Table partner_certificates in platform.db: cert_no AGP-YYYY-NNNNN, 8-character code (no 0/O/1/I/L), status issued|revoked, scans counter. Valid = status issued AND billingState not locked and paid (active, past_due in grace, or cancelled but paid up). Public API: GET /api/verify/partner/:code and /:code/badge.svg (allowed on the main domain). Console: Customers > Workspaces > Partner certificates; self-serve switch in platform_settings partner_cert_self_serve.', 'Tiers (v1.143): shared/partnerTiers.js. Tier = plans.partner_tier if set (tier id or none), else DEFAULT_PLAN_TIERS by plan id, else home-currency monthly price bands (<10k Verified, <15k Silver, <30k Gold, <80k Platinum, else Diamond). Set per plan in Console > Billing & Payments > Plans > edit > Partner tier. Only while the certificate is in force.'],
  },
  'edit-website-with-ai': {
    title: 'Edit your website with AI', since: 'v1.127', module: 'Website',
    who: 'Staff who can edit the website (owner, admins, website editors)',
    keywords: ['website', 'ai', 'edit with ai', 'redesign', 'logo', 'favicon', 'team photos', 'colours', 'colors', 'hero', 'website ai', 'create picture', 'ai picture', 'website assistant'],
    steps: [
      'Open Website, then choose Edit with AI in the Design menu. Open the page you want to change first.',
      'Optional: choose Your pictures, upload your logo, favicon or team photos, and tick the ones the AI should look at (up to 4 at a time).',
      'Type what you want, for example "use my logo and its colours" or "put these team photos on the team block". Choose Quick edit for small changes or Full redesign to restructure the page and the look.',
      'Tick Let it create new pictures only if you want the AI to make new pictures, such as a hero photo. They are saved in your image library.',
      'Press Suggest changes. Read the list of changes, then press Preview to see them on the page.',
      'Press Apply to my draft, check the page, press Save draft, then Publish when you are happy. Undo the last AI change at any time before you publish.',
    ],
    limits: [
      'The AI changes only your own website, using the normal blocks and your own pictures. Your visitors see nothing until you publish.',
      'It does not invent facts. Numbers, team names, phone numbers and partner names are used only if you typed them or they are already on the site, and it never writes testimonials.',
      'A quick edit uses 1 AI credit, a full redesign 3, and each new picture 3 credits. Where your plan has no credits, or they are used up, the panel says so.',
      'Pictures you tick are sent to the AI service for that request only. Do not tick pictures with private customer data.',
      'It edits the page that is open plus the site look. To change another page, open it and ask again.',
    ],
    faq: [
      { q: 'The AI kept my old colour.', a: 'Main and dark colours must stay readable under white text. If the suggested colour was too light, the AI keeps the old one and tells you.' },
      { q: 'How do I set my favicon by hand?', a: 'Open Design > Identity and choose a picture under Favicon. A small square picture works best.' },
      { q: 'I applied a change I do not like.', a: 'Press Undo the last AI change in the Edit with AI panel, or choose Discard unpublished changes in Publish and history.' },
    ],
    internal: ['POST /api/site-admin/ai-edit (services/siteAiEdit.js): Claude via services/anthropicGateway.js (platform key anthropic_api_key, models claude-sonnet-5-5 edit / claude-opus-5-5 redesign), gated by aiGate (feature website_ai), ledger provider anthropic. Output is cleaned: known blocks only, internal links, own-library pictures (asset:ID, gen:key), facts must appear in the owner message or site, contrast check on primary/dark. Pictures: POST /api/site-admin/ai-edit/picture (Gemini, feature creative_post, 3 credits, free backup via FreeLLMAPI). Favicon: config brand.favicon, applied in client/src/site/siteCore.jsx useTitle.'],
  },
  'book-training': {
    title: 'Book training, a demo or support with the Agentify team (online sessions are free)', since: 'v1.181', module: 'Help & Support',
    who: 'Workspace owners and admins (people who can change settings); everyone else can see the bookings',
    keywords: ['book training', 'training session', 'book a demo', 'demo', 'onsite visit', 'visit our office', 'online training', 'trainer', 'support session', 'setup help', 'payment proof', 'screenshot', 'transaction id', 'booking', 'reschedule', 'free visit', 'complimentary visit', 'free training', 'free online training', 'google meet'],
    steps: [
      'Open Menu > Book training (or ask Ask to "book a training").',
      'Choose Online (Google Meet, free) or At your office. The onsite price is for your own city; if your city is not known yet, choose it once and it is kept.',
      'Choose what it is for, enter a mobile number for WhatsApp and an email, then pick one of the free times.',
      'Online session: press Book free session. There is no invoice and nothing to pay; the team confirms the time and sends the Google Meet link by email and WhatsApp.',
      'Onsite visit: press Book now and get the invoice. The time is held for 24 hours and the invoice appears under Plan & billing > Invoices from Agentify. Pay to the bank account shown on the booking (bank transfer or Raast), then choose how you paid, enter the transaction ID, attach the screenshot and press Send payment proof.',
      'When the team has confirmed it you get the confirmation by email and WhatsApp (for a paid visit the invoice shows Paid). Press Add to calendar or Google Calendar on the booking to put it in your own calendar.',
    ],
    limits: [
      'Online sessions are free. For an onsite visit, without proof within 24 hours the time is released and the invoice is cancelled.',
      'Onsite visits need two days notice and are offered in the cities listed on the page (offices in Pakistan).',
      'A confirmed booking can be moved once, free, up to a day before it starts; after that, or to cancel a paid booking, raise a ticket in Help & Support.',
      'Pro plans (Agency Pro and above) get the first onsite visit free; it still needs the team to confirm the time.',
      'Free online sessions can be booked by every workspace; times are in Pakistan time. Onsite visits are for workspaces billed in Pakistani rupees.',
    ],
    faq: [
      { q: 'Why can I not pick the time I want?', a: 'Only times nobody else has booked or held are shown. Onsite visits also keep travel time free before and after. Try another day or Later dates.' },
      { q: 'My payment was sent back.', a: 'The note on the booking says why. Upload a clear screenshot with the transaction ID again; the time is kept for a few more hours.' },
      { q: 'The onsite price is for the wrong city.', a: 'Raise a ticket in Help & Support and the team will correct your city.' },
    ],
    internal: ['Console > Billing > Bookings (billing.view to see, billing.manage to approve/send back/cancel/done, billing.configure for settings). services/serviceBookings.js; table service_bookings in platform.db; invoices via services/serviceInvoices.js (one priced line, covers as bullets). Settings key service_booking_settings: online_free (default true since v1.188: online bookings make no invoice, price 0, status review straight away, client can cancel, no send-back; held online bookings from before are switched to free and their unpaid invoice cancelled), prices (online when not free + per city), days/hours, travel, notice, hold 24 h, send-back hold 12 h, capacity, closed dates, meeting link, team email, Botlinkd WhatsApp template (5 values: name, workspace, service, date and time, status) using the platform Botlinkd keys; without a template the console opens a wa.me message. City: tenants.service_city, else read from the business address, else picked once by the client. Free onsite: Gold partner tier and up, paying, tenants.free_onsite_used_at (One World seeded as used). Console Calendar tab = week grid (team tz, travel shaded); .ics per booking at /api/billing/bookings/:id/ics and console /bookings/:id/ics; Google Calendar link in confirmation email. Timer every 5 min: lapses holds, reminders 24 h and 1 h, marks sessions done a day after and asks for feedback.'],
  },
  'agentify-invoices': {
    title: 'Invoices from Agentify for services, and sending feedback on training', since: 'v1.180', module: 'Settings',
    who: 'Workspace owners and admins who can open Plan & billing',
    keywords: ['invoice', 'agentify invoice', 'service invoice', 'training invoice', 'setup fee', 'account setup', 'customisation', 'deployment support', 'customer care', 'personalised support', 'onsite training', 'what was i charged', 'charged for', 'bill from agentify', 'feedback', 'rate training', 'how did we do', 'suggestions'],
    steps: [
      'Open Settings > Plan & billing.',
      'Under "Invoices from Agentify" each invoice shows its date, number, the services on it (subscription, account setup, deployment support, customer care, personalised support, training, customisation or other), the amount and whether it is paid.',
      'Press PDF to download the invoice. An unpaid invoice shows the bank details; quote the invoice number as the payment reference and send the receipt to the address on the invoice.',
      'When the Agentify team asks how a training or service went, a blue note appears at the top of your pages. Press Share feedback.',
      'Under "How did we do?" choose 1 to 5 stars, write how it went and any suggestions, and press Send feedback.',
      'The statement of account (CSV or PDF) on the same page includes these invoices and their payments.',
    ],
    limits: [
      'Invoices are issued by the Agentify team; a workspace cannot create, change or delete them.',
      'A cancelled invoice stays on the list marked Cancelled and is not counted as money owed.',
      'Feedback can be sent once per request.',
    ],
    faq: [
      { q: 'I was charged for something I do not recognise.', a: 'Open the invoice PDF to see each line, then open Help & Support and quote the invoice number.' },
      { q: 'I paid but the invoice still says Unpaid.', a: 'The team marks it paid once the transfer is confirmed. Send the receipt with the invoice number to the email on the invoice.' },
    ],
    internal: ['Console > Billing > Client invoices (billing.manage to issue; billing.configure for company/bank details). Charges can be logged as unbilled and invoiced later; cancelling an invoice returns its charges to unbilled. Tables service_invoices (frozen lines JSON), service_charges, service_feedback in platform.db; services/serviceInvoices.js. Number PREFIX-YYYY-MMNN, editable. Ledger skips a service invoice whose number equals the reference of an existing recorded subscription payment (no double counting). Feedback answers: Console > Leads & reviews > Client feedback. No email is sent when invoicing.'],
  },
  'recurring-bills': {
    title: 'Recurring bills and due reminders (internet, utilities, SIM packages, salaries)', since: 'v1.174', module: 'Accounting',
    who: 'Owners, admins and accounts staff who pay the office bills; anyone picked to get the reminders',
    keywords: ['recurring bill', 'recurring expense', 'bill reminder', 'due reminder', 'payable', 'internet bill', 'electricity bill', 'utility', 'utilities', 'sim package', 'mobile package', 'groceries', 'salary day', 'salaries due', 'monthly expense', 'due date', 'standing bill', 'subscription'],
    steps: [
      'Open Accounting > Recurring Bills and press Add bill.',
      'Choose "A bill or expense" (internet, electricity, SIM packages, groceries, rent you pay) or "Salaries (from Payroll)".',
      'Type the name, who you pay and the amount. For bills that change every month, like electricity, tick "Amount changes every time".',
      'Pick how often (every month, every few months, every 3 months, every year or every week) and the day it is due, for example the 1st, the 5th or the last day of the month. Set when it starts and, if it stops, an end date or a number of times.',
      'Choose how many days before to be reminded and who gets the reminders: everyone who can see expenses, or people you pick by name. Reminders come in the bell, on the phone app, and by e-mail where e-mail notifications are on; again on the due date and then once a week while unpaid.',
      'Optionally turn on "Make a draft voucher when it comes due" and pick the expense account: a draft expense voucher is ready for you each time.',
      'When you pay, open the Coming up tab and press Pay. Enter the amount and the cash or bank account; the expense voucher is approved and paid in one step. Already entered it by hand? Choose "Already entered as a voucher" and type its number.',
      'For salaries, pay as usual in HRM > Salary (Payroll). The reminder ticks itself off once every payslip for that month is paid, or press Mark done.',
    ],
    limits: [
      'Paying needs the right to approve expenses. Adding and editing bills needs the right to create or edit in Accounting.',
      'Due dates before the day you add a bill are not created, so you are not reminded about old months.',
      'A bill that already has payments cannot be deleted; press Stop to end its reminders and keep its history.',
      'Reminders go to staff in the app, push and e-mail. WhatsApp reminders for bills are not available yet.',
      'The Salaries amount is an estimate from the monthly salary of active employees; Payroll books the real figures.',
    ],
    faq: [
      { q: 'The bill was waived or paid in advance this month.', a: 'In Coming up press Skip on that date and give a reason. Later dates are not affected.' },
      { q: 'The due day is 31 but the month has 30 days.', a: 'It falls on the last day of that month. You can also pick "Last day of the month".' },
      { q: 'I paid it from Expense Vouchers instead.', a: 'Press Pay on the due and choose "Already entered as a voucher", then type the voucher number. If the draft voucher made for the bill was paid, the due is marked paid by itself.' },
    ],
    internal: ['Tables recurring_bills + recurring_bill_dues (server/src/billSchema.js), service services/recurringBills.js (occurrences, runBillTick in the 30-minute tenant-jobs tick, payDue via createVoucher/submit/approve/payVoucher). Routes /api/accounting/bills*. Notifications type bill/overdue with dedupe bill-<dueId>-soon|today|late-<week>. Due rows are only created from max(start_date, created_at date) up to today+remind_days. Salaries kind: period = previous or same month; auto-done when every payroll row for that period is paid.'],
  },
  'office-hours': {
    title: 'Office hours, shifts and each employee’s working hours', since: 'v1.183', module: 'HRM',
    who: 'HR, owners and admins who mark attendance and run payroll; every employee sees their own hours in My attendance',
    keywords: ['office hours', 'office timing', 'timings', 'working hours', 'operational time', 'operating hours', 'shift', 'shifts', 'duty roster', 'roster', 'night shift', 'break', 'lunch break', 'grace', 'late', 'late coming', 'half day', 'leaving early', 'overtime', 'weekly off', 'weekend', 'off day', 'deduction', 'late deduction', 'absent deduction', 'employee hours', 'own hours', 'timing change'],
    steps: [
      'Open HRM > Office Hours & Shifts. On the Office hours tab tick the working days, set the start and end time, the break, how many minutes late still count as on time (grace), the early leave grace and, if you use it, after how many minutes late a day counts as a half day. Press Save office hours.',
      'For teams that work other times, open the Shifts tab and press Add shift: give it a name such as Morning, Evening or Night, its days and hours. A night shift simply ends before it starts, for example 22:00 to 06:00.',
      'Open the Employee hours tab. Press Change next to a person, or tick several people and press Set hours for selected, then choose Office hours, a shift, or Own hours for someone with personal timings.',
      'You can also change one person’s hours from their profile: HRM > Employees > open the employee > Working hours > Change.',
      'Mark attendance as usual in HRM > Attendance. Late, early leave, half day and overtime are worked out from each person’s own hours, and Mark everyone present uses each person’s start and end time and skips their weekly off day.',
      'Days off taken and the attendance percentage count only each person’s own working days, without holidays.',
      'To deduct salary for absence or late coming, open the Late & absent rules tab: tick Deduct absent days, set how many late arrivals make one day (for example 3) and the day rate. Generate payroll in HRM > Salary adds the deduction to each draft payslip with a note.',
    ],
    limits: [
      'Changing office hours, shifts or an employee’s hours needs the right to approve in HRM; giving people hours needs the right to edit in HRM.',
      'New hours apply from the next attendance you mark. Days already marked keep the hours they were judged against.',
      'Payroll deductions are off until you switch them on, apply only when you generate payroll, and never count days that were not marked. Draft payslips can still be edited.',
      'Overtime is shown in minutes on Attendance; it is not paid automatically. Add it to the payslip as an allowance if you pay it.',
      'A shift that employees are on cannot be deleted; move them first or switch the shift off.',
    ],
    faq: [
      { q: 'One employee works from 11 in the morning to 8 at night. How do I set that?', a: 'Open Employee hours, press Change next to them, choose Own hours and set 11:00 to 20:00 with their working days.' },
      { q: 'Why is someone shown late at 9:10 when we start at 9?', a: 'The grace is 0. Set Late after (grace) to 15 on the Office hours tab or on their shift, then mark the day again.' },
      { q: 'Friday is our half working day.', a: 'Make a shift for the short day and put people on it, or keep office hours and use the early leave grace. Hours are the same for every working day of one schedule.' },
    ],
    internal: ['Service server/src/services/workSchedule.js (officeHours in settings work_start/work_end/work_weekend_days + work_break_start/work_break_end/work_grace_minutes/work_early_grace_minutes/work_half_day_late; table work_shifts; employees.shift_id / employees.custom_hours JSON; scheduleFor, judgeDay, attendanceDeduction). attendance gets worked_minutes, overtime_minutes, schedule (label it was judged against). Payroll rules: settings payroll_deduct_absent, payroll_lates_per_day, payroll_day_basis (working|30). Routes /api/hrm/schedules*. The onboarding Working calendar edits the same weekend/start/end keys. Test server/test/work-schedules.test.js.'],
  },
  'menu-search': {
    title: 'Find a page in the menu by typing its name', since: 'v1.182', module: 'Dashboard',
    who: 'Everyone',
    keywords: ['find page', 'search menu', 'menu search', 'find tab', 'search tab', 'where is', 'cannot find', 'navigation', 'go to page', 'shortcut', 'slash'],
    steps: [
      'Click the Find a page box at the top of the menu, or press / anywhere outside a text box. On a phone, open the menu first.',
      'Type part of the page name, for example "agree", "bayana", "salary" or "rent". Matching pages show with the menu group they belong to.',
      'Press Enter to open the first one, use the arrow keys to pick another, or click it. Esc clears the box.',
      'Pages you hid with Arrange my menu are found too, so a tidy menu never hides a page from you.',
    ],
    limits: ['Only pages your role and plan allow are listed. To search records (contacts, plots, receipts) use the search at the top of the screen or Ctrl K.'],
    faq: [{ q: 'A page is not found.', a: 'Your role may not include it, or your plan may not have it. Ask your workspace admin to check Settings > Roles & Permissions.' }],
    internal: ['client/src/components/Layout.jsx MenuSearch: searches menuPages(useNavGroups) (permission/plan filtered, before Arrange my menu hiding) plus PAGE_WORDS synonyms.'],
  },
  'form-drafts': {
    title: 'Switch to something urgent without losing a half-filled form (Drafts)', since: 'v1.170', module: 'Accounting',
    who: 'Everyone who adds journal entries, receipts, expense vouchers, sales, properties, leads/contacts or leases',
    keywords: ['draft', 'drafts', 'minimize', 'minimise', 'lost data', 'lost form', 'unsaved', 'switch window', 'closed by mistake', 'restore', 'discard draft', 'half filled', 'resume form', 'autosave'],
    steps: [
      'Start a form as usual, for example a manual journal entry, a receipt, an expense voucher, a new sale, a new property, a new lead or a new lease.',
      'Something urgent comes up (a lead calls)? Press the minimize button (the line next to the X) at the top of the window, or simply close it, press Back or go to another screen. What you typed is kept as a draft on this device.',
      'Every other window and side panel has the same Minimize button too: it waits in the bar at the bottom of the screen ("Minimized: ...") while you use the page behind it. Press its name to bring it back, or its x to close it.',
      'A Drafts bar appears at the bottom of the screen, for example "Drafts: Journal entry, Receipt · Ali Khan". Do the urgent work.',
      'Press a draft in the bar to open the form again. It shows "Draft restored" and everything you typed is back.',
      'Finish and save as usual. The draft is removed by itself once the record is saved.',
      'Do not need it any more? Press Discard draft in the form, the small x on its chip in the Drafts bar (you can Undo for a few seconds), or Cancel and then Discard.',
    ],
    limits: [
      'Drafts are kept in this browser or phone for the signed-in user only. They do not move to another device, and other people signing in on the same device do not see them.',
      'A draft nobody opens for 14 days is removed. Up to 20 drafts are kept per person.',
      'One draft per kind of form: opening a new journal entry while one is waiting brings that draft back (press Discard draft to start a blank one).',
      'Photos chosen for a new property before saving are not kept in the draft; add them again after reopening it.',
      'Editing an existing record is not kept as a draft (only new records), so an old draft can never overwrite newer saved details.',
    ],
    faq: [
      { q: 'I pressed Cancel. Is my form gone?', a: 'If you had typed something, you are asked first: Keep as draft or Discard. Closing with X, Esc or Back always keeps it.' },
      { q: 'Where did my draft go?', a: 'Look at the Drafts bar at the bottom of the screen (above the bottom tabs on a phone). It only shows on the device and login where you started the form.' },
    ],
    internal: ['Client only: client/src/drafts.js (localStorage key erp-form-drafts, owner staff|portal:<id>@<host>, 14-day expiry, max 20) and components/Drafts.jsx (useFormDraft, useDraftReopen, DraftsBar). Modal/Drawer take a draft prop (Minimize button, close keeps the draft). Pop-up forms reopen via ?draft=<id> (journal-new, contact-new, lease-new); page forms (receipt-new, sale-new, expense-new, property-new) keyed by their query string.'],
  },
  'offline-work': {
    title: 'Work with no internet: save leads, visits, properties and payments offline', since: 'v1.187', module: 'CRM',
    who: 'Field agents and office staff using the phone app or a browser where the signal drops',
    keywords: ['offline', 'no internet', 'no signal', 'sync', 'saved on this device', 'pending', 'internet gone', 'data not saved', 'network', 'airplane mode'],
    steps: [
      'Open the app with internet at least once. The everyday screens (leads, properties, visits, receipts, expenses, rent) are kept on the phone by themselves, and every screen or record you open is kept too.',
      'When the signal drops, a brown bar at the top says you are offline. Screens and records you opened before still show their last copy.',
      'Save as usual: new leads, notes, tasks, visits, new properties or property changes, expense vouchers, receipts, rent payments and attendance are kept on this device and marked Pending.',
      'Press View on the bar to see everything saved on this device.',
      'When the internet comes back, the saved items are sent by themselves and a message confirms it. Receipts and vouchers get their number at that moment.',
      'If the server refuses one (for example the lead\'s phone number is already in Contacts), the bar turns red. Press View: fix it with Try again, Save anyway as a separate lead, or Delete it.',
    ],
    limits: [
      'Sales, plot bookings, approvals, deletes and everything else need the internet, so nobody can sell a plot that was sold meanwhile.',
      'Photos and publishing a property need the internet: save the details offline, then add photos once you are back online.',
      'A screen never opened on this phone cannot open offline; it opens by itself when the signal returns.',
      'Saved items belong to the person who saved them on this device and are only sent when that person is signed in. Signing out deletes the saved screens (not the waiting items).',
    ],
    faq: [
      { q: 'Will a receipt be recorded twice if I had two tabs open?', a: 'No. Each saved item carries its own key and the server records it once, however many times it is sent.' },
      { q: 'Why does an offline receipt have no number?', a: 'The number is given by the server when the receipt arrives, so two people offline at the same time can never get the same number.' },
    ],
    internal: ['client/src/api.js: QUEUEABLE list, queue in localStorage erp-offline-queue (items carry key, uid, host; failed items kept with error/data), screen copies in Cache Storage erp-data-v1 keyed per user (max 300, wiped on sign-out). Sent with header X-Offline-Key; server/src/offlineReplay.js remembers 2xx answers per user+key for 30 days (table offline_replays), refused ones are forgotten so a fixed retry can reuse the key. navigator.locks lets one tab send at a time. client/src/offlineWarm.js prefetches field pages once per deploy. components/OfflineBar.jsx = bar + Saved on this device list.'],
  },
  'delete-linked-records': {
    title: 'Delete a record that other records use (see what it is linked to)', since: 'v1.169', module: 'Contacts',
    who: 'Anyone whose role can edit or delete contacts, properties, leases or assets; only the workspace owner (the top role) deletes with the linked records',
    keywords: ['delete', 'cannot delete', 'linked', 'linked to', 'kept because', 'delete contact', 'delete customer', 'delete tenant', 'delete owner', 'delete property', 'delete lease', 'delete asset', 'remove asset', 'asset delete', 'deletion', 'ask to delete', 'force delete'],
    steps: [
      'Press Delete on the contact, property, lease or asset (Menu > Assets & inventory) as usual. If nothing uses it, it is deleted the normal way.',
      'If other records use it, the window "What is it linked to?" opens. Each sale, receipt, lease, rent payment, allotment letter or estimate is listed by name with a link; open any of them to look.',
      'Workspace owner: each line says what will happen to it (for example "Delete lease: voids 1 confirmed rent payment"). Type the name or reference shown and press Delete these too.',
      'Anyone else: write why it should go and press Request deletion. The workspace owner is notified.',
      'The workspace owner opens Settings > Delete Requests, presses Review, checks the list and approves (types the name) or rejects with a reason. The person who asked is notified.',
      'After deleting several contacts at once, the ones kept are listed with See links.',
    ],
    limits: [
      'Money is reversed, never dropped: confirmed rent payments and owner account entries are voided first, so the books stay balanced. Voided receipts are removed with their reversal.',
      'A sale that still holds money (valid receipts, payment claims, money with the developer, paid commission) is not deleted. Its line says what to void or refund first.',
      'An owner who still has rent held or live account entries is not removed from their leases until that is settled under Rentals > Owners.',
      'Assets: the holder, the purchase voucher and the assignment history are listed. Deleting takes the asset back from its holder and removes its history. A voucher that was never approved is deleted with it; an approved or paid voucher stays booked (void it afterwards under Expenses if the purchase never happened). A voucher that covers other assets too always stays.',
      'Deleting cannot be undone. Every delete with linked records, and every request, approval and rejection, is written to Settings > Audit Log.',
    ],
    faq: [
      { q: 'I am an Admin. Why can I not delete it myself?', a: 'Deleting records that hold history or money is kept for the workspace owner. Press Request deletion with your reason; they see exactly what is linked and decide.' },
      { q: 'Should I delete an asset that broke or was lost?', a: 'No. Press Details, set Status to Retired and save, so the record and its history stay. Delete is for an asset entered by mistake or twice.' },
      { q: 'Deleting a tenant: does it delete the property or the owner?', a: 'No. The tenant\'s leases go (their rent payments are voided first). The property and the owner stay; only the lease that tied them is removed.' },
    ],
    internal: ['Assets (v1.176): kind asset (perm hrm or accounting, services/deleteLinks.js assetPlan/removeAsset); DELETE /api/staff/assets/:id returns { linked } when held, voucher-linked or with assigned/returned history. voidVoucher still refuses while assets link to the voucher.', 'GET /api/delete-links/:kind/:id (contact|property|lease|asset) lists groups/items with blocked reasons (services/deleteLinks.js). POST /api/delete-links/:kind/:id/force {confirm} is Super Admin only, one transaction: sales cancel+purgeSale (void receipts dropped with their reversal journal), leases: voidRentPayment + voidOwnerEntry then purgeLeaseRows, owner leases unlinked (refused while ownerHeld != 0 or active owner entries), letters/estimates/bundles deleted; audit "Deleted <noun> with linked records". DELETE routes return { linked: {kind,id} } when blocked. Requests: table delete_requests, /api/delete-requests (create needs edit or delete on the area; approve/reject Super Admin; notify type delete_request).'],
  },
  'delete-test-records': {
    title: 'Delete test or wrongly entered sales, plots and projects', since: 'v1.126', module: 'Sales',
    who: 'The workspace owner (deleting a sale); staff whose role can delete properties, projects or contacts (the rest)',
    keywords: ['delete', 'remove', 'test', 'test data', 'wrong entry', 'mistake', 'delete sale', 'delete plot', 'delete project', 'delete customer', 'purge', 'cancelled sale'],
    steps: [
      'Open the sale in Sales & Bookings and choose Cancel sale, with a reason. If an allotment letter was issued, cancel it on the Allotment letter tab too.',
      'As the workspace owner, open the cancelled sale again and choose Delete permanently. The sale, its payment plan, commission, allotment letters and its accounting entries are removed.',
      'Open the plot, choose Archive, then Delete (in Properties, the Delete button shows for draft and archived units).',
      'Open the project and choose Delete project once it has no units or contracts left.',
      'Open the customer and choose Delete contact. Their customer portal login is switched off as well.',
    ],
    limits: [
      'Only cancelled sales that never received money can be deleted. A sale with receipts, payment claims, developer payments, complaints or paid commission stays cancelled so your records keep the trail.',
      'Deleting cannot be undone. Use it for test entries and mistakes, not to hide real deals.',
      'Every deletion is written to Settings > Audit Log with who did it and when.',
    ],
    faq: [
      { q: 'Why can I not delete a sale straight away?', a: 'Cancelling first reverses the receivable and commission and returns the plot to stock. Only then can the workspace owner delete it permanently.' },
      { q: 'I cancelled a sale but the plot shows on my website again.', a: 'Cancelling makes the plot Available, which publishes it again. Archive it (or Unpublish) to hide it.' },
    ],
    internal: ['DELETE /api/sales/:id (purgeSale): Super Admin only; status cancelled, paid_amount 0, no rows in receipt_sales, receipts, payment_claims, developer_rebates, developer_transfers, expense_vouchers, complaints. Removes journals of the sale and its commissions (ref_type sale/commission and lines with sale_id), commissions, allotment letters + scans, file events, installments. Contact delete deactivates and unlinks the portal user.'],
  },
  'allotment-letters': {
    title: 'Allotment letters with QR verification', since: 'v1.125', module: 'Sales',
    who: 'Housing societies and developers (workspaces with a development project and numbered plots); staff whose role can edit Sales',
    keywords: ['allotment', 'allotment letter', 'qr', 'qr code', 'verify', 'verification', 'scan', 'plot', 'block', 'society', 'housing', 'noc', 'genuine', 'fake', 'urdu', 'site plan', 'bulk'],
    steps: [
      'Open Sales & Bookings, open the confirmed plot sale and choose the Allotment letter tab, then Issue allotment letter.',
      'Check the details filled in from the customer, plot and project: name, S/O, residential address, plot no., block, plot location, dimensions and area. If the customer has no address on file, type it and tick "Also save this address on the customer record".',
      'Under Pages in the letter, choose whether to add the Urdu page, the plot position and the payment plan summary.',
      'Choose Issue letter, then PDF to download it. Print it, sign it and stamp it.',
      'To give a whole block its letters at once, open Customers > Allotment Letters, choose Issue for a block, pick the project and block, and issue. Then choose the project and block in the filters and use Print block for one PDF.',
      'Anyone holding the letter can scan its QR code. It opens a page on your portal address that says whether the letter is genuine. Each scan shows in the Scans column; click the number to see when and from what kind of device.',
      'To replace a lost letter, choose Issue new letter: the old one is cancelled automatically. To withdraw a letter, choose Cancel and give a reason.',
    ],
    limits: [
      'Letters are for plot sales with a plot attached, not construction contracts or cancelled sales.',
      'Allotment letters show automatically once the workspace has a development project with numbered plots; turn them on or off in Settings > System Settings.',
      'The verification page shows only the name, plot details, reference and date. It never shows CNIC, phone, e-mail, price or payments. The payment plan page is only on the printed letter.',
      'The plot position uses the newest Site Plan image (PNG or JPG) uploaded to the project. Without one, the letter draws the block layout in plot-number order, which is a schematic, not to scale.',
      'Names and addresses stay in English letters on the Urdu page, as typed. The Urdu page says the English letter prevails.',
      'A letter keeps the details it was issued with. If they change, issue a new letter. Bulk issue skips customers with no residential address and lists them.',
    ],
    faq: [
      { q: 'Where does the QR code open?', a: 'A verification page on your own workspace address, the same address as your customer portal, with your company name and logo.' },
      { q: 'Can someone guess other letters from the link?', a: 'No. Each link carries a long random code, not a number in sequence. A wrong code just shows "No matching letter".' },
      { q: 'How do I get my logo on the letter?', a: 'Upload your logo and company details in Settings > Receipts & Branding. The letter uses the same letterhead as your receipts, and the logo also appears faintly behind the text.' },
    ],
    internal: ['Letters live in allotment_letters, scans in allotment_scans (time, device type, result only; no IP). QR link: <workspace address>/verify/allotment/<token>. Public API: GET /api/verify/allotment/:token (rate limited, no sign-in). Setting allotment_letters: auto | on | off.'],
  },
  'learn-the-system': {
    title: 'Training: learn the whole system', since: 'v1.99', module: 'Training videos',
    who: 'Everyone who works in the workspace, especially new staff',
    keywords: ['training', 'train', 'learn', 'learning', 'tutorial', 'tutorials', 'video', 'videos', 'onboarding', 'tour', 'course', 'whole system', 'portal', 'beginner', 'seekhna', 'tarbiyat', 'ٹریننگ', 'تربیت', 'تدريب'],
    steps: [
      'Open Training videos in the menu. It lists the short videos for your role; watch them in order to learn each part of the system.',
      'Press the question-mark button (Take the tour) at the top of any page. A guided tour points out the main parts of the screen you are on.',
      'Ask any "how do I ..." question in Ask (the lightning button at the top), in English, Urdu or Roman Urdu. It answers from our help guides with the menu path and steps.',
      'Still stuck? Open Help & Support in the menu and press New ticket; our team replies there.',
    ],
    limits: ['You see the training videos meant for your role. Administrators can assign videos to roles.', 'Tours only show the parts of a screen your role can use.'],
    faq: [
      { q: 'How do I get training for the whole system?', a: 'Open Training videos in the menu and watch the videos for your role, then use Take the tour (question-mark button at the top) on each screen.' },
      { q: 'Can I see the tour again?', a: 'Yes. Press the question-mark button (Take the tour) at the top of the page any time.' },
    ],
    internal: ['Added so Ask can answer general "how do I learn the system / training" questions, including Roman Urdu ones.'],
  },
  'support-desk': {
    title: 'Help & Support: send a ticket and follow the replies', since: 'v1.98', module: 'Help & Support',
    who: 'Everyone who works in the workspace',
    keywords: ['support', 'help', 'ticket', 'complaint', 'problem', 'bug', 'contact', 'madad', 'سپورٹ', 'دعم', 'assistance'],
    steps: [
      'Open Help & Support in the menu. The page shows your tickets, newest change first.',
      'Press New ticket. Write a short subject, pick a category and a priority, then describe what happened, what you were doing and which page you were on.',
      'Attach up to 3 pictures or PDF files, 450 KB each, if a screenshot helps.',
      'Press Send ticket. You get an e-mail with the ticket number and the time we aim to reply by.',
      'Open the ticket any time to read our replies, add more details or files, and reply to us.',
      'When the problem is gone, press Mark as solved. If it comes back, press Reopen and we pick it up again.',
      'Use the Language box to read the page and get e-mails in your own language: English everywhere, Urdu in Pakistan, Arabic in the UAE and French in Canada.',
    ],
    limits: [
      'Urgent is for work that has stopped. Everything else should be Normal or High so urgent tickets stay visible.',
      'You can send 5 new tickets an hour; add to an open ticket instead of starting another.',
      'Only pictures (PNG, JPG, WebP) and PDF files can be attached, 450 KB each.',
      'A closed ticket cannot be replied to; start a new ticket instead.',
      'You see your own tickets. An administrator in your workspace sees every ticket raised from it.',
    ],
    faq: [
      { q: 'How quickly will I get a reply?', a: 'The ticket shows the time we aim to send the first reply by; urgent tickets are answered first.' },
      { q: 'Can I write in Urdu or Arabic?', a: 'Yes. Pick your language at the top of the page and write in it; the page and your e-mails follow that choice.' },
      { q: 'Is my message private?', a: 'It travels over a secure HTTPS connection and is read only by you, your workspace administrator and the Agentify support team.' },
    ],
    internal: ['Tickets live in the platform database (support_tickets/support_messages/support_files), so the console sees every workspace while each workspace sees only its own rows.',
      'Console > Support > Support desk: reply, internal notes, priority, assignee, status and the reply targets per priority. First-reply and solve clocks are plain clock time from when the ticket was raised.',
      'New-ticket and customer-reply alerts go to the address in Reply targets and alerts (support_notify_email), falling back to PLATFORM_SUPPORT_EMAIL.'],
  },
  'main-sign-in': {
    title: 'One sign-in for every workspace', since: 'v1.160', module: 'Sign in',
    who: 'Staff who sign in to a workspace, especially people who forget their company\'s address or work in more than one workspace',
    keywords: ['sign in', 'login', 'workspace address', 'forgot address', 'find my workspace', 'picker', 'google', 'suspended', 'closed workspace'],
    steps: [
      'Open the main sign-in page (Sign in at the top of the Agentify website).',
      'Enter your work email and password and press Sign in, or press Continue with Google.',
      'If your email belongs to one workspace, you go straight into it.',
      'If it belongs to several, choose the workspace from the list. Each one shows its address and your role there.',
      'Your company\'s own sign-in page, for example yourcompany.agentifyerp.co/login, keeps working with its own logo and colours.',
      'Forgot password? opens a form that emails you the address of each of your workspaces, with a link to reset your password there.',
    ],
    limits: ['Closed (suspended or cancelled) workspaces are never offered. If any are on file for your email, the list says how many.', 'Customer, vendor and developer portal logins are not found here; they use the portal sign-in on the company\'s own address.', 'Two-step sign-in, email codes and temporary passwords still apply inside the workspace.'],
    faq: [
      { q: 'Why did it say my email and password do not match?', a: 'One of them is wrong, or the workspace is closed. The message is the same in both cases on purpose, to protect accounts. Reset your password on your workspace\'s own page, or ask your administrator.' },
      { q: 'I belong to two companies with different passwords. Which one do I use?', a: 'Either. The list shows the workspaces where that password matches. Use Continue with Google to see every workspace at once.' },
    ],
    internal: ['Main domain only: POST /api/platform/sign-in (email + password, checked against every open workspace), /sign-in/pick and /sign-in/choose. Google uses GET /api/platform/oauth/google/sign-in (state purpose "find").',
      'The hand-over reuses the one-time code of Google sign-in (oauth_login_codes, 2 minutes, once) to <workspace>/login?sso=. Wrong passwords count towards each workspace account\'s own lock; locked accounts are skipped.',
      'Closed workspace databases are never opened; only a count of closed workspaces whose owner email matches is shown, to a person who already proved who they are.'],
  },
  'sales-tax': {
    title: 'Sales tax (GST/HST) on your commission', since: 'v1.195', module: 'Settings',
    who: 'Canadian workspaces that are registered for GST/HST. Admins switch it on; anyone who closes deals sees the tax.',
    keywords: ['hst', 'gst', 'qst', 'sales tax', 'tax on commission', 'gst/hst number', 'business number', 'rt0001', 'tax invoice', 'commission invoice', 'tax collected', 'cra'],
    steps: [
      'Open Settings > Payment methods. The Sales tax card shows the rate for your province, for example HST 13% in Ontario.',
      'Enter your GST/HST number (for example 123456789 RT0001), switch "Charge sales tax" on and press Save sales tax.',
      'Close a deal as usual. The tax on the seller\'s commission is taken out of what the seller is owed; the tax on the buyer\'s commission and the charges you keep is added to what the buyer pays.',
      'The close window and the deal page show the tax. It is booked to Sales Tax Payable (account 2350), not income, and is kept back before the seller can be paid.',
      'On a closed deal, press "Commission invoice (seller)" or "(buyer)" to download the invoice with your GST/HST number and the tax.',
      'The Sales tax card shows the tax collected this year, month by month, to help you file your return.',
    ],
    limits: ['Tax is added to brokerage deals (commission and the charges you keep). Property sales by a developer, rent and expenses are not taxed by the app yet, and tax you paid on expenses (input tax credits) is not tracked.',
      'Rates are a starting point, not tax advice. If your accountant gives you different rates (for example PST in BC, Manitoba or Saskatchewan), choose "Use my own rates" and enter them.'],
    faq: [
      { q: 'We are not registered yet. Do we need this?', a: 'No. Leave it off; nothing changes until you switch it on with your GST/HST number.' },
      { q: 'A deal was closed before we switched it on. Does it get tax now?', a: 'No. Only deals closed after you switch it on are taxed. Cancel and close the sale again if you need to correct one.' },
    ],
    internal: ['Pack CA.json sales_tax.rates per province with from/to dates (QST 997.5 bp). shared/region/salesTax.js; server/src/services/salesTax.js; setting key sales_tax {enabled, registration_no, own_rates}.',
      'API: GET/PUT /api/region/sales-tax, GET /api/region/sales-tax/collected (accounting view). Deals store tax_buyer, tax_seller, tax_lines; journal line to 2350. PDF: GET /api/deals/:id/commission-invoice/pdf?party=seller|buyer.'],
  },
  'canada-workspace-basics': {
    title: 'Canadian workspaces: Interac payments, photo ID and +1 phone numbers', since: 'v1.194', module: 'Settings',
    who: 'Workspaces set to Canada. Pakistan workspaces keep Easypaisa, JazzCash, CNIC and their usual messages.',
    keywords: ['canada', 'canadian', 'ontario', 'toronto', 'interac', 'e-transfer', 'etransfer', 'photo id', 'drivers licence', 'driver\'s license', 'passport', 'sin', 'fintrac id', '+1', 'whatsapp canada'],
    steps: [
      'Payment methods offer Interac e-Transfer first, then bank transfer, cheque and cash. Easypaisa and JazzCash are not offered in Canada.',
      'Record an Interac e-Transfer like any online payment: enter the reference number and the bank it came from (for example RBC or TD).',
      'Open a client and use the Canada details card: choose the photo ID type (driver\'s licence, passport, provincial photo ID), enter the ID number, its expiry date and the date you checked it.',
      'The ID number is stored encrypted and only the last 4 characters are shown. Do not ask clients for a SIN; the SIN field is only on employee records for payroll.',
      'Save phone numbers the Canadian way (416 555 0100); WhatsApp links and reminders add +1 for you.',
      'WhatsApp messages you send from the app start with "Hi" and end with "Thank you."',
    ],
    limits: ['Sales tax (HST, GST, PST, QST) is not added to invoices or commissions yet.',
      'The ID fields help you keep a record of the check; they do not replace your brokerage\'s own anti-money-laundering (FINTRAC) program.'],
    faq: [
      { q: 'Where do I add our Interac e-Transfer email for clients?', a: 'Settings > Payment methods: open Interac e-Transfer and write the email clients should send to, and any reference to include, in "Instructions for the payer".' },
      { q: 'Old receipts show Easypaisa or JazzCash. Are they lost?', a: 'No. Past receipts keep the method they were recorded with; only the choices for new payments changed.' },
    ],
    internal: ['Pack field payment_methods (server/src/regions/packs/CA.json v5) drives what is offered; shared/region/payments.js. Server still accepts every method ever offered.',
      'One-time sync syncRegionPaymentMethods (setting region_payment_methods_v1:<region>) removes unused wallets and clears the sample Meezan bank details for non-PK workspaces.',
      'identity.employee_id.label = SIN -> staffIdLabel in HR. Contact ext fields id_type, id_expiry, id_verified_on (new ext field type "date").'],
  },
  'weekly-progress-email': {
    title: 'Weekly progress email for managers and the team', since: 'v1.191', module: 'Settings',
    who: 'Everyone with a staff login. Managers (the full administrators and roles that approve leads) get the team summary; everyone else gets their own week.',
    keywords: ['weekly email', 'weekly summary', 'weekly report', 'progress email', 'team report', 'agent report', 'who signed in', 'stop weekly email', 'digest'],
    steps: [
      'Once a week, in the morning of your time zone, each person gets one email built from what was really recorded in the workspace.',
      'Managers see every team member: last sign-in, new leads, follow-ups done, visits, sales and overdue follow-ups, who was most active and who did not sign in, plus up to three next steps.',
      'Team members see their own numbers, their overdue follow-ups and the clients to call next, with a button that opens the app.',
      'A workspace admin can switch the email off for the whole workspace in Settings > Email (Weekly progress email).',
      'Anyone can stop only their own copy with "Stop my weekly summary" at the bottom of the email.',
    ],
    limits: ['Counts come from records only: leads you created, follow-ups and tasks marked done, stage changes, texts, visits, listings and sales. Work done outside the app is not counted.',
      'Demo records are never counted. One email per person per week.'],
    faq: [
      { q: 'Why does it say I did nothing this week?', a: 'Only work saved in Agentify is counted. Log calls as follow-ups and move the lead stage after each call, and they will show next week.' },
    ],
    internal: ['Service: server/src/services/weeklyDigest.js; hourly platform job. Console > Email > Weekly progress emails: switch (off by default), day, local hour, optional list of workspace ids, preview with "Send this preview to me".',
      'Workspace switch: tenants.email_prefs.weekly_digest. Per-person stop: workspace setting weekly_digest_optout (user ids), signed link /api/unsubscribe/weekly/<token>. Dedupe: lifecycle_notices kind digest, ref <week end>:<user id>.'],
  },
  'workspace-backup': {
    title: 'Full workspace backup and restore (one file with everything)', since: 'v1.189', module: 'Settings',
    who: 'The workspace\'s full administrators (the top role that can do everything). Other staff cannot make, download or restore a full backup.',
    keywords: ['backup', 'back up', 'restore', 'download all data', 'export everything', 'export all', 'zip', 'lost data', 'recover', 'recovery', 'move workspace', 'data copy', 'archive'],
    steps: [
      'Open Settings > Backup & Restore.',
      'Press Make a full backup and type your password (and your authenticator code if two-factor sign-in is on).',
      'Keep working: the file is packed in the background and you get an e-mail when it is ready. Big workspaces with many photos take a few minutes.',
      'Press Download. The .zip file holds every record (leads, properties, sales, receipts, accounts and vouchers, rent, team, HR and payroll, settings), every uploaded file, photo, screenshot and document, and a spreadsheet copy of every list for Excel.',
      'To restore, press Restore from a backup file, choose the .zip exactly as you downloaded it and type your password. We check the file first.',
      'Review what is inside (records, files, when it was made), type your workspace address to confirm and press Replace the data and restore. A copy of the current data is saved first, so the restore can be undone.',
      'When it finishes everyone signs in again. You can restore into a new workspace too, for example if the old one was lost.',
    ],
    limits: ['A backup file stays on the server for 7 days; the copy made just before a restore stays 30 days. Download it and keep it somewhere private.',
      'Up to 5 backups a day. Restores up to 5 GB.',
      'Restoring replaces all data in the workspace you restore into. Your plan, billing and workspace address do not change.',
      'A file that was unzipped and zipped again, or edited, cannot be restored by the workspace: its seal no longer matches. Agentify support can check it.',
      'Backups made with an older version restore fine. A backup made with a newer version than the server waits until the next update.'],
    faq: [
      { q: 'Is my accounting and team data inside?', a: 'Yes. Every record of every module is inside: chart of accounts, journal entries, vouchers, receipts, payroll, attendance, users and roles.' },
      { q: 'Can I open the file without Agentify?', a: 'Yes. Unzip a copy and open the readable folder: each list is a CSV spreadsheet. Restore with the original .zip, not the unzipped folder.' },
      { q: 'Somebody restored and now I cannot sign in.', a: 'After a restore everyone signs in again with the password they had in the backup. The person who restored keeps their current password. Use Forgot password if needed.' },
    ],
    internal: ['Zip: manifest.json (format agentify-workspace-backup v1, app_version, sha256 per file), manifest.sig (HMAC from the platform secrets key), database/workspace.db (VACUUM INTO), files/local (upload folder), files/s3/<module>/... (bucket tenants/{id}/), readable/*.csv (password/secret columns left out).',
      'Jobs: platform table workspace_backups; files under BACKUP_DIR/workspace-exports/{tenant_id}. WORKSPACE_BACKUP_KEEP_DAYS (7), WORKSPACE_BACKUP_MAX_MB (5120), WORKSPACE_BACKUP_DAILY_LIMIT (5).',
      'Restore: integrity_check, unknown triggers/views dropped, s3:tenants/OLD/ references rewritten to the target id (re-uploaded there), token_version raised for everyone, the restoring Super Admin is kept as Super Admin with their current password, workspace currency/money scale/region/time zone copied to the tenant row. Plan and billing never change.',
      'Console: Workspaces > a workspace > Backup & restore tab (workspaces.backup: Platform Owner and Super Admin only); a reason is required and an unsealed file can be restored after ticking the check box.'],
  },
  'sign-in-security': {
    title: 'Sign-in protection: account lock, 2FA codes and password rules', since: 'v1.94', module: 'Sign in',
    who: 'Everyone who signs in to the workspace, the customer portal and the vendor and developer portals',
    keywords: ['locked', 'lock', 'password', 'sign in', 'login', 'two-factor', '2fa', 'authenticator', 'sign out', 'logout', 'security'],
    steps: [
      'After 10 wrong passwords or authenticator codes in 15 minutes, the account is locked for 15 minutes, even for the right password. The sign-in page says so.',
      'Wait 15 minutes, or use Forgot password on the sign-in page to choose a new password by e-mail.',
      'On the authenticator code step, five wrong codes end that attempt. Enter your password again to get a fresh step.',
      'Pressing Sign out now ends that session for good. Your other phones and computers stay signed in; use Sign out of every device under your profile to end them too.',
      'New passwords must have at least 8 characters, must not be a very common password such as 12345678 or Password123, and must not be your e-mail address or name.',
    ],
    limits: ['The lock covers the account, not one browser, so a person guessing from many places is stopped too.', 'An administrator who sets a new password for someone also signs that person out everywhere.'],
    faq: [
      { q: 'I am locked out. What now?', a: 'Wait 15 minutes and try again, or reset your password with Forgot password. A successful sign-in clears the count.' },
      { q: 'Why was my new password refused?', a: 'It is too short, too common, or the same as your e-mail or name. Choose a longer phrase that is not easy to guess.' },
    ],
    internal: ['Lock: 10 failures (login_failures, per user) in 15 minutes; LOGIN_LOCK_LIMIT can change the number. Failures older than 15 minutes stop counting.',
      'Sign out stores the token id in revoked_tokens until it expires; other sessions keep working.'],
  },
  'plan-credits-limits': {
    title: 'Your plan: credits, posting limits and the launch offer', since: 'v1.71', module: 'Plan & billing',
    who: 'People who can see Settings; changing plan needs permission to edit settings',
    keywords: ['plan', 'upgrade', 'credits', 'allowance', 'quota', 'launch', 'offer', 'discount', 'tier'],
    steps: [
      'Open Settings, then Plan & billing. The Your plan card at the top shows your AI credits, posts today, posts this month, the mail allowance and the longest video your plan allows.',
      'A bar fills as you use something. When it is full, that action waits or is refused until the next day or month, or until you upgrade.',
      'Press Upgrade to jump to the plan list, compare plans and choose one.',
      'If a launch offer is running for your country, the pricing page and the plan list show the normal price crossed out, the launch price, how many months it lasts and the price after that.',
    ],
    limits: ['Credits renew every month. Posts and video length follow your plan.', 'The launch offer applies to monthly billing for the first months only, and only to new paying customers.'],
    faq: [
      { q: 'What happens when my credits run out?', a: 'AI actions that cost credits stop until next month. Everything else keeps working. Upgrade for a bigger allowance.' },
      { q: 'Does the launch price last forever?', a: 'No. It applies for the number of months shown on the pricing page, then the normal monthly price starts. The page states the normal price before you pay.' },
      { q: 'Why can I only make short videos?', a: 'The longest video depends on your plan. A higher plan allows 16 or 24 seconds.' },
    ],
    internal: ['Plan numbers live in the console Plans page (content allowances section) and the offer in the Launch offer page. Credits come from the plan unless the workspace has its own override on its detail page.'],
  },
  'content-calendar-posting': {
    title: 'Content Calendar: approval and automatic posting', since: 'v1.70', module: 'Content Calendar',
    who: 'People with the Content permission; approvers need the Approve permission; shown where posting is switched on for the workspace',
    keywords: ['content', 'calendar', 'post', 'posts', 'schedule', 'facebook', 'instagram', 'publish', 'social', 'connect', 'account', 'retry', 'failed', 'drag', 'week'],
    steps: [
      'Open Content Calendar. Press Connected accounts and connect your Facebook Page and Instagram. Instagram must be a business or creator account.',
      'Press New post, write the caption, add a picture or video, choose the connected accounts, and set the date and time.',
      'Press Send for approval. Someone with approval rights presses Approve (or Send back with a reason). Every approved post shows who approved it.',
      'Once approved, a post with an account and a time shows as Scheduled and publishes by itself at that time. Posted means it is live.',
      'To move a post, drag it to another day in the month or week view, or change the date in the post.',
      'In Creative Studio, press Send to calendar on a picture, story or video to add it here as a draft.',
      'If a post fails, open it to read the reason and press Retry.',
    ],
    limits: ['Instagram posts need a picture or video. Each connected Instagram account can publish a limited number of posts in any 24 hours (25 to start); a post over the limit stays Scheduled and goes out when the limit allows.', 'Changing the words, the media or the accounts of an approved post sends it back for approval; changing only the date or time does not.', 'Facebook and Instagram only for now.', 'Your plan may limit the posts per day and per month.'],
    faq: [
      { q: 'Why is nothing posting by itself?', a: 'Posting through the calendar must be switched on for your workspace, a Facebook or Instagram account must be connected, and the post must be approved with an account and a time. Otherwise use the Post button to publish it by hand and tick it off.' },
      { q: 'Can I sign off my own post?', a: 'Yes, if your role has approval rights. The post still shows who approved it.' },
      { q: 'Why does it say a post is waiting?', a: 'Either it needs approval, or the account has reached its posting limit for 24 hours. The message under the status says which.' },
    ],
    internal: ['Zernio is the posting service. Console > Social posting holds the key, billing mode, per-account limits, the webhook and the list of workspaces switched on. Posts are sent by a one-minute tick; Retry sends only the accounts that did not succeed.'],
  },
  'product-tour': {
    title: 'Guided tour: find your way around', since: 'v1.68', module: 'Getting started',
    who: 'Everyone, the first time they sign in; any time from the Take the tour button',
    keywords: ['tour', 'guided tour', 'walkthrough', 'welcome', 'getting started', 'new user', 'show me around', 'help', 'first time', 'onboarding', 'replay'],
    steps: [
      'The first time you sign in, a short tour points out the search box, the menu, Ask, notifications and appearance. Press Next to move on or Skip to close it.',
      'To see it again, press Take the tour (the question-mark button at the top of the screen). On a page that has its own tour, such as Creative Studio, it plays that page\'s tour.',
      'The tour only shows parts you can use. Anything hidden by your role or your plan is skipped.',
      'The tour remembers that you have seen it on your account, so it does not start again on your other devices.',
    ],
    limits: ['The tour never changes any data; it only points at parts of the screen.', 'On a phone it points at the menu button and bottom tabs instead of the side menu.'],
    faq: [
      { q: 'How do I see the tour again?', a: 'Press Take the tour at the top of the screen. It replays the tour for the page you are on.' },
      { q: 'The tour started and I do not want it.', a: 'Press Skip (or Escape). It will not start again on its own.' },
    ],
    internal: ['Tour steps live in shared/help/tours.js; the seen flag is saved per user (users.tour_seen). Bump a tour\'s version to show it to everyone again.'],
  },
  'ask-show-me-setup': {
    title: 'Ask: show me where, and set up with Ask', since: 'v1.148', module: 'Ask',
    who: 'Everyone who can use Ask; "Do it for me" cards only offer tasks your role is allowed to do',
    keywords: ['ask', 'show me', 'rental agreement', 'lease', 'quick actions', 'book a visit', 'add property', 'rent reminder', 'record rent', 'setup', 'set up', 'get started', 'onboarding', 'do it for me', 'help me', 'tour', 'where is', 'add lead', 'invite', 'business details', 'claude'],
    steps: [
      'Open Ask and ask anything about the system in your own words, for example "how do I record a payment?" or "help me set up my workspace".',
      'Ask explains it in plain steps. When there is a screen or guided tour for it, press Show me: Ask opens that screen and highlights the buttons one by one.',
      'Ask "what should I set up next?" to get the next unfinished steps of your setup checklist in order.',
      'Ask Ask to do a task for you, for example "add a lead for Ali Khan 0300 1234567", "make a rental agreement for my tenant", "save my company details" or "invite sara@example.com". Ask fills in a card with what you told it.',
      'Check the card, fill in anything missing, then press Save. Nothing is saved before you press Save, and then Open it takes you to what was created.',
      'Or tap one of the Do it for me buttons when Ask opens (your three most used first, More for the rest) to get an empty card straight away. A rent reminder card has a Send button: the reminder goes only when you press it.',
    ],
    limits: ['Ask fills in cards for business details, a new lead, a property, a visit, a lease (rental agreement), rent received, a rent reminder, a follow-up task and a team invitation, and only when your role may do that task. Import a sheet opens the file picker.', 'Ask never saves on its own and never makes up names, phone numbers or emails; empty fields stay empty for you to fill.', 'Answers come from our guides and the menu; if something is not covered, Ask says so and points you to Help & Support.'],
    faq: [
      { q: 'Show me opened the page but nothing was highlighted.', a: 'Some buttons are hidden on small screens or for your role. Press Take the tour on that page, or follow the written steps.' },
      { q: 'Can Ask change my settings without asking me?', a: 'No. Ask only prepares a card. It is saved with your own login when you press Save, with the same checks as the normal screen.' },
    ],
    internal: ['Engine: Claude (anthropicGateway, kind "ask", default claude-sonnet-5-5, console Ask model field) first in the Ask engine order, ticked by ask_claude_enabled. With Claude ready, Claude handles EVERY question (askClaudeAgent): data_report (the rule reports in assistant.js), search_help and find_records are its tools; rules + other engines only when Claude fails. Actions: shared/help/askActions.js, validated by cleanAction and posted from the client with the user\'s own session.'],
  },
  'arrange-menu': {
    title: 'Arrange your menu and quick actions', since: 'v1.155', module: 'Menu',
    who: 'Everyone in the workspace for their own menu. Admins with Settings edit set the default menu for each role.',
    keywords: ['menu', 'arrange', 'customise', 'customize', 'reorder', 'drag', 'hide', 'pin', 'favourite', 'favorite', 'simple menu', 'too many screens', 'confusing', 'sidebar', 'quick actions', 'shortcuts', 'default menu', 'role menu'],
    steps: [
      'Press Arrange my menu at the bottom of the menu (on a phone, open the menu first).',
      'Drag a group by its dotted handle to move it up or down. With a keyboard, focus the handle and press the up or down arrow.',
      'Press the eye next to a group to hide it. Open a group to hide single pages inside it.',
      'Press the star next to a page to pin it. Pinned pages show at the very top of the menu, and you can drag them into order too.',
      'Press Save my menu. It is saved on your account, so it is the same on your phone and computer. Press Show the full menu (or Back to my team\'s menu) to undo it all.',
      'On the Dashboard, press Arrange next to the quick action buttons to remove, add back or drag them into order, then Save quick actions.',
      'Admins: open Settings > Roles & Permissions, pick a role and press Set default menu. Start from a simple sales menu or build your own, then save. Tick "Also replace menus that people in this role arranged themselves" to push it to everyone now.',
    ],
    limits: ['Hiding only tidies the menu. It never removes access: hidden pages still open from search, Ask and links. To stop someone opening a page, change the role permissions.', 'Up to 12 pinned pages.', 'A role default applies to people who have not arranged their own menu. They can still arrange it after.'],
    faq: [
      { q: 'A page disappeared from my menu.', a: 'You or your admin may have hidden it. Press Arrange my menu and press the eye next to it, or press Show everything.' },
      { q: 'My staff find the system confusing. Can I show them less?', a: 'Yes. In Settings > Roles & Permissions pick their role, press Set default menu and press Start from a simple sales menu, then save.' },
      { q: 'Does hiding a menu item stop someone using it?', a: 'No, it only changes the menu. Use the role permissions to stop access.' },
    ],
    internal: ['Own menu: users.menu_prefs JSON, PUT /api/auth/menu ({ menu } or { reset: true }); session payload menu: { mine, role }. Role default: roles.menu_default, PUT /api/settings/roles/:id/menu ({ menu | null, reset_people }), audited. Shape and cleaning: shared/menuPrefs.js (custom flag = sidebar arranged; quick = Dashboard quick action ids). Client: client/src/menuLayout.js applyMenu(), components/MenuCustomiser.jsx, useSortable.js (pointer events, works on touch). Looks only: never touches role_permissions.'],
  },
  'ask-attachments': {
    title: 'Ask: import a sheet or explain a screenshot', since: 'v1.152', module: 'Ask',
    who: 'Everyone who can use Ask. Sheets only go where your role may add records (leads need CRM create, properties need Properties create, the rent register needs Payments create).',
    keywords: ['ask', 'attach', 'paste', 'ctrl+v', 'drag', 'drop', 'sheet', 'excel', 'xlsx', 'csv', 'import', 'upload', 'spreadsheet', 'bulk', 'screenshot', 'picture', 'error', 'problem', 'not working', 'tenants sheet', 'leads sheet', 'inventory sheet'],
    steps: [
      'Open Ask and press the attach button next to the microphone and choose an Excel (.xlsx) or CSV sheet or a screenshot. You can also paste a screenshot or copied picture with Ctrl+V (Cmd+V on a Mac), or drag a picture or sheet onto the Ask window.',
      'For a sheet, you can type what it is (for example "my tenants for November") or just press Send. Nothing is saved yet.',
      'Ask says what the sheet holds (leads and contacts, properties, or the rent register) and which column goes to which field, even when your column names are unusual or in Urdu. Change the type or any column if it is wrong.',
      'Every row is checked like the normal screens do: rows that are ready, and rows with a problem (no name, a duplicate phone, a project that does not exist yet) and why.',
      'Press Import. Only the ready rows are added, with your own login. Fix the problem rows in your sheet and attach it again to add them.',
      'For a screenshot, ask what is wrong (or just press Send). Ask reads the error on the screen, explains it in plain words and gives the steps to fix it with the menu path.',
    ],
    limits: ['Sheets: Excel .xlsx or CSV, up to 5 MB and 1,000 rows, first sheet with data only. Save old .xls files as .xlsx first.', 'Properties are added as drafts; publish them from Properties when ready. A project must already exist in Projects.', 'To read your column names, the AI sees the column headers and only the shape of a few values (for example 9999-9999999), never your clients\' names or numbers.', 'If a screenshot shows an error on our side (a page that will not load, "something went wrong"), Ask tells you and points you to Help & Support to raise a ticket with the screenshot. Hide passwords and card numbers before you attach one.'],
    faq: [
      { q: 'Why were some rows skipped?', a: 'They had a problem shown in the preview, such as a phone number already in Contacts or a missing name. Fix them in the sheet and attach it again; rows already imported are not added twice.' },
      { q: 'Ask chose the wrong kind of sheet.', a: 'Change "This sheet is" at the top of the card. Ask matches the columns again for that kind.' },
      { q: 'Can I undo an import?', a: 'Imported records are normal records. Delete the ones you do not want from Contacts, Draft Properties or the lease screen; the audit log shows what was imported.' },
    ],
    internal: ['Code: server/src/services/askSheets.js (POST /api/assistant/sheet, multipart; commit=1 re-reads the file, re-checks perms, never calls Claude). Mapping: Claude (purpose ask_sheet, feature ask_assistant budget) sees header rows plus maskValue() shapes; fallback is matchColumns() on usual names. Rent rows reuse rentRegister planImport/commitImport; contacts reuse crm.js importContacts/checkContactRow; properties reuse properties.js createProperty/checkPropertyRow. Screenshots: askClaudeAgent gets an image block (purpose ask_image); Groq vision stays the fallback. Audit: "Imported a sheet through Ask".'],
  },
  'ask-ai-help': {
    title: 'Ask: AI answers from our guides', since: 'v1.67', module: 'Ask',
    who: 'Everyone who can use Ask; shown where AI is switched on for the workspace',
    keywords: ['ask', 'assistant', 'ai', 'answer', 'answers', 'help', 'guide', 'guides', 'follow-up', 'report', 'urdu', 'roman urdu', 'question'],
    steps: [
      'Open Ask (the button at the bottom right, or the Ask button on your phone) and type your question in your own words.',
      'Questions about your numbers are answered from your live data as before. Questions about how to do something are answered from our guides.',
      'If a guide covers your question, Ask writes the steps in plain language, in the language you used. The answer lists the guides it used.',
      'Ask a follow-up in the same chat, such as "and how do I do that for a customer?". Ask remembers the last few questions.',
      'If an AI-written answer is wrong or confusing, press Report under it.',
    ],
    limits: ['AI answers come only from our guides and never invent menus; when nothing matches, Ask says it could not find it.', 'AI answers never use your business data, and your role decides which videos are shown.', 'Ask may pause AI answers for a while if the AI allowance is used up; your data questions keep working.'],
    faq: [
      { q: 'Why did Ask say it could not find the answer?', a: 'The guides do not cover that yet. Try different words, or ask your administrator or support.' },
      { q: 'Can I ask in Urdu?', a: 'Yes. Ask replies in the language you write in, including Roman Urdu.' },
    ],
    internal: ['Calls use the ask_assistant feature in the console AI page (switch, daily limit, budget). Reports land in Flagged AI answers.'],
  },
  'creative-studio': {
    title: 'Creative Studio: brand story, post images and video reels', since: 'v1.66', module: 'Creative Studio',
    who: 'Roles with the Content permission, in workspaces where AI is switched on and credits are left',
    keywords: ['creative', 'studio', 'brand story', 'caption', 'captions', 'post', 'image', 'images', 'social media', 'instagram', 'facebook', 'credits', 'ai', 'urdu', 'report'],
    steps: [
      'Open Creative Studio from the menu. If you do not see it, AI is off for your workspace or this month\'s credits are used up.',
      'On Brand profile, check your brand name, business type, tone and colors, add a short true description of your business, then Save. It starts from your Branding settings.',
      'On Brand story, choose English or Urdu, optionally say what the story should focus on, and write it. You get a story and three captions to copy.',
      'On Post images, describe the post, choose Square, Portrait or Story size and how many options, then create. Save the ones you like or Download them.',
      'On Video reels, choose a length (8, 16 or 24 seconds) and describe the reel. For longer reels you can write one line for each 8-second part so the parts match.',
      'Choose how the voice works. Exact script (best for ads): type your words in English or Urdu, press Hear the voice to listen and check it fits, and the voice is put inside the finished video. The quick way lets the video itself speak your line, but the voice and words can vary, especially in Urdu.',
      'Read the cost warning, confirm it, and leave the page. You are notified when the reel is ready. You get one finished video with the voice inside, which you can play, download or delete.',
      'Saved images and every brand story are kept under My creations. If a result is wrong or unsuitable, press Report.',
    ],
    limits: ['A story costs 1 credit and each image 3 credits; credits reset every month and the page shows what is left.', 'Requests for harmful, illegal or deceptive content are refused and cost nothing.', 'A reel costs 8 credits per second of video, so 8, 16 and 24 seconds cost 64, 128 and 192, plus 1 credit per 100 characters of an exact-script voice. The script can have up to 600 characters per 8 seconds. If video joining is not available on the server, reels are 8 seconds and the voice comes as a separate file.', 'You can have 2 reels being made at once.', 'Send to calendar (on My creations) adds a picture, story or video to the Content Calendar as a draft.'],
    faq: [
      { q: 'Why is Creative Studio missing from my menu?', a: 'It only shows when AI is switched on for your workspace and you still have credits this month. Contact support to top up or switch AI on.' },
      { q: 'Does the AI invent facts about my business?', a: 'It is told to use only what you saved in the brand profile and your description. Check every result before posting and use Report if something is wrong.' },
      { q: 'Does hearing the voice cost credits?', a: 'Yes, the voice credits, once. If you then make the reel with the same script and language, you are not charged for the voice again.' },
      { q: 'My reel failed. Did I lose credits?', a: 'No. A reel that fails or is refused is refunded in full, and you are notified.' },
      { q: 'Where are my images kept?', a: 'Saved images go to your workspace\'s own file storage and count toward your storage limit. Unsaved options disappear when you leave the page.' },
    ],
    internal: ['Reels are built with ffmpeg on the server (installed by the deploy). Console > AI shows whether it is ready; without it only 8-second reels with a separate voice file are possible. Punjabi is tested in the console Voice test lab and is not offered to workspaces.', 'Credits are set per workspace (or by default) in the console AI page; a refused or blocked request is not charged.', 'Reports appear in the console AI page under Flagged AI answers.'],
  },
  'developer-partners': {
    title: 'Developer partners (joint-venture plots)', since: 'v1.56', module: 'Developers', video: 'developer-partners',
    who: 'Admin and roles with the Developers permission; Pakistan workspaces',
    keywords: ['developer', 'developers', 'joint venture', 'jv', 'plot', 'plots', 'agreement', 'rebate', 'portal', 'booking id', 'pass-through'],
    steps: [
      'Open Developers and choose Add developer. Enter the developer and its agreement: rates, rebate percentages and the cancellation window with its deduction tiers.',
      'Open Properties > Add Property (or edit a plot) and set Plot source to Developer. Choose the developer and one of its agreements.',
      'Sell the plot from Sales & Bookings as usual. A booking ID is created and the sale is held as a pass-through, so it is not counted as your revenue.',
      'Record customer payments and bookings as usual. On a developer plot they are paid to the developer, not to your cash or bank. Open Developers > the developer > Developer account to see them beside the rebate earned and still due.',
      'When the developer pays your rebate, choose Rebate received and pick cash, cheque or online transfer.',
      'If the customer paid your company instead (for example into a staff wallet), choose "Our company" under Who received the money, then use Send to developer when you pass it on, and Record rebate on a file when the developer pays your rebate afterwards.',
      'To give the developer a read-only view, open Developers > the developer > Create portal login.',
    ],
    limits: ['A payment on a developer file never enters your cash, bank or income: it is shown on the developer account and only the rebate is your income.', 'The rebate is received from the developer in cash, cheque or online transfer under Developers > Rebate received.', 'The developer portal never shows customer CNIC, phone or e-mail.'],
    faq: [
      { q: 'Why is a developer plot sale not in my revenue?', a: 'The customer pays the developer, so the sale is held as a pass-through and kept out of your revenue.' },
      { q: 'Where do I see all my revenue, including rebates?', a: 'Click the Total revenue card on the dashboard, or open Reports > Financial > Revenue by source. It lists every customer payment you kept and every developer rebate, with a total for each.' },
      { q: 'The Developers list is empty.', a: 'This was fixed in v1.57. Refresh the page; your developers now appear.' },
      { q: 'I cannot find Plot source on the property form.', a: 'It appears for Pakistan workspaces whose role has the Developers permission (added in v1.57).' },
    ],
    internal: ['If Plot source is missing, check the workspace region is Pakistan and the role has the Developers permission.'],
  },
  'rent-collection': {
    title: 'Collect rent from tenants', since: 'v1.142', module: 'Rentals',
    who: 'Agency staff who handle payments (the Payments permission), where your plan includes rentals',
    keywords: ['rent', 'rental', 'lease', 'tenant', 'tenancy', 'landlord', 'rent roll', 'security deposit', 'late fee', 'rent ledger', 'record rent', 'kiraya', 'kirayedar'],
    steps: [
      'Open Menu > Rentals and press New lease.',
      'Choose the tenant (or add a new one with a phone or email), the property or unit, the rent and how often it is due, the start date, the security deposit and an optional late fee with grace days.',
      'Say whether the rent is yours or collected for the owner. Owners\' rent goes to "Rent Collected for Owners" in your accounts instead of your income.',
      'Rent is raised automatically a few days before each due date. Open the lease to see open charges, the full ledger, payments and reminders sent.',
      'When a tenant pays you directly, press Record payment, tick what they are paying and choose the account it went to. The receipt (RR-...) is issued at once.',
      'Use Give portal access so the tenant can see their rent and pay from the portal.',
      'When a tenant leaves, press End lease. Later rent stops; anything already owed stays on the ledger.',
      'Set the day rent is due (for example the 5th of the following month), the yearly increase and the agreement expiry on the lease. Defaults for new leases are under Rentals > Rent Settings.',
      'Under What is rented, choose the portion (for example First floor / upper portion) and add the size, furnishing, meter numbers and keys handed over. No property in your inventory yet? Press + Add a new property; one property per portion works best, and no project is needed for a rental.',
      'Fill in the tenant details (CNIC, occupation, emergency contact, family members) and upload the signed agreement, CNIC front and back and police registration on the lease\'s Documents tab. The ticks at the top of the lease show what is still missing.',
    ],
    limits: ['Rent is raised for each period from the start date. It is due on the start day of the period, or on the due day you set (of the same or the following month). To change the start date after rent was raised, end the lease and create a new one.', 'The yearly increase applies to the first rent of the raise month and then every 12 months; the lease shows the next raise month.', 'Anything paid beyond what is due is kept as advance rent and used for the next charges automatically.', 'Late fees are added once for each late rent, after the grace days.'],
    faq: [
      { q: 'A receipt was entered by mistake.', a: 'Open Rentals > Rent Payments > Paid and press Void with a reason. The charges open again and the accounting entries are reversed.' },
      { q: 'How do I forgive a late fee?', a: 'Open the lease, Open charges tab, and press Waive on the late fee with a reason. To forgive several charges at once, tick them and press Waive selected.' },
      { q: 'Where do I keep the tenant\'s CNIC copy and agreement?', a: 'Open the lease, Documents tab, choose the category (Tenancy agreement, CNIC front, CNIC back, Police registration, E-stamp paper…) and upload the file or photo.' },
      { q: 'How is our commission charged?', a: 'On a new lease, enter the letting commission from the tenant (added to their ledger) and from the owner (deducted from the owner\'s account), and the management fee percentage, which is deducted from the owner\'s rent each time it is paid.' },
    ],
    internal: ['Lease columns due_day, due_next_month, raise_percent, next_raise (YYYY-MM), agreement_expiry, mgmt_fee_pct, commission_tenant, commission_owner, pay_route, default_account_id (v1.151). Raises are applied in generateCharges (lease_raises table). Expiry notices from the rent tick at 60/30/7/0 days. Commission and fees post to 4610 Management & Letting Fees.', 'Tables leases, rent_charges (gen_key unique per period), rent_payments, rent_allocations, rent_followups (rentalSchema.js). Cash basis: Dr treasury, Cr 4600 Rental Income / 2650 owners / 2660 deposits / 2670 advance (accounts created on first use). Charges are raised by the 30-minute rent tick and on opening a lease. Plan feature rentals (FEATURE_GATES, first tier Agency Growth). Permission area: payments.'],
  },
  'rent-plan': {
    title: 'Waive several charges and build a custom rent plan', since: 'v1.166', module: 'Rentals',
    who: 'Agency staff with the Payments permission (waiving and editing charges needs approve rights; the rent plan needs edit rights), where your plan includes rentals',
    keywords: ['waive', 'bulk waive', 'waive all', 'forgive rent', 'custom rent', 'rent plan', 'rent schedule', 'step up', 'different rent', 'rent free month', 'discount month', 'edit charge', 'change due date'],
    steps: [
      'Open Menu > Rentals > Leases & Tenants and open the lease.',
      'To waive several charges: on Open charges, tick the charges (the box at the top ticks all of them that can be waived) and press Waive selected. Check the list and the total, type the reason and press Waive.',
      'To change one charge: press Edit on it, change the amount, the due date or what it is shown as, give the reason and press Save charge.',
      'To give the tenant their own schedule: press Rent plan and choose Custom plan.',
      'Under Add months choose the first month, how many, the rent, how often and the due day, then press Add. For a step-up, add the first months, change the rent and add the next ones.',
      'Change any row: amount, due date, month or the wording the tenant sees. Add a rent row or a one-off charge (maintenance, parking) where needed, then press Save plan.',
      'Each row is charged a few days before it is due, reminded and paid like normal rent. To go back to the same rent every period, open Rent plan, choose Standard and save.',
    ],
    limits: ['Charges that are part paid, settled or have a payment being checked cannot be waived; void the receipt first.', 'A charge cannot be made lower than what has already been paid on it.', 'A custom plan cannot bill a month that already has rent on the lease. Leave that month out, or waive the existing charge first.', 'While the custom plan is on, the standard rent and the yearly increase stop. Rows already charged stay; change those on Open charges.', 'Waiving cannot be undone; add the charge again if needed.'],
    faq: [
      { q: 'The tenant has 11 overdue months the owner has forgiven. How do I clear them?', a: 'Open the lease, Open charges, tick the box at the top (or the months you want), press Waive selected and give the reason.' },
      { q: 'Rent is 100,000 for six months and 120,000 after that.', a: 'Rent plan > Custom plan. Add 6 months at 100,000, change the rent to 120,000 and add the next months, then Save plan.' },
      { q: 'Can I go back to the normal monthly rent?', a: 'Yes. Rent plan > Standard > Save plan. The normal rent starts again after the last month the custom plan charged.' },
    ],
    internal: ['Bulk waive POST /api/rentals/leases/:id/charges/waive {charge_ids, reason} (payments approve); skipped rows are returned with a reason. Edit charge PUT /api/rentals/charges/:id {amount, due_date, note, reason} (payments approve). Plan GET/PUT /api/rentals/leases/:id/plan (payments edit). leases.billing standard|custom and leases.auto_from; rows in rent_plan_items become rent_charges (gen_key plan:<id>) in generateCharges when due within the lead days. Rent charges with a note show the note as their label.'],
  },
  'rent-register': {
    title: 'Rent register, owner accounts and Excel import', since: 'v1.151', module: 'Rentals',
    who: 'Agency staff who handle payments (the Payments permission), where your plan includes rentals',
    keywords: ['rent register', 'rent sheet', 'monthly rent', 'owner account', 'owner statement', 'landlord statement', 'payout', 'pay owner', 'import tenants', 'excel import', 'transfer to owner', 'deduction to owner', 'remove owner', 'delete owner', 'change owner', 'delete tenant', 'remove tenant', 'delete lease', 'management fee', 'raise month'],
    steps: [
      'Open Menu > Rentals > Rent Register and pick the month. Each tenant is one row: rent, due date, Received or Pending, balance, where the money went, agreement expiry, yearly raise month, additions and deductions for the owner, and remarks.',
      'To bring in the sheet you keep today, press Import from Excel, choose the file and the account rent marked Received went into, and press Check the file.',
      'Check each row: rows with a problem are shown in red with the reason. Press Import to create the tenants, owners and leases; balances owed from before, this month\'s received rent and owner deductions come in too.',
      'When rent comes in, open the tenant and press Record payment. Under Where the money went choose your bank account, or Paid directly to the owner when the tenant paid the owner.',
      'Open Rentals > Owners and an owner to see what you hold for them this month and in total.',
      'Press Pay the owner to record the transfer to the owner, or Add or deduct for an additional payment, an expense you paid for them, or another deduction.',
      'Press Statement PDF to send the owner their monthly statement. Download Excel on the register gives you the month as a spreadsheet.',
    ],
    limits: ['The import reads the first sheet and up to 1,000 rows. The same tenant at the same address is never imported twice.', 'Owners are matched by name (or phone), so spell an owner the same way on every row.', 'Rent paid straight to the owner cannot be more than the rent open on the lease.', 'Management fees are taken from rent as it is paid; voiding the receipt takes the fee back too.'],
    faq: [
      { q: 'What does Held for the owner mean?', a: 'Rent you collected for the owner, plus additional payments, less your fees, deductions, expenses paid for them and what you already paid them. A minus figure means the owner owes you (for example fees on rent they received directly).' },
      { q: 'My sheet has no phone numbers.', a: 'Import it anyway. Open each tenant later and add a phone or email so reminders and portal access work.' },
      { q: 'How do I remove an owner from a tenant (our own property, or the wrong owner)?', a: 'Open Rentals > Leases & Tenants, open the lease and press Edit. Set Rent belongs to: Us (our own property) to remove the owner, or choose another owner, and save. The register then shows Our property, and the owner leaves the Owners list once no lease is theirs. The owner\'s contact is not deleted. If the owner\'s account still has entries for this lease (fees, commission, deductions or payouts), you are told which; void them first on Rentals > Owners > the owner.' },
      { q: 'How do I delete a tenant entered by mistake?', a: 'Open the lease (Rentals > Leases & Tenants, or click the tenant on the Rent Register) and press Delete. The lease, its charges and reminders are removed and it leaves the register; the tenant\'s contact stays in Contacts. If rent was confirmed on it, void those receipts on the lease\'s Payments tab first; payments waiting to be checked must be declined; owner account entries must be voided on the owner\'s page. If the tenancy was real and has finished, use End lease instead so the history is kept.' },
    ],
    internal: ['Owner removal (v1.167): cleanLease sets owner_contact_id null when collect_for is agency; updateLease refuses an owner change while active owner_entries for that lease and owner exist (ownerChangeBlockers). Register shows Our property for agency leases even if an old owner id lingers. deleteLease (DELETE /api/rentals/leases/:id, payments:delete) refuses while non-rejected/non-void rent_payments or active owner_entries exist; otherwise deletes charges/followups/plan/raises/void+rejected payments/lease documents, nulls owner_entries.lease_id and pay_checkouts.lease_id.', 'services/rentRegister.js: register(month), ownerHeld (from rent_allocations on owner leases not paid direct, plus owner_entries), ownerStatement, Excel export with per-owner tints, readSheet/planImport/commitImport (header aliases in FIELDS). owner_entries kinds addition/fee/commission/deduction/expense/payout post to 2650 and 4610 or a treasury account. rent_payments.direct_to_owner=1 has no journal.'],
  },
  'tenant-rent-portal': {
    title: 'Tenants pay rent from their portal', since: 'v1.142', module: 'Rentals',
    who: 'Tenants with portal access, and the staff who verify their payments',
    keywords: ['tenant portal', 'pay rent', 'rent payment', 'rent proof', 'rent receipt', 'verify rent', 'rent online', 'tenant login'],
    steps: [
      'On the lease, press Give portal access and share the login and temporary password with the tenant. They sign in at your address /portal/login.',
      'The tenant opens Rent and sees what is due, their statement, and their payments and receipts.',
      'They press Pay rent, tick what they are paying and either pay online (where you connected a payment gateway) or pay by bank / wallet and report it with the transaction ID and a slip.',
      'You get a notification. Open Rentals > Rent Payments, check the proof against the bank or wallet, and press Under verification while you check.',
      'Press Mark paid, choose where you verified it and the account it reached. The receipt is issued, the tenant is notified and their ledger updates. Press Decline with a reason if it cannot be confirmed.',
    ],
    limits: ['Online payments are confirmed with the payment provider by the server and need no verification.', 'The tenant never sees the owner, your internal notes or your bank account names.'],
    faq: [
      { q: 'The tenant does not see Rent in the portal.', a: 'Rent shows only once they have a lease, and where your plan includes the tenant portal.' },
      { q: 'The tenant also bought a plot from us.', a: 'One login covers both: Payments for their plot and Rent for their rental.' },
    ],
    internal: ['Portal API /api/portal/rent (plan feature rent_portal, first tier Agency Pro). Proof uploads go to rent-slips. Online: createRentCheckout in gateways.js stores lease_id and rent_charge_ids on pay_checkouts; settle() posts through postOnlineRent; return link goes to /portal/rent.'],
  },
  'rent-reminders': {
    title: 'Rent reminders by email and WhatsApp', since: 'v1.142', module: 'Rentals',
    who: 'Admins who set the schedule; staff who send one-tap reminders',
    keywords: ['rent reminder', 'overdue rent', 'whatsapp reminder', 'email reminder', 'follow up tenant', 'rent template'],
    steps: [
      'Open Menu > Rentals > Rent Reminders and set when tenants are reminded: days before, on the due date, and every few days while overdue.',
      'Switch email on. Emails come from your verified sender in Settings > Email.',
      'For WhatsApp, add a rent template in Settings > WhatsApp, have it approved by WhatsApp and tick Approved. Then choose it here and match each value ({{1}}, {{2}} ...) to the tenant name, amount, due date and so on.',
      'On each lease, tick that the tenant agreed to WhatsApp messages. Only those tenants get automatic WhatsApp reminders.',
      'On Rentals > Rent Overview, the due list has a WhatsApp and an Email button for a one-tap reminder to that tenant.',
      'Each lease shows the reminders sent, and why one could not be sent.',
    ],
    limits: ['A tenant gets at most one automatic reminder per channel per day.', 'WhatsApp reminders need an approved template; a tenant who replies STOP is never messaged again.', 'Emails count against your email allowance.'],
    faq: [{ q: 'A reminder shows "Not sent".', a: 'Hover or read the reason on the lease\'s Follow-ups tab: usually no template chosen, no consent ticked, no email address, or the email allowance is used up.' }],
    internal: ['runRentTick (index.js, every 30 min via forEachTenantAsync) raises charges and sends reminders; dedupe keys email:<lease>:<date> and wa:<lease>:<date> in rent_followups. Setting key rent_settings (JSON). WhatsApp goes through sendTemplateMessage with the system actor (Finance Manager or Super Admin).'],
  },
  'reinstate-employee': {
    title: 'Reinstate a terminated employee', since: 'v1.141', module: 'HRM',
    who: 'HR and admins who can approve employees',
    keywords: ['reinstate', 'reactivate', 'terminated', 'rehire', 'undo termination', 'terminated by mistake', 'active again'],
    steps: [
      'Open HRM > Employees. Terminated staff are hidden by default, so set the status filter to "terminated".',
      'Open the employee\'s profile and choose Reinstate.',
      'If they have a login, leave "Switch their login back on" ticked so they can sign in again, or untick it to keep the login off.',
      'Choose Reinstate. They are Active again and show in the normal staff list.',
    ],
    limits: ['Switching the login back on uses one seat on your plan. If your plan is full, deactivate or delete another user first, or untick the login option.', 'The termination date and reason are cleared from the profile; the activity log keeps a record of both.'],
    faq: [
      { q: 'The employee is "Inactive", not "Terminated".', a: 'Use the Reactivate button on their profile instead. Reinstate is only for terminated staff.' },
      { q: 'Will their old payroll and attendance come back?', a: 'Nothing was removed when they were terminated, so all of it is still on their profile.' },
    ],
    internal: ['POST /api/hrm/employees/:id/reinstate (hrm:approve). Sets status active, clears terminated_date/termination_reason, sets users.active=1 when restore_login is not false (seat check). Audit "Employee reinstated" keeps the old date and reason.'],
  },
  'delete-user': {
    title: 'Delete a user login', since: 'v1.141', module: 'Settings',
    who: 'Admins who can delete in Settings',
    keywords: ['delete user', 'remove user', 'delete login', 'remove staff', 'free seat', 'delete account', 'remove access'],
    steps: [
      'Open Menu > Settings > Users.',
      'Find the person and choose Delete, then confirm.',
      'Their session ends right away and the login is closed for good. Their email and phone can be used for a new account.',
    ],
    limits: [
      'Deleting cannot be undone. To stop someone signing in for a while, use Edit and untick "Account active" instead.',
      'Their leads, sales, receipts and activity history stay and keep showing their name. Reassign their open leads if someone else should follow them up.',
      'You cannot delete your own login, and the workspace always keeps at least one active user with full access.',
      'If the person is also an employee, the employee record and its HR history stay in HRM. Terminate the employee separately if they have left.',
    ],
    faq: [{ q: 'Does deleting a user free a seat on my plan?', a: 'Yes. Deleted and deactivated users do not count towards your plan\'s team members.' }],
    internal: ['DELETE /api/settings/users/:id (settings:delete). Soft delete: users.deleted_at set, active=0, email becomes deleted-<id>@removed.invalid, phone NULL, password and 2FA wiped, token_version bumped, employees.user_id unlinked. Row kept so agent_id/created_by references still resolve to the name. Audit "Deleted user" keeps the old email.'],
  },
  'one-email-one-account': {
    title: 'One email, one account', since: 'v1.58', module: 'Settings',
    who: 'Admins adding users, employees, vendors and developers',
    keywords: ['email', 'already exists', 'duplicate', 'second account', 'same email', 'invite'],
    steps: ['Use a different email address for each person or company.', 'To change someone\'s role, edit the existing user (Settings > Users) instead of adding them again.'],
    limits: ['Capital letters and spaces make no difference when emails are compared.'],
    faq: [{ q: 'I see "This email already exists".', a: 'That address is already used by another account, employee, vendor, developer or invitation. Use another address or edit the existing record.' }],
    internal: ['Search all login types for the address before telling a tenant it is free.'],
  },
  'field-location': {
    title: 'Field agent location sharing and coverage', since: 'v1.6', module: 'My Space', video: 'field-coverage-admin',
    who: 'Field staff share; managers and HR read the coverage view',
    keywords: ['location sharing', 'share location', 'field coverage', 'field agent', 'tracking', 'consent', 'gps', 'coverage'],
    steps: [
      'An administrator switches location sharing on for the workspace. It stays off until they do.',
      'Each employee sees a consent notice first. In My Space > My Location they choose when to share and can stop at any time.',
      'Managers open My Space > Field Coverage to see which agents shared recently and where.',
    ],
    limits: ['Only people who agreed to the notice can be seen, and only while they share.', 'Two training videos cover this: one for administrators and HR, one for field staff.'],
    faq: [{ q: 'Why does an agent not appear on Field Coverage?', a: 'They have not agreed to the notice, have stopped sharing, or location sharing is not switched on for the workspace.' }],
    internal: ['Offline readings are queued on the phone and sent when the connection returns.'],
  },
  'basics-add-lead': {
    title: 'Add a lead', since: 'v1.0', module: 'CRM',
    who: 'Sales agents and managers',
    keywords: ['add lead', 'new lead', 'create lead', 'enter lead', 'add contact', 'new contact', 'add enquiry'],
    steps: [
      'Open CRM > Leads in the menu and press Add Contact (top right).',
      'Fill in the name and phone number. Email, address and notes are optional.',
      'Under CRM information choose the lead source, lead stage, priority and, if you wish, the assigned sales agent, interested project and follow-up date.',
      'Press Save. The lead appears in the Leads list and on the assigned agent\'s follow-up list.',
    ],
    limits: ['Agents who only see their own records are the assigned agent automatically.', 'To add many leads at once use Import on the Contacts page.'],
    faq: [{ q: 'Where do I see my new lead?', a: 'In CRM > Leads. Search by name or phone.' }],
    internal: [],
  },
  'basics-schedule-appointment': {
    title: 'Schedule an appointment or site visit', since: 'v1.0', module: 'CRM',
    who: 'Sales agents and managers',
    keywords: ['appointment', 'add appointment', 'schedule appointment', 'book appointment', 'site visit', 'schedule visit', 'meeting with client', 'visit'],
    steps: [
      'Open CRM > Appointments in the menu and press Schedule a visit.',
      'Choose the lead or customer, the property or project, the date and time, and the agent who will go.',
      'Press Save. The visit shows in the Appointments list and the person is reminded before it starts.',
    ],
    limits: ['You need permission to edit CRM records to schedule a visit.'],
    faq: [],
    internal: [],
  },
  'project-link': {
    title: 'Link properties to projects', since: 'v1.147', module: 'Properties, Projects',
    who: 'Staff whose role can add properties; creating a project from the property form also needs permission to create projects',
    keywords: ['project', 'add project', 'new project', 'create project', 'project code', 'society', 'housing scheme', 'link property', 'project required', 'no project', 'standalone', 'resale'],
    steps: [
      'To add a project on its own, open Projects > All Projects and press Add project. Only the name is needed; leave the code empty and one is made from the name.',
      'While adding a property, open the Project list and choose "+ New project". Type the name, pick the type and location, and press Create project. The new project is selected on the property.',
      'Housing societies and developers: every property must have a project, so plot numbers, the plot map and allotment letters stay correct.',
      'Agencies: the project is optional. Leave it as "No project" for a standalone resale or rental home, or pick a project or society (for example DHA Phase 2) to group listings.',
      'To change the rule, open Settings > System settings and set "Every property needs a project" to Automatic, Yes, always, or No, it is optional.',
    ],
    limits: ['Automatic asks for a project once the workspace has a development project with numbered plots.', 'A project with units or sales cannot be deleted.'],
    faq: [
      { q: 'Why can I not save a property without a project?', a: 'Your workspace runs a housing scheme, so every unit must belong to a project. Choose "+ New project" in the Project list, or ask an admin to change "Every property needs a project" in Settings > System settings.' },
      { q: 'Can I change the project code later?', a: 'Yes. Open the project, press Edit and type a new code. Codes must be unique.' },
    ],
    internal: ['Setting project_required: auto | on | off (services/projectLink.js projectRequired; auto uses the same test as allotment letters). Enforced in POST/PUT /api/properties when project_id is sent. GET /api/billing/status returns project_required. Projects: code optional, autoProjectCode() from name initials, numbered -2, -3 when taken.'],
  },
  'basics-add-property': {
    title: 'Add a property', since: 'v1.0', module: 'Properties',
    who: 'Property managers and administrators',
    keywords: ['add property', 'new property', 'create property', 'add listing', 'new listing', 'add unit', 'add plot', 'add house', 'add flat'],
    steps: [
      'Open Properties > Inventory and press Add property, or open Properties > Add Property directly.',
      'Fill in the title, project, type, size, price and location. If the project is not in the list yet, choose "+ New project" to add it without leaving the form. Add photos and documents if you have them.',
      'Press Save as draft to keep working later, or Save & publish if your role may approve listings. Otherwise it goes to Listing Approvals.',
    ],
    limits: ['Draft properties are not shown on your website until they are published.'],
    faq: [],
    internal: [],
  },
  'basics-installment-plan': {
    title: 'Sell a property on a payment plan', since: 'v1.0', module: 'Customers, Payments',
    who: 'Sales and accounts staff',
    keywords: ['installment plan', 'create installment', 'create installments', 'make installments', 'payment plan', 'new property sale', 'new sale'],
    steps: [
      'Open Customers > Sales & Bookings and press New property sale.',
      'Choose the customer and property, then enter the sale price, discount, booking amount and advance (if any).',
      'Enter how many monthly payments there will be and the first due date. The preview shows each due date and amount before you save. Add balloon payments if the plan has them.',
      'Press Create. The schedule appears under Payments > Installments. When money comes in, record it with a receipt voucher.',
    ],
    limits: ['The schedule is fixed once the sale is confirmed; edit the sale rather than a single payment.'],
    faq: [],
    internal: [],
  },
  'basics-receipt-voucher': {
    title: 'Create a receipt voucher', since: 'v1.0', module: 'Receipt Vouchers',
    who: 'Accounts staff',
    keywords: ['create voucher', 'receipt voucher', 'create voucher', 'new receipt', 'record payment', 'new expense voucher'],
    steps: [
      'Open Accounting > Receipt Vouchers and press New receipt. (For money you spent, open Accounting > Expense Vouchers and press New expense voucher.)',
      'Choose the customer and, if the payment is for a sale, the sale or payment.',
      'Enter the amount, date and how it was paid (cash, bank or cheque).',
      'Press Submit. You can then download the voucher as a PDF from its page.',
    ],
    limits: ['You need permission to create payments or accounting entries.'],
    faq: [],
    internal: [],
  },
  'edit-bank-accounts': {
    title: 'Edit bank, cash and other accounts', since: 'v1.92', module: 'Accounting',
    who: 'Accounts staff and administrators',
    keywords: ['edit bank account', 'rename bank account', 'opening balance', 'change opening balance', 'delete account', 'main bank account', 'chart of accounts'],
    steps: [
      'Open Accounting > Chart of Accounts.',
      'Find the account (for example Main Bank Account) and press Edit.',
      'Change the name and, if needed, the opening balance, then press Save. Only the difference is posted against Capital, so your books stay balanced.',
      'To remove an account you never use, press Delete. It must have no transactions and no sub-accounts.',
    ],
    limits: ['Accounts that receipts, expenses and payroll post to automatically can be renamed but not deleted or deactivated.', 'You need Accounting edit or delete permission.'],
    faq: [],
    internal: ['Opening balance changes are journal entries with source "opening". Deleting an account removes its opening entry only.'],
  },
  'lead-routing-conversion': {
    title: 'Lead routing and the Lead Conversion report', since: 'v1.15', module: 'Settings, CRM',
    who: 'Sales managers and administrators',
    keywords: ['lead routing', 'assign leads', 'round robin', 'weighted', 'duplicate', 'duplicates', 'merge', 'response time', 'conversion', 'who gets the lead', 'unassigned'],
    steps: [
      'Open Settings > Lead Routing and add rules. They are checked in order and the first match wins. A rule can match source, city, property type and project.',
      'Choose how a rule shares leads: round robin or weighted. Only active, available agents on the rule\'s team who are under their open-lead limit are chosen.',
      'If nobody is eligible the lead goes to the rule\'s fallback owner, then the workspace default owner, then the sales manager. Otherwise it waits unassigned and the manager is told.',
      'Open CRM > Lead Conversion to see how leads move from enquiry to response, appointment and won, with the counts behind each percentage.',
    ],
    limits: ['Saving or switching on a rule never moves leads that are already assigned.', 'A repeat enquiry from someone already in the CRM keeps their owner.', 'Two enquiries that share a phone or email but have different names stay separate until a manager reviews and merges them under Lead Routing > Duplicates.'],
    faq: [{ q: 'Why did a lead not go to the agent I expected?', a: 'Rules run in order and an agent must be available, on the rule\'s team and under their open-lead limit.' }, { q: 'A conversion rate shows a dash.', a: 'There is nothing to measure yet, so no percentage is shown.' }],
    internal: ['Assignment is written in one database transaction so simultaneous leads cannot read the same round-robin position.'],
  },
  'lead-scoring': {
    title: 'Lead scoring and the follow-up queue', since: 'v1.73', module: 'CRM',
    who: 'Sales agents and managers on plans that include it (from Agency Pro)',
    keywords: ['lead scoring', 'score', 'hot lead', 'warm lead', 'cold lead', 'follow-up queue', 'follow up queue', 'reminder', 'overdue follow-up', 'who to call first', 'gone quiet'],
    steps: [
      'Open CRM > Lead Scoring. The Follow-up queue tab lists leads whose follow-up is overdue or due today, and warm or hot leads that have gone quiet with nothing scheduled.',
      'Call straight from the row, or choose Remind tomorrow to put a follow-up task on the lead for the next day.',
      'Open the Lead scores tab to see every open lead ranked from 0 to 100. Hot is 65 or more, warm 40 or more. Click Hot, Warm or Cold to filter.',
      'Each score shows the reasons behind it, such as recent activity, the stage, a known budget or a specific property asked about.',
    ],
    limits: ['Scores are worked out when you open the page from what the CRM already holds; they are a guide for who to call first, not a prediction.', 'Lost and won leads, customers and demo contacts are not scored.', 'An agent who sees only their own leads sees only their own scores and queue.'],
    faq: [{ q: 'Why is a lead cold?', a: 'Little recent activity, an early stage or missing details. Logging a call or note, setting a budget or moving the stage raises the score.' }, { q: 'I cannot see Lead Scoring.', a: 'It is part of Agency Pro and the plans above it. An administrator can upgrade under Settings > Plan & Billing.' }],
    internal: ['Computed on demand in services/leadScoring.js; nothing is stored. The plan gate is the lead_scoring feature in services/plans.js FEATURE_GATES.'],
  },
  'follow-up-sequences': {
    title: 'Follow-up sequences', since: 'v1.15', module: 'CRM',
    who: 'Sales teams that email or message leads automatically',
    keywords: ['sequence', 'sequences', 'follow-up', 'follow up', 'drip', 'automatic email', 'nurture', 'reminder', 'sender', 'verified sender', 'workflow', 'automation', 'stage changed', 'tag added', 'lead assigned', 'trigger'],
    steps: [
      'Open CRM > Follow-up Sequences and start from a ready template (new inquiry, viewing follow-up, long-term nurture).',
      'Set what starts it: by hand, a new website enquiry, a viewing booked or completed, the lead moving to a stage you choose, a tag being added (for example VIP), or the lead being assigned to an agent. Add steps: emails or tasks with waits.',
      'Verify your company domain and create a sender address under Settings > Email. Only verified senders can send.',
      'Check the first message with a test send to yourself, then switch the sequence on.',
    ],
    limits: ['A sequence stops when the customer replies, books a viewing, opts out, or the lead is won or lost.', 'It waits if there is no verified sender or no email allowance left on your plan.', 'French and Arabic templates are machine-prepared and need a native read before use.'],
    faq: [{ q: 'Why are my sequence emails not sending?', a: 'Check that you have a verified sender, the contact has not opted out, and your plan\'s email allowance is not used up.' }],
    internal: ['Reply detection needs an inbound domain on the server; without it staff use Pause or "Customer replied".'],
  },
  'maps-navigate': {
    title: 'Maps and the Navigate button', since: 'v1.60', module: 'Properties, Visits, Field Coverage', video: 'field-coverage-admin',
    who: 'Everyone who views properties, visits or Field Coverage',
    keywords: ['map', 'maps', 'navigate', 'directions', 'location', 'pin', 'field coverage', 'google maps', 'satellite', 'street'],
    steps: [
      'Field Coverage (My Space > Field Coverage) shows each agent as a marker. It refreshes about every 15 seconds.',
      'On a property, drag the pin when adding or editing it and use the place search to jump to an address.',
      'Press Navigate on a property or visit to open Google Maps (Apple Maps on iPhone and Mac) with directions to the spot.',
    ],
    limits: ['On busy teams only the most recent agents are drawn so phones stay fast.', 'Satellite view is available only where your plan includes it.'],
    faq: [{ q: 'The map shows fewer agents than I have.', a: 'Only the most recently reporting agents are drawn on busy teams. Open the list view for everyone.' }],
    internal: ['Free map is the default. Google, MapTiler (satellite) and LocationIQ are optional keys set on the deployment.'],
  },
};

const tidy = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map((w) => (w.length > 3 && /[^siu]s$/.test(w) ? w.slice(0, -1) : w)).join(' ');
const STOPW = new Set(['how', 'do', 'does', 'did', 'can', 'the', 'and', 'for', 'what', 'where', 'which', 'with', 'from', 'this', 'that', 'is', 'are', 'was', 'to', 'in', 'on', 'of', 'my', 'me', 'i', 'a', 'an', 'it', 'new', 'tell', 'show', 'explain', 'about', 'use', 'work', 'works', 'doe', 'have', 'has', 'option', 'workspace', 'mean', 'when', 'why', 'which', 'there', 'get', 'can', 'will', 'would', 'should', 'add', 'create', 'edit', 'delete', 'view', 'open', 'send', 'make', 'change', 'save', 'do', 'need', 'want', 'please', 'help']);
const sing = (w) => (w.length > 3 && /[^siu]s$/.test(w) ? w.slice(0, -1) : w);
const toks = (s) => tidy(s).split(' ').filter((w) => w.length >= 2 && !STOPW.has(w) && !STOPW.has(sing(w)));

/**
 * Search guides (and release items) for a question. Returns best matches first.
 * `platform` also searches console-only release items and each guide's internal notes.
 */
export function searchKnowledge(question, { platform = false, log = CHANGELOG } = {}) {
  const qt = toks(question);
  if (!qt.length) return [];
  const releases = platform ? log : tenantChangelog(log);
  const out = [];
  for (const [key, g] of Object.entries(GUIDES)) {
    const hay = tidy([g.title, g.module, ...g.keywords, ...g.faq.map((f) => f.q), ...(platform ? g.internal || [] : [])].join(' '));
    let score = 0, matched = 0;
    for (const w of qt) { if (hay.includes(` ${w} `) || hay.startsWith(`${w} `) || hay.endsWith(` ${w}`)) { score += 2; matched++; } else if (w.length > 4 && hay.includes(w)) { score += 1; } }
    if (tidy(question).includes(tidy(g.title))) { score += 6; matched = qt.length; }
    if (score >= 2) out.push({ type: 'guide', key, score: score * 5, coverage: matched / qt.length, guide: g });
  }
  for (const r of releases) for (const it of r.items) {
    if (it.guide) continue; // covered by its guide
    const hay = tidy(`${r.title} ${it.text} ${it.where || ''}`);
    let score = 0; for (const w of qt) if (w.length > 3 && hay.includes(w)) score += 1;
    if (score >= 2) out.push({ type: 'release', version: r.version, score, title: r.title, item: it });
  }
  // every screen in the menu (generated from the app's own navigation), so Ask can answer for any screen
  const seenPath = new Set();
  for (const sc of SCREENS) {
    if (seenPath.has(sc.path)) continue; seenPath.add(sc.path);
    const about = SCREEN_NOTES[sc.path] || '';
    const hay = tidy(`${sc.label} ${sc.section} ${about}`), label = tidy(sc.label);
    let score = 0, matched = 0; for (const w of qt) { if (` ${label} `.includes(` ${w} `)) { score += 3; matched++; } else if (hay.includes(` ${w} `) || hay.startsWith(`${w} `)) { score += 1; } }
    const named = tidy(question).includes(label) && label.length > 3; if (named) score += 5;
    if (score >= 3) out.push({ type: 'screen', score, named, coverage: matched / qt.length, screen: { ...sc, about } });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Every guide, grouped for the console knowledge base (newest release first). */
export const guideList = () => Object.entries(GUIDES).map(([key, g]) => ({ key, ...g })).sort((a, b) => b.since.localeCompare(a.since, undefined, { numeric: true }));

/** Rank free-form documents ({id,title,keywords,text}) against a question. Titles and keywords weigh more than body text. */
export function searchDocs(question, docs, limit = 3) {
  const qt = [...new Set(toks(question))];
  if (!qt.length) return [];
  const prepared = docs.map((d) => ({ d, t: ` ${tidy(d.title)} `, k: ` ${tidy(d.keywords || '')} `, b: ` ${tidy(d.text)} ` }));
  const N = prepared.length;
  const df = Object.fromEntries(qt.map((w) => [w, prepared.filter((p) => p.t.includes(` ${w} `) || p.k.includes(` ${w} `) || p.b.includes(` ${w} `)).length]));
  const idf = (w) => Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5));
  const total = qt.reduce((s, w) => s + idf(w), 0) || 1;
  return prepared.map((p) => {
    let score = 0, hit = 0;
    for (const w of qt) {
      const inT = p.t.includes(` ${w} `), inK = p.k.includes(` ${w} `), inB = p.b.includes(` ${w} `);
      if (!inT && !inK && !inB) continue;
      hit += idf(w);
      score += idf(w) * ((inT ? 3 : 0) + (inK ? 2.5 : 0) + (inB ? 1 : 0));
    }
    return { doc: p.d, score, coverage: hit / total };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
