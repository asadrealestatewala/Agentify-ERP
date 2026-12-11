// Guided product tours. One source for: the in-app tour (client/src/components/ProductTour.jsx), the "Take the tour" button, and Ask
// (the matching guide in guides.js repeats each tour in words). A step points at `data-tour="<target>"` in the client code; a step
// whose target is not on screen (hidden by role, plan or screen size) is skipped. Bump `version` to show a tour again to everyone.
// RULE: when a feature of a module changes, update that module's tour steps here and its guide in guides.js in the same change.
// Write for customers in plain words; never mention the console or platform administrators.
export const TOURS = {
  main: {
    title: 'Welcome tour', guide: 'product-tour', version: 1, autostart: true,
    steps: [
      { target: 'search', title: 'Search everything', text: 'Type a name, phone number, property or invoice to jump straight to it.' },
      { target: 'nav', title: 'Your menu', text: 'Everything you are allowed to use is here. Groups such as CRM or Accounting open to show their pages.' },
      { target: 'arrange-menu', title: 'Make the menu yours', text: 'Press Arrange my menu to drag groups into your order, hide what you do not use and pin the pages you open every day.' },
      { target: 'menu-button', title: 'Open the menu', text: 'On a phone, tap here to open the full menu.' },
      { target: 'mobile-tabs', title: 'Quick tabs', text: 'The bottom bar takes you to the pages you use most.' },
      { target: 'ask', title: 'Ask for help or numbers', text: 'Ask a question in your own words, such as "how many leads this month?" or "how do I add a payment?".' },
      { target: 'notifications', title: 'Notifications', text: 'Reminders, approvals and updates from your team show up here.' },
      { target: 'appearance', title: 'Make it yours', text: 'Switch between light and dark and change how the app looks.' },
      { target: 'take-tour', title: 'See this again any time', text: 'Press this button whenever you want the tour again.' },
    ],
  },
  backup: {
    title: 'Backup & restore tour', guide: 'workspace-backup', version: 1, autostart: true, path: '/settings/backup',
    steps: [
      { target: 'workspace-backup-make', title: 'Everything in one file', text: 'Press Make a full backup to pack every record, account, team member and uploaded file into one zip. We e-mail you when it is ready to download.' },
      { target: 'workspace-backup-restore', title: 'Bring it back', text: 'If data is ever lost, upload the zip here. We check it, show you what is inside, and save a copy of the current data before restoring.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  shifts: {
    title: 'Office hours & shifts tour', guide: 'office-hours', version: 1, autostart: true, path: '/hrm/shifts',
    steps: [
      { target: 'schedule-tabs', title: 'Hours in four tabs', text: 'Office hours for everyone, Shifts for teams that work other times, Employee hours to give anyone a shift or their own hours, and the Late & absent rules payroll uses.' },
      { target: 'office-hours-form', title: 'Set the office hours', text: 'Tick the working days, set the start, end and break, and how many minutes late still count as on time.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  bills: {
    title: 'Recurring bills tour', guide: 'recurring-bills', version: 1, autostart: true, path: '/accounting/bills',
    steps: [
      { target: 'bills-add', title: 'Add a bill once', text: 'Add internet, electricity, SIM packages, groceries or salaries with the day they are due, for example the 1st or the 5th, and how often they repeat.' },
      { target: 'bills-stats', title: 'What you owe soon', text: 'See what is overdue and what falls due this week and this month.' },
      { target: 'bills-upcoming', title: 'Coming up', text: 'Every due date in order. Press Pay to pay it from cash or bank; the expense voucher is made for you. Skip a month that was waived.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  deals: {
    title: 'Token & bayana tour', guide: 'brokerage-deals', version: 1, autostart: true, path: '/sales/deals',
    steps: [
      { target: 'deal-new', title: 'Receive a token', text: 'When a client reserves a property, record the refundable token here. It is held for the client, not counted as your income.' },
      { target: 'deal-list', title: 'Your deals', text: 'Each deal shows the token, the bayana (token included), the sale price, what has been received and what is still owed to the seller. Open one to confirm bayana, close the sale or pay the seller.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  deleteRequests: {
    title: 'Delete requests tour', guide: 'delete-linked-records', version: 1, autostart: false, path: '/delete-requests',
    steps: [
      { target: 'delete-requests-list', title: 'Requests to delete', text: 'Each request shows the record, what it is linked to, why it should go and who asked. The workspace owner presses Review to approve or reject; others can withdraw their own while it waits.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  booking: {
    title: 'Book training tour', guide: 'book-training', version: 2, autostart: true, path: '/book-training',
    steps: [
      { target: 'booking-services', title: 'Online or at your office', text: 'Choose a free online session on Google Meet or an onsite visit. The onsite price is for your own city.' },
      { target: 'booking-slots', title: 'Only free times', text: 'Pick a day and a time. Times already booked by others are not shown, so there is never a clash.' },
      { target: 'booking-book', title: 'Book', text: 'An online session is free: no invoice, nothing to pay. For an onsite visit the invoice is made at once and the time is held for 24 hours.' },
      { target: 'booking-list', title: 'Your bookings', text: 'We confirm by email and WhatsApp, with the Google Meet link for an online session. For an onsite visit, enter the transaction ID and attach the payment screenshot here first.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  support: {
    title: 'Help & Support tour', guide: 'support-desk', version: 1, autostart: true, path: '/support',
    steps: [
      { target: 'support-new', title: 'Ask us anything', text: 'Press New ticket to send a question or report a problem. Give the page you were on and what you expected.' },
      { target: 'support-language', title: 'Your own language', text: 'Choose English or your country language. Our replies and the e-mails you get come in the language you pick.' },
      { target: 'support-list', title: 'Follow your tickets', text: 'Open a ticket to read replies, add more details or files, and mark it solved when you are happy.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  emailInbox: {
    title: 'Email inbox tour', guide: 'email-inbox', version: 2, autostart: true, path: '/inbox',
    steps: [
      { target: 'email-inbox-list', title: 'Your email conversations', text: 'Every email your team sends to a contact, and every reply that comes back (campaign replies too), is here. Use Mine, Unread and Unassigned to sort them.' },
      { target: 'email-inbox-reply', title: 'Answer from your own address', text: 'Choose the From address, write your answer and press Send reply. The customer sees your company address.' },
      { target: 'email-compose-extras', title: 'Signature, saved replies, send later', text: 'Add your signature, insert a saved reply you use often, or tick Send later to schedule the email.' },
      { target: 'email-inbox-button', title: 'Unread replies at a glance', text: 'This envelope shows how many conversations have unread replies, on every page.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  emailCampaigns: {
    title: 'Email campaigns tour', guide: 'email-campaigns', version: 1, autostart: true, path: '/email/campaigns',
    steps: [
      { target: 'email-campaign-new', title: 'Send to many contacts', text: 'Press New campaign: name it, choose who gets it, design it with drag-and-drop blocks, send yourself a test, then send now or schedule.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  emailTemplates: {
    title: 'Email templates tour', guide: 'email-campaigns', version: 1, autostart: true, path: '/email/templates',
    steps: [
      { target: 'email-template-new', title: 'Design once, reuse', text: 'Press New template and drag headings, text, pictures, buttons and property cards onto the email. The preview shows exactly what customers get.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  emailReports: {
    title: 'Email reports tour', guide: 'email-campaigns', version: 1, autostart: true, path: '/email/reports',
    steps: [
      { target: 'email-reports-agents', title: 'Who emails and who gets answers', text: 'Each team member\'s personal email: sent, delivered, opened and replies received. Campaigns are listed below.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  rentals: {
    title: 'Rentals tour', guide: 'rent-collection', version: 1, autostart: true, path: '/rentals',
    steps: [
      { target: 'rent-new-lease', title: 'Add a lease', text: 'Press New lease to add a tenant, the rent, how often it is due, the deposit and a late fee. Rent is raised automatically each period.' },
      { target: 'rent-stats', title: 'Your rent roll', text: 'Active leases, rent due now, overdue rent and what you collected this month.' },
      { target: 'rent-due', title: 'Follow up in one tap', text: 'Everything due soon or overdue, with a WhatsApp or email reminder button for each tenant.' },
      { target: 'rent-expiry', title: 'Agreements ending', text: 'Agreements that end in the next 60 days. You are also reminded 60, 30 and 7 days before.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  rentRegister: {
    title: 'Rent register tour', guide: 'rent-register', version: 1, autostart: true, path: '/rentals/register',
    steps: [
      { target: 'rent-import', title: 'Bring in your sheet', text: 'Import the rent register you keep in Excel. You check every row before anything is saved.' },
      { target: 'rent-register', title: 'One row per tenant', text: 'Rent, due date, received or pending, where the money went, agreement expiry, raise month and owner additions or deductions, coloured by owner.' },
      { target: 'rent-owners', title: 'Owners at a glance', text: 'What you collected for each owner this month, your fees, what you paid them and what you still hold.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  creative: {
    title: 'Creative Studio tour', guide: 'creative-studio', version: 3, autostart: true, path: '/creative',
    steps: [
      { target: 'creative-credits', title: 'Your credits', text: 'Stories, images and reels spend credits. This line shows what is left this month and what each one costs.' },
      { target: 'creative-tabs', title: 'Five tabs', text: 'Start with Brand profile, then write a Brand story, create Post images or Video reels. Saved work is under My creations.' },
      { target: 'creative-calendar', title: 'Send it to the calendar', text: 'On My creations, Send to calendar adds a picture, video or story to the Content Calendar as a draft, ready for a date and approval.' },
      { target: 'reel-length', title: 'Reel length', text: 'On the Video reels tab choose 8, 16 or 24 seconds. Longer reels cost more credits.' },
      { target: 'reel-voice-path', title: 'Two ways to add a voice', text: 'Exact script puts your own words, read by a voice you can listen to first, inside the finished video. The quick way lets the video itself speak, but the voice and words can vary.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  plan: {
    title: 'Plan & billing tour', guide: 'plan-credits-limits', version: 1, autostart: false, path: '/settings/billing',
    steps: [
      { target: 'plan-card', title: 'Your plan and what is left', text: 'See your AI credits, posts, emails and the longest reel your plan allows. A bar fills as you use them.' },
      { target: 'upgrade', title: 'Need more?', text: 'Press Upgrade to compare plans and choose a bigger one. Any launch offer is shown with the normal price beside it.' },
      { target: 'service-invoices', title: 'Invoices from Agentify', text: 'Each invoice for a service, with its date, what it was for, the amount and a PDF.' },
      { target: 'service-feedback', title: 'How did we do?', text: 'Rate a training or service and tell the team what to improve.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
  content: {
    title: 'Content Calendar tour', guide: 'content-calendar-posting', version: 1, autostart: true, path: '/content',
    steps: [
      { target: 'content-calendar', title: 'Your calendar', text: 'Posts sit on the day they will go out. Drag a post to another day to reschedule it, or switch to the week view for the details.' },
      { target: 'content-connect', title: 'Connect your accounts', text: 'Connect your Facebook Page and Instagram here, so approved posts publish by themselves.' },
      { target: 'content-accounts', title: 'Where it will post', text: 'Choose the connected accounts for this post and set a date and time.' },
      { target: 'content-approval', title: 'Approval first', text: 'A post is sent for approval, and only an approver can approve it. Nothing is published before that, and the post shows who approved it.' },
      { target: 'take-tour', title: 'See this again', text: 'Press this button to replay the tour for the page you are on.' },
    ],
  },
};

export const tourList = () => Object.entries(TOURS).map(([key, t]) => ({ key, ...t }));
/** Plain-text version of a tour, for Ask and for the guide check. */
export const tourText = (key) => (TOURS[key]?.steps || []).map((s, i) => `${i + 1}. ${s.title}: ${s.text}`).join('\n');
