// Ask, second line: when the fast rules (assistant.js) cannot match a question (and, when Claude is connected, for every how-to question),
// the AI engines in askOrder answer it (Claude first: it also points at the right screen or tour and can offer a setup card) from OUR help material only:
// guides, screen notes, system notes and release notes that the asker's tenant may read (never support-only `internal` notes and
// never business data). If the material does not cover the question, the answer says so. Calls go through the AI gateway
// (switches, daily limit, budget, metering).
import { searchKnowledge, searchDocs } from '../../../shared/guides.js';
import { getSetting } from '../db.js';
import { SCREENS } from '../../../shared/screens.generated.js';
import { SCREEN_NOTES } from '../../../shared/screenNotes.js';
import { today } from '../util.js';
import { systemDocs } from './systemKnowledge.js';
import { videoLinks, ask as reportAsk } from './assistant.js';
import { geminiGenerate } from './aiGateway.js';
import { hordeGenerate, hordeKey, hordeReady, hordeEnabled, geminiAskEnabled, scrubForHorde } from './hordeGateway.js';
import { askOrder, noteEngine } from './askOrder.js';
import { groqChat, groqReady, groqKey } from './groqGateway.js';
import { freellmChat, featureOn as freellmOn, tenantDataAllowed } from './freellmGateway.js';
import { config as geminiConfig, ensureTable } from './aiUsage.js';
import { recordMaterial, overviewLine } from './askRecords.js';
import { assertSafeRequest } from './aiSafety.js';
import { currentTenant } from '../context.js';
import { bad } from '../util.js';
import { detectLanguage, languageName, englishSearchText, answerMatchesLanguage } from '../../../shared/help/askTerms.js';
import { TOURS } from '../../../shared/help/tours.js';
import { actionsFor, cleanAction, cleanOffers, actionsText } from '../../../shared/help/askActions.js';
import { claudeMessage, claudeAskReady, claudeWithTools } from './anthropicGateway.js';
import { hasPerm } from '../rbac.js';
import { activationStatus } from './activation.js';
import { askDealHits, askDealText } from './askDealWords.js';

const MAX_CHARS = 6500;
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Typo repair for the search: a word of 5+ letters that no screen or guide uses is replaced by the closest known word (one slip, or two in long words, e.g. "whastapp" -> "whatsapp"). */
let VOCAB = null;
const vocab = () => VOCAB ||= new Set([...SCREENS.map((s) => `${s.label} ${s.section}`), ...Object.values(SCREEN_NOTES)].join(' ').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length >= 5));
function dist(a, b, max) { // optimal string alignment distance, stops early above max
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
export function fixTypos(text) {
  const V = vocab();
  return String(text).replace(/[A-Za-z]{5,}/g, (w) => {
    const lw = w.toLowerCase();
    if (V.has(lw)) return w;
    const max = lw.length >= 8 ? 2 : 1;
    let best = null, bd = max + 1;
    for (const v of V) { const x = dist(lw, v, max); if (x < bd && v[0] === lw[0]) { bd = x; best = v; } }
    return best || w;
  });
}

/** Every screen of the menu with a short note: given to the AI when no guide matches, so it can still point to the right menu instead of giving up. */
export function menuMap() {
  const seen = new Set();
  return SCREENS.filter((s) => !seen.has(s.path) && seen.add(s.path)).map((s) => `${s.section} > ${s.label}${SCREEN_NOTES[s.path] ? ` (${clip(SCREEN_NOTES[s.path], 70)})` : ''}`).join('; ');
}

/** The most relevant help text for a question, as { title, text } blocks (about 6,000 characters in all). Roman Urdu / Urdu questions are searched by their English meaning. Only text that really covers the question is returned. */
export function material(q, lang = detectLanguage(q)) {
  const bare = fixTypos(String(q).replace(/\S+@\S+|https?:\/\/\S+|\+?\d[\d\s-]{5,}\d/g, ' ')); // addresses and numbers say nothing about the topic
  const en = lang === 'en' ? null : englishSearchText(bare);
  let search = !en ? bare : `${en.query} ${bare}`;
  // drop weak matches: a hit must cover at least a fifth of the meaningful words and be near the best hit's coverage
  const strong = (s) => {
    const all = askDealHits(searchKnowledge(s).slice(0, 8));
    const cov = all.filter((h) => h.coverage != null).map((h) => h.coverage);
    const best = cov.length ? Math.max(...cov) : 0;
    return all.filter((h) => h.coverage == null ? (!cov.length || best >= 0.5) : h.coverage >= Math.max(0.2, best - 0.2)).slice(0, 4);
  };
  let hits = strong(search);
  // nothing strong enough: try the translated words alone, since untranslated Roman Urdu filler counts as unmatched words
  if (!hits.length && en?.translated && en.query.trim()) { search = en.query; hits = strong(search); }
  const out = [];
  for (const h of hits) {
    if (h.type === 'guide') { const g = h.guide; out.push({ title: g.title, steps: g.steps, limits: g.limits || [], text: `${g.steps.map((t, i) => `${i + 1}. ${t}`).join(' ')} ${g.limits?.length ? `Good to know: ${g.limits.join(' ')}` : ''} ${g.faq.map((f) => `Q: ${f.q} A: ${f.a}`).join(' ')}` }); }
    else if (h.type === 'screen') { const sc = h.screen; out.push({ title: `Screen: ${sc.label}`, menu: `${sc.section} > ${sc.label}`, about: sc.about || '', text: `${sc.label} is under ${sc.section} in the menu (Menu path: ${sc.section} > ${sc.label}). ${sc.about || ''} Address: ${sc.path}` }); }
    else out.push({ title: `${h.version}: ${h.title}`, text: `${h.item.text}${h.item.where ? ` Where: ${h.item.where}` : ''}` });
  }
  for (const x of searchDocs(search, systemDocs(), 3)) if (x.coverage >= 0.5) out.push({ title: askDealText(x.doc.title, x.doc), text: askDealText(x.doc.text, x.doc) });
  const blocks = []; let used = 0;
  for (const b of out) { const t = clip(b.text, 1800); if (used + t.length > MAX_CHARS) break; blocks.push({ ...b, text: t }); used += t.length; }
  return blocks;
}

export const NOTES_MAX = 4000;
/** What the admin wrote for Ask (Settings > System settings > Ask) plus the company's basic contact details, as searchable blocks. These are the company's own words, so they are only sent to private engines, never to the Stable Horde community network. */
export function companyDocs() {
  const docs = [];
  const name = String(getSetting('company_name', '') || '').trim();
  const basics = [['Company name', name], ['Phone', getSetting('company_phone', '')], ['Email', getSetting('company_email', '')], ['Address', getSetting('company_address', '')]].filter(([, v]) => String(v || '').trim());
  if (basics.length) docs.push({ id: 'co-basics', title: `${name || 'Company'} contact details phone email address office`, keywords: 'company contact phone email address office location call reach', text: basics.map(([k, v]) => `${k}: ${v}`).join('. '), source: 'Company' });
  const notes = String(getSetting('ask_business_notes', '') || '').slice(0, NOTES_MAX);
  notes.split(/\n\s*\n|\n(?=[-*•] )/).map((c) => c.trim()).filter(Boolean).forEach((c, i) => docs.push({ id: `co-note-${i}`, title: clip(c.split('\n')[0], 70), keywords: '', text: c.replace(/\s+/g, ' '), source: 'Company' }));
  return docs;
}
export function companyMaterial(q, lang = detectLanguage(q)) {
  const docs = companyDocs();
  if (!docs.length) return [];
  const bare = String(q).replace(/\S+@\S+|https?:\/\/\S+|\+?\d[\d\s-]{5,}\d/g, ' ');
  const search = lang === 'en' ? bare : `${englishSearchText(bare).query} ${bare}`;
  return searchDocs(search, docs, 3).filter((x) => x.coverage >= 0.4).map((x) => ({ title: `Company info: ${x.doc.title}`, text: clip(x.doc.text, 1500), private: true }));
}

/** Last resort for a question the word list could not read (any other language): Groq turns it into English search words. Returns '' when unavailable. */
async function rewriteForSearch(q, user) {
  if (!groqReady()) return '';
  try {
    const t = await groqChat({ ...meta(user), purpose: 'ask_assistant', maxTokens: 40, timeout: 15_000, messages: [{ role: 'system', content: 'Turn the user question into 3 to 8 English keywords for searching a CRM/ERP help centre (real estate and construction). Reply with the keywords only, no sentence.' }, { role: 'user', content: scrubForHorde(q, String(user.name || '').split(/\s+/)).text }] });
    return clip(t, 120);
  } catch { return ''; }
}

const SYSTEM = `You are the help assistant inside Agentify ERP, a CRM and ERP for real estate and construction companies. Answer ONLY from the REFERENCE MATERIAL provided with the question (blocks titled "Company info" are facts the company itself wrote: you may use them to answer questions about the company, its policies and its contact details; blocks titled "Workspace record" are rows from this company's own system that this person is allowed to see: use them to answer about specific customers, properties, sales, payments, staff and so on, quote their values exactly, never guess a value that is not shown, and if the record is not listed say you could not find it; blocks titled "Workspace record" are rows from this company's own system that this person is allowed to see: use them to answer about specific customers, properties, sales, payments, staff and so on, quote their values exactly, never guess a value that is not shown, and if a record is not listed say you could not find it; WORKSPACE FACTS only help you address the person and know today's date; a "Menu map" block lists every screen of the menu: when it is all you have, tell the person which screen or menu path fits their need and what that screen is for, using only the words in the map, and offer to explain more if they ask about that screen). Never invent menus, buttons, settings, features, prices or steps. If the material does not answer the question, set found to false and say briefly that you could not find it in the guides and suggest asking an administrator or support. Explain step by step in plain language, short numbered steps where it helps, and mention the menu path. Reply in the same language the user wrote in, whatever it is (for example English, Urdu, Roman Urdu, Arabic, Hindi, French, Spanish); keep menu names and button names exactly as they appear in the material. Use earlier turns only to understand follow-up questions. Reply with JSON only: {"found": true or false, "answer": "your answer"}.`;

const VOICE = {
  friendly: `VOICE: Sound like a warm, capable colleague, not a manual. Use natural everyday words and short sentences. Start with the answer itself; add a brief friendly lead-in only when it fits (for example "Sure, here is how", "Good question"). Use the person's first name now and then, never in every reply. Never say "as an AI", "according to the reference material" or "the guide says"; just explain it as someone who knows the system well. Numbered steps only for how-to questions, with the menu path. If something is missing, say so honestly in one friendly line. Roman Urdu: write the way people in Pakistan text each other (for example "Ji zaroor", "Aap Leads menu mein jayen, phir..."), simple words, not stiff translated Urdu. Urdu script: natural and polite (aap). English: plain and conversational. Keep it under about 120 words unless the steps need more.`,
  formal: `VOICE: Polite, calm and professional. Short, clear sentences, no slang, no jokes. Start with the answer. Numbered steps only for how-to questions, with the menu path.`,
};
const voice = () => VOICE[getSetting('ask_style', 'friendly')] || VOICE.friendly;
const firstName = (u) => String(u?.name || '').trim().split(/\s+/)[0] || '';
/** Plain facts that help the model sound personal; no business records. */
const facts = (user, includeCompany) => `WORKSPACE FACTS: ${[includeCompany && overviewLine(user), includeCompany && getSetting('company_name', '') ? `Company: ${getSetting('company_name', '')}.` : '', firstName(user) ? `You are talking to ${firstName(user)}${user.role ? ` (role: ${user.role})` : ''}.` : '', `Today is ${today()}.`].filter(Boolean).join(' ')}`;

const langLine = (lang, strict) => lang === 'en' ? '' : `\nREPLY LANGUAGE: write the whole answer in ${languageName(lang)}${strict ? '. Your previous answer was not in that language. Do NOT answer in English. Only menu names and button names stay in English' : ''}.`;
const CANNED = { 'roman-urdu': 'Mujhe yeh guides mein nahi mila. Meharbani karke menu mein dekhein ya apne administrator ya support se poochein.', urdu: 'مجھے یہ گائیڈز میں نہیں ملا۔ براہ کرم مینو میں دیکھیں یا اپنے ایڈمنسٹریٹر یا سپورٹ سے پوچھیں۔' };
const notFound = (lang) => ({ found: false, answer: CANNED[lang] || 'I could not find this in the guides. Please ask your administrator or support.' });


/** Reasoning models sometimes print their thinking ("We need to answer in Roman Urdu. Need use only the reference...") instead of an answer. */
const THINK = /<think>[\s\S]*?<\/think>/gi;
const REASONING = /^(we need|we must|we should|we can|need to|need use|need answer|let'?s |let me |okay,? |ok,? |first,? |the user (asks|wants|is asking|question)|user (asks|wants|question)|i need to|i should|i must|hmm|so the|thinking|analysis)|\b(reference material|the material|need use only|must only answer|earlier assistant|user'?s question|we must only|but material|but "add" not)\b/i;
/** The answer text, or null when the engine sent its reasoning (or nothing usable). A line "ANSWER:" lets the model separate the two. */
export function cleanAnswer(raw) {
  let t = String(raw || '').replace(THINK, ' ').trim();
  const m = [...t.matchAll(/(?:^|\n)\s*(?:final\s+)?answer\s*:\s*/gi)].pop();
  if (m) t = t.slice(m.index + m[0].length).trim();
  t = t.replace(/^(?:ANSWER|JAWAB)\s*:\s*/i, '').trim();
  if (t.length < 8) return null;
  if (REASONING.test(t.slice(0, 400))) return null;
  return t;
}

const TEMPLATE_INTRO = {
  en: { menu: (m) => `Open ${m} in the menu.`, steps: 'Steps from our help guide:', note: 'This is the help-guide text, shown as written.' },
  'roman-urdu': { menu: (m) => `Menu mein ${m} kholen.`, steps: 'Help guide ke steps (English mein):', note: 'Yeh help guide ka matan hai, jaisa likha hai waisa dikhaya gaya hai.' },
  urdu: { menu: (m) => `مینو میں ${m} کھولیں۔`, steps: 'ہیلپ گائیڈ کے اقدامات (انگریزی میں):', note: 'یہ ہیلپ گائیڈ کا متن ہے۔' },
};
/** A plain answer built only from the matched help text: menu path and the guide's own steps. No AI involved, so it is never invented. */
export function templatedAnswer(mat, lang) {
  const t = TEMPLATE_INTRO[lang] || TEMPLATE_INTRO.en;
  const top = mat[0] || {}; // only the best match: a weaker second hit would send people to the wrong screen
  const g = top.steps?.length ? top : null, sc = top.menu ? top : null;
  const lines = [];
  if (sc) lines.push(t.menu(sc.menu));
  if (g) { lines.push(`${t.steps} ${g.title}`); g.steps.slice(0, 6).forEach((x, i) => lines.push(`${i + 1}. ${x}`)); }
  else if (sc?.about) lines.push(sc.about);
  if (!lines.length) return null;
  lines.push(t.note);
  return { found: true, answer: lines.join('\n'), sources: [g?.title || sc?.title].filter(Boolean) };
}

const ENGINE_NAME = { claude: 'Claude', groq: 'Groq', horde: 'Stable Horde', gemini: 'Gemini', freellmapi: 'FreeLLMAPI' };

const lastTurns = (history) => (Array.isArray(history) ? history : []).slice(-3).flatMap((h) => {
  const q = clip(h?.q, 400), a = clip(h?.a, 700);
  return q && a ? [{ role: 'user', parts: [{ text: q }] }, { role: 'model', parts: [{ text: JSON.stringify({ found: true, answer: a }) }] }] : [];
});


const meta = (user) => ({ feature: 'ask_assistant', purpose: 'ask_assistant', tenantId: currentTenant()?.id ?? null, userId: user.id });

async function viaGemini(q, ref, history, user, image, lang, strict) {
  const d = await geminiGenerate({ ...meta(user), timeout: 45_000,
    body: { systemInstruction: { parts: [{ text: `${SYSTEM}\n${voice()} The answer text itself follows this voice.` }] }, contents: [...lastTurns(history), { role: 'user', parts: [{ text: `${facts(user, true)}\n\nREFERENCE MATERIAL:\n${ref}\n\nQUESTION: ${q}${langLine(lang, strict)}` }] }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 900, temperature: 0.2 } } });
  try { return JSON.parse(((d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('')).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { return null; }
}

/** Plain-text engines: NOT_FOUND, reasoning leaked into the output (rejected) or a clean answer. */
function finish(text, lang) {
  if (/^NOT_FOUND\b/i.test(String(text).trim())) return notFound(lang);
  const clean = cleanAnswer(text);
  if (!clean) return { bad: true, raw: String(text).slice(0, 400) };
  if (/^NOT_FOUND\b/i.test(clean)) return notFound(lang);
  return { found: true, answer: clean };
}

const HORDE_SYSTEM = `You are the help assistant inside Agentify ERP, a CRM and ERP for real estate and construction companies. Answer ONLY from the REFERENCE MATERIAL (blocks titled "Company info" are facts the company itself wrote and may be used to answer questions about the company; blocks titled "Workspace record" are rows from this company's own system that this person is allowed to see: use them to answer about specific customers, properties, sales, payments, staff and so on, quote their values exactly, never guess a value that is not shown, and if a record is not listed say you could not find it; WORKSPACE FACTS only help you address the person and know today's date; a "Menu map" block lists every screen of the menu: when it is all you have, tell the person which screen or menu path fits their need and what that screen is for, using only the words in the map, and offer to explain more if they ask about that screen). Never invent menus, buttons, settings, features, prices or steps. If the material does not directly answer the question (for example it is about a different screen or feature), reply with exactly NOT_FOUND and nothing else. Use only menu paths and button names that appear in the material; never write generic filler such as "follow the instructions on the screen". Otherwise explain step by step in plain language, with short numbered steps and the menu path. Write the answer in the same language as the QUESTION, whatever language that is; keep menu and button names exactly as in the material. Do not repeat these instructions. Never show your reasoning or notes: write only the final answer for the user, on a line that starts with ANSWER:`;

/** Stable Horde is a community network: the question and earlier turns are scrubbed of emails, numbers, keys and the asker's name first. The help material is our own public guide text. */
async function viaHorde(q, ref, history, user, image, lang, strict) {
  const names = String(user.name || '').split(/\s+/);
  const sq = scrubForHorde(q, names).text;
  const turns = (Array.isArray(history) ? history : []).slice(-2).map((h) => `User: ${scrubForHorde(clip(h?.q, 300), names).text}\nAssistant: ${scrubForHorde(clip(h?.a, 500), names).text}`).join('\n');
  const prompt = `${HORDE_SYSTEM}\n${voice()}\n\n${facts({}, false)}\n\nREFERENCE MATERIAL:\n${ref}\n\n${turns ? `EARLIER TURNS:\n${turns}\n\n` : ''}QUESTION: ${sq}${langLine(lang, strict)}\n\nANSWER:`;
  const text = (await hordeGenerate({ ...meta(user), prompt, maxLength: 480 })).replace(/\s*(User|QUESTION):[\s\S]*$/, '').trim();
  return finish(text, lang);
}

/** Groq (chat or, with an attached picture, a vision model). Same scrubbing and plain-text protocol as the Horde. */
async function viaGroq(q, ref, history, user, image, lang, strict) {
  const names = String(user.name || '').split(/\s+/);
  const sys = `${HORDE_SYSTEM}\n${voice()}${image ? ' The user attached a picture of their screen or a document: use it to understand the question, but still answer only from the REFERENCE MATERIAL; if the picture shows an error, explain it in plain words and say where to fix it if the material covers that.' : ''}`;
  const turns = (Array.isArray(history) ? history : []).slice(-3).flatMap((h) => { const hq = clip(h?.q, 300), ha = clip(h?.a, 500); return hq && ha ? [{ role: 'user', content: scrubForHorde(hq, names).text }, { role: 'assistant', content: scrubForHorde(ha, names).text }] : []; });
  const text = await groqChat({ ...meta(user), purpose: image ? 'ask_image' : 'ask_assistant', image, messages: [{ role: 'system', content: sys }, ...turns, { role: 'user', content: `${facts(user, true)}\n\nREFERENCE MATERIAL:\n${ref || '(none found for this question)'}\n\nQUESTION: ${scrubForHorde(q, names).text}${langLine(lang, strict)}` }] });
  return finish(text, lang);
}

/**
 * FreeLLMAPI (extra provider). `withData` says the reference holds this workspace's own notes/records: the gateway refuses that unless this
 * workspace's switch is on (and the master is not pulled). Without it only public guide text and the scrubbed question are sent.
 */
async function viaFreellm(q, ref, history, user, image, lang, strict, withData = false) {
  const names = String(user.name || '').split(/\s+/);
  const turns = (Array.isArray(history) ? history : []).slice(-3).flatMap((h) => { const hq = clip(h?.q, 300), ha = clip(h?.a, 500); return hq && ha ? [{ role: 'user', content: scrubForHorde(hq, names).text }, { role: 'assistant', content: scrubForHorde(ha, names).text }] : []; });
  const text = await freellmChat({ feature: 'ask_assistant', purpose: 'ask_assistant', tenantId: currentTenant()?.id ?? null, userId: user.id, tenantData: withData, messages: [{ role: 'system', content: `${HORDE_SYSTEM}\n${voice()}` }, ...turns,
    { role: 'user', content: `${facts(withData ? user : {}, withData)}\n\nREFERENCE MATERIAL:\n${ref || '(none found for this question)'}\n\nQUESTION: ${scrubForHorde(q, names).text}${langLine(lang, strict)}` }] });
  return finish(text, lang);
}


// ---------------------------------------------------------------- Claude: answers anything about the system, shows where, offers to do it
const CLAUDE_SYSTEM = `You are Ask, the helper built into Agentify ERP, a CRM and ERP for real estate and construction companies. Your job is to let this person learn and set up the system on their own, without a trainer.
Use ONLY what is given with the question: REFERENCE MATERIAL (help guides, screen notes, system notes, release notes; blocks titled "Company info" are facts the company itself wrote; blocks titled "Workspace record" are rows from this company's own system that this person may see: quote their values exactly and never guess one), the MENU MAP (every screen with its address in square brackets), TOURS (guided walk-throughs), SETUP CHECKLIST and ACTIONS. Never invent screens, buttons, settings, prices, plans or steps. If none of it covers the question, set found to false and say so in one or two friendly sentences, pointing to Menu > Help & Support.
Never discuss how Agentify itself is run: no platform console, staff tools, API keys, AI providers, models or costs. If asked, say it is not something you can help with.
For "how do I" questions give short numbered steps with the menu path. For "how do I set up" or "what next" questions use the SETUP CHECKLIST: name the next unfinished steps in order.
SHOW ME: when a tour or a menu screen fits, set "show_me" to {"tour": "<tour key>"} or {"path": "<address from the menu map>"}; otherwise null.
DO IT FOR ME: when the person wants to create or set up something listed in ACTIONS (or asks you to do it for them), set "action" to {"key": "<action key>", "values": {...}} with only the values the person actually gave in this conversation; leave the rest out and never invent names, phone numbers or emails. Nothing is saved until the person checks the card and presses Save, so in "answer" say what you prepared and ask them to check it and press Save. One action at most; null when they did not ask for something to be created.
WRITING: lead with what you CAN do or the answer itself; never open with what you cannot do. Put every list item on its own line ("1. ..." or "- ..."), with a blank line before the list; never run a list together in one paragraph.
OFFERS: when the person asks what you can do for them, or several ACTIONS would fit, set "offers" to the list of those action keys (most useful first, at most six). The app shows them as buttons that open the card, so do not list the same actions again in the answer text; say one short line such as "Here is what I can set up for you. Tap one to start." Otherwise null.
OUTPUT: one JSON object only, no other text: {"found": true or false, "answer": "<plain text, under 180 words>", "show_me": null or {...}, "action": null or {...}, "offers": null or [...]}.`;

const tourMap = () => Object.entries(TOURS).map(([k, t]) => `${k}: ${askDealText(t.title, t)}${t.path ? ` [${t.path}]` : ' (on any page)'}`).join('; ');
const pathMap = () => { const seen = new Set(); return SCREENS.filter((s) => !seen.has(s.path) && seen.add(s.path)).map((s) => `${s.section} > ${askDealText(s.label)} [${s.path}]${SCREEN_NOTES[s.path] ? ` ${clip(askDealText(SCREEN_NOTES[s.path]), 60)}` : ''}`).join('; '); };
const PATHS = () => new Set(SCREENS.map((s) => s.path));
const canFor = (user) => (m, a) => !!user?.perms && hasPerm(user, m, a); // a console test has no workspace user: no actions
/** The workspace's setup checklist in words (only for people who may change settings; the owner's view of what is left). */
function setupText(user) {
  try {
    const t = currentTenant();
    if (!t || !hasPerm(user, 'settings', 'view')) return '';
    const st = activationStatus(t);
    return st.steps.filter((x) => x.applicable).map((x) => `${x.done ? '[done]' : '[to do]'} ${x.label} (${x.hint}) [${x.link}]`).join('; ');
  } catch { return ''; }
}

/** Show me: a known tour, or a menu address. Anything else is dropped. */
export function cleanShow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.tour && TOURS[raw.tour]) return { tour: String(raw.tour), path: TOURS[raw.tour].path || null, label: askDealText(TOURS[raw.tour].title, TOURS[raw.tour]) };
  const p = String(raw.path || '').split(/[?#]/)[0];
  if (p && PATHS().has(p)) { const sc = SCREENS.find((s) => s.path === p); return { tour: null, path: p, label: `${sc.section} > ${sc.label}` }; }
  return null;
}

async function viaClaude(q, ref, history, user, image, lang, strict) {
  const turns = (Array.isArray(history) ? history : []).slice(-4).flatMap((h) => { const hq = clip(h?.q, 400), ha = clip(h?.a, 700); return hq && ha ? [{ role: 'user', content: hq }, { role: 'assistant', content: ha }] : []; });
  const acts = actionsFor(canFor(user));
  const setup = setupText(user);
  const content = `${facts(user, true)}\n\nREFERENCE MATERIAL:\n${ref || '(nothing matched this question)'}\n\nMENU MAP: ${pathMap()}\n\nTOURS: ${tourMap()}\n\n${setup ? `SETUP CHECKLIST: ${setup}\n\n` : ''}ACTIONS:\n${acts.length ? actionsText(acts) : '(none for this person)'}\n\nQUESTION: ${q}${langLine(lang, strict)}`;
  const { text } = await claudeMessage({ ...meta(user), kind: 'ask', system: `${CLAUDE_SYSTEM}\n${voice()} The answer text itself follows this voice.`, messages: [...turns, { role: 'user', content }], maxTokens: 3000, effort: 'low', timeout: 45_000 });
  let d = null;
  try { d = JSON.parse(String(text).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { d = null; }
  if (!d || typeof d.answer !== 'string') { const clean = cleanAnswer(text); return clean ? { found: true, answer: clean } : { bad: true, raw: String(text).slice(0, 400) }; }
  if (d.found === false) return { ...notFound(lang), answer: clip(d.answer, 800) || notFound(lang).answer };
  return { found: true, answer: d.answer, show: cleanShow(d.show_me), action: cleanAction(d.action, canFor(user)), offers: cleanOffers(d.offers, canFor(user)) };
}

// ---------------------------------------------------------------- Claude as the whole of Ask (when connected)
// Claude handles every typed question. The fixed reports, the help search and the record lookup are TOOLS it calls, so numbers still come
// from the database (never from the model) and records still follow the asker's role. The same JSON reply (answer, show_me, action) as above.
// If Claude fails, the route falls back to the old rules and the other engines.
const AGENT_RULES = `You are Ask, the assistant built into Agentify ERP, a CRM and ERP for real estate and construction companies. You answer every question this person asks about their workspace and the system, and help them get things done, so they never need a trainer.
TOOLS: use "data_report" for any figures, totals, counts, lists or reports from their data (leads, sales, receivables, inventory, budgets, staff, accounts and so on): quote its numbers exactly, never compute or invent figures yourself. Use "search_help" for how the system works (guides, screens, settings, roles, release notes). Use "find_records" to look up a specific customer, property, project, sale, payment, staff member or similar by name, code or phone. Call a tool whenever the answer depends on it; you may call several.
Never invent screens, buttons, settings, prices, plans, steps or figures. If you cannot find it, set found to false and say so in one or two friendly sentences, pointing to Menu > Help & Support.
Never discuss how Agentify itself is run: no platform console, staff tools, API keys, AI providers, models or costs. You only ever see this one workspace.
For "how do I" questions give short numbered steps with the menu path. For setup or "what next" questions use the SETUP CHECKLIST.
SHOW ME: when a tour or a menu screen fits, set "show_me" to {"tour": "<tour key>"} or {"path": "<address from the menu map>"}; otherwise null.
DO IT FOR ME: when the person wants to create or set up something listed in ACTIONS (or asks you to do it), set "action" to {"key": "<action key>", "values": {...}} with only values the person gave in this conversation or that a tool showed (for example a property_id from find_records); leave the rest out and never invent names, phone numbers, emails or amounts. Nothing is saved until the person checks the card and presses Save, so say what you prepared and ask them to fill in anything missing and press Save. One action at most. If what they want is not in ACTIONS, explain the steps and use show_me.
WRITING: lead with what you CAN do or the answer itself; never open with what you cannot do. Put every list item on its own line ("1. ..." or "- ..."), with a blank line before the list; never run a list together in one paragraph.
OFFERS: when the person asks what you can do for them, or several ACTIONS would fit, set "offers" to the list of those action keys (most useful first, at most six). The app shows them as buttons that open the card, so do not list the same actions again in the answer text; say one short line such as "Here is what I can set up for you. Tap one to start." Otherwise null.
OUTPUT: after any tool calls, reply with one JSON object only, no other text: {"found": true or false, "answer": "<plain text, under 200 words; tables from data_report are shown below your answer, so summarise them instead of repeating every row>", "show_me": null or {...}, "action": null or {...}, "offers": null or [...]}.`;

/** How Claude treats an attached screenshot. Problems on Agentify's side go to a support ticket; nothing about how Agentify is run is discussed. */
const SCREENSHOT_RULES = 'Read it carefully. If it shows an error message or something not working: say in plain words what the message means, the most likely cause, and how to fix it in the system step by step with the menu path (use search_help, and find_records when a specific record is named). If it shows a record or report, answer the question about it and check figures with data_report where possible. If the problem looks like a fault on our side (a server error, "something went wrong", a page that will not load, a 500 or 502 error, a blank screen), say so plainly, suggest refreshing or trying again in a few minutes, and point them to Menu > Help & Support to raise a ticket with this screenshot. Never ask for passwords or codes; if the picture shows a password, a card number or a one-time code, tell them not to share it.';
const TOOLS = [
  { name: 'data_report', description: 'Run a fixed report on this workspace\'s live data and get exact figures and tables. Input: the question in plain English, e.g. "inventory by status", "sales this month by agent", "receivables overdue", "leads this month by source", "balance sheet". Respects the person\'s permissions.', input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } },
  { name: 'search_help', description: 'Search the help guides, screen notes, system notes (roles, permissions, settings) and release notes. Input: a few English keywords.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'find_records', description: 'Find specific records this person may see (contacts, properties with property_id, projects, sales, instalments, receipts, vendors, vouchers, employees, leaves, commissions, tasks, appointments, tenders, assets) by name, code, phone or other words.', input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
];
const clipTable = (t) => ({ ...t, rows: (t.rows || []).slice(0, 25) });

/** Returns the Ask reply object, or throws (the caller then falls back to the old path). */
export async function askClaudeAgent(question, history, user, image = null) {
  const q = clip(question, 500);
  assertSafeRequest(q);
  if (limited(user.id)) return { intent: 'unknown', answer: 'You are asking quickly. Please wait a moment and try again.', tables: [], suggestions: [] };
  const lang = detectLanguage(q);
  const reports = [], helpTitles = new Set();
  const runTool = async (name, input) => {
    const text = clip(input?.question || input?.query, 300);
    if (!text) return { error: 'empty input' };
    if (name === 'data_report') {
      const r = reportAsk(text, user);
      if (r.intent === 'unknown' || r.intent === 'empty') return { found: false, note: 'No fixed report matches. Reports cover leads, follow-ups, customers, sales, collections, receivables, expenses, project budgets and progress, inventory, cash and bank, balance sheet, profit and loss, vendors, commissions, leave, payroll and attendance.' };
      if (r.intent === 'denied') return { found: false, note: plainText(r.answer) };
      if (['help', 'howto'].includes(r.intent)) return { found: false, note: 'That is a how-to question: use search_help.' };
      reports.push({ question: text, tables: (r.tables || []).map(clipTable) });
      return { answer: plainText(r.answer), tables: (r.tables || []).map((t) => ({ title: t.title, columns: (t.columns || []).map((c) => c.label), rows: (t.rows || []).slice(0, 25).map((row) => (t.columns || []).map((c) => row[c.key])), totals: t.totals || null })) };
    }
    if (name === 'search_help') {
      const m = material(text, 'en');
      m.forEach((b) => helpTitles.add(b.title));
      const co = companyMaterial(text, 'en');
      return m.length || co.length ? [...m, ...co].map((b) => `${b.title}: ${b.text}`).join('\n') : 'Nothing found in the guides for these words.';
    }
    if (name === 'find_records') {
      const r = recordMaterial(text, user);
      return r.length ? r.map((b) => `${b.title}: ${b.text}`).join('\n') : 'No matching records this person may see.';
    }
    return { error: 'unknown tool' };
  };
  const turns = (Array.isArray(history) ? history : []).slice(-4).flatMap((h) => { const hq = clip(h?.q, 400), ha = clip(h?.a, 700); return hq && ha ? [{ role: 'user', content: hq }, { role: 'assistant', content: ha }] : []; });
  const acts = actionsFor(canFor(user)), setup = setupText(user);
  // the big unchanging part (rules, menu, tours) is cached between the rounds of one question and across questions
  const system = [{ type: 'text', text: `${AGENT_RULES}\n\nMENU MAP: ${pathMap()}\n\nTOURS: ${tourMap()}`, cache_control: { type: 'ephemeral' } }, { type: 'text', text: voice() }];
  const content = `${facts(user, true)}\n\n${setup ? `SETUP CHECKLIST: ${setup}\n\n` : ''}ACTIONS:\n${acts.length ? actionsText(acts) : '(none for this person)'}\n\nQUESTION: ${q}${langLine(lang, false)}`;
  // a screenshot goes to Claude as a picture next to the question (data:image/...;base64,...; checked by the route)
  const pic = image && String(image).match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  const userContent = pic ? [{ type: 'image', source: { type: 'base64', media_type: pic[1], data: pic[2] } }, { type: 'text', text: `${content}\n\nThe person attached the picture above (a screenshot of their screen or a document). ${SCREENSHOT_RULES}` }] : content;
  const { text } = await claudeWithTools({ ...meta(user), purpose: pic ? 'ask_image' : 'ask_assistant', kind: 'ask', system, messages: [...turns, { role: 'user', content: userContent }], tools: TOOLS, runTool, maxRounds: 3, maxTokens: 4000 });
  let d = null;
  try { d = JSON.parse(String(text).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { d = null; }
  if (!d || typeof d.answer !== 'string') { const c = cleanAnswer(text); if (!c) throw bad('No usable answer', { code: 'no_answer' }); d = { found: true, answer: c }; }
  noteEngine('claude', null);
  const found = d.found !== false;
  const last = reports.at(-1);
  return { intent: found ? 'ai' : 'unknown', ai: true, engine: 'claude', answer: clip(d.answer, 3000) || notFound(lang).answer, tables: last?.tables || [], report_q: last?.question || null, suggestions: [],
    show: found ? cleanShow(d.show_me) : null, action: found ? cleanAction(d.action, canFor(user)) : null, offers: found ? cleanOffers(d.offers, canFor(user)) : [], notes: [], links: found ? videoLinks(user, `${q} ${[...helpTitles][0] || ''}`) : [], sources: [...helpTitles].slice(0, 3) };
}
const plainText = (s) => String(s || '').replace(/\*\*/g, '');

const NUM = /\d[\d,]*(?:\.\d+)?/g;
const nums = (t) => new Set((String(t).match(NUM) || []).map((x) => x.replace(/,/g, '').replace(/\.0+$/, '')));
const SKIP_FRIENDLY = new Set(['help', 'howto', 'denied', 'empty', 'unknown', 'ai']);
/**
 * A short friendly lead-in for a live-data answer (counts, reports). The exact answer text and tables are NOT changed and are shown right below it;
 * only the answer sentence (no table rows) leaves the server, with emails and phone numbers removed. If the model writes any number that is not in
 * the exact answer or the question, the lead-in is dropped, so it can never show a different figure than the table.
 */
export async function friendlyLead(question, out, user) {
  try {
    if (SKIP_FRIENDLY.has(out.intent) || !out.answer || getSetting('ask_friendly_data', '1') === '0' || getSetting('ask_style', 'friendly') !== 'friendly') return null;
    if (!groqReady() || limited(user.id)) return null;
    const lang = detectLanguage(question);
    const names = String(user.name || '').split(/\s+/);
    const exact = String(out.answer).replace(/\*\*/g, '');
    const text = await groqChat({ ...meta(user), purpose: 'ask_assistant', maxTokens: 140, timeout: 12_000, temperature: 0.4, messages: [
      { role: 'system', content: `You add a short friendly lead-in (1 or 2 sentences, under 45 words) above an exact answer from the company's own system. ${voice()} Rules: restate only facts and numbers that appear in EXACT ANSWER; never add, change, round or calculate any number or name; do not mention tables or that you are an AI; say that the details are below. Write only the lead-in.` },
      { role: 'user', content: `${facts(user, false)}\n\nQUESTION: ${scrubForHorde(question, names).text}\n\nEXACT ANSWER: ${scrubForHorde(exact, names).text}${langLine(lang, false)}` }] });
    const lead = cleanAnswer(text);
    if (!lead || lead.length > 500) return null;
    const allowed = new Set([...nums(exact), ...nums(question), ...nums(today())]);
    for (const n of nums(lead)) if (!allowed.has(n)) return null;
    if (lang !== 'en' && !answerMatchesLanguage(lang, lead)) return null;
    return lead;
  } catch { return null; }
}

const hits = new Map(); // per-user rate limit: 10 AI answers a minute
export function limited(userId) {
  const t = Date.now(), list = (hits.get(userId) || []).filter((x) => t - x < 60_000);
  if (list.length >= 10) { hits.set(userId, list); return true; }
  list.push(t); hits.set(userId, list); return false;
}
export const resetRateLimit = () => hits.clear();

/** Returns { answer, found, links, sources } or null when the AI should not be used (no material, rate limited) so the caller keeps its normal reply. Throws never: a refused or failed call returns { refused } with a plain note. */
/** An engine's error as a workspace user may read it: anything about platform keys, budgets, the console or its staff becomes a plain "not available". */
export const tenantSafe = (msg) => (/console|super admin|api key|\bkey\b|budget|switched off|platform/i.test(String(msg)) ? 'it is not available right now.' : String(msg).slice(0, 120));

export async function askAi(question, history, user, image = null, { noClaude = false } = {}) {
  const q = clip(question, 500);
  try { assertSafeRequest(q); } catch (e) { return { refused: e.message }; }
  const lang = detectLanguage(q);
  const prior = (Array.isArray(history) ? history.slice(-1)[0]?.q : '') || '';
  let mat = material(`${q} ${q.split(/\s+/).length < 6 ? prior : ''}`, lang);
  const qq = `${q} ${q.split(/\s+/).length < 6 ? prior : ''}`;
  const co = !image ? [...companyMaterial(qq, lang), ...recordMaterial(qq, user).map((r) => ({ ...r, rec: true }))] : []; // the company's own notes and the records this person may see: private engines only
  if (!mat.length && !co.length && !image && !limited(user.id)) { // the word list could not read it: ask Groq for English keywords once (counts toward the rate limit)
    const kw = await rewriteForSearch(q, user);
    if (kw) mat = material(kw, 'en');
  }
  const readyAny = (!noClaude && claudeAskReady()) || groqReady() || hordeReady() || freellmOn('chat') || (geminiAskEnabled() && !!geminiConfig().key);
  // nothing matched but the question is about this system (or in Urdu / Roman Urdu): the AI gets the menu map so it can still point to the right menu, or say it is not covered. Gibberish costs nothing.
  // Claude gets the whole menu, tours and setup list anyway, so it can answer any question about the system
  if (!mat.length && !co.length && !image && !noClaude && claudeAskReady() && q.trim().length >= 3) mat = [{ title: 'Menu map (every screen in the menu)', text: menuMap(), map: true }];
  if (!mat.length && !co.length && !image && readyAny && (lang !== 'en' || fixTypos(q).toLowerCase().split(/[^a-z]+/).some((w) => w.length >= 5 && vocab().has(w)))) mat = [{ title: 'Menu map (every screen in the menu)', text: menuMap(), map: true }];
  if (!mat.length && !co.length && !image) return null;
  if (limited(user.id)) return { refused: 'You are asking quickly. Please wait a moment and try again.' };
  const refOf = (blocks) => blocks.map((m, i) => `[${i + 1}] ${m.title}: ${m.text}`).join('\n');
  const ref = refOf([...mat, ...co]), refPublic = refOf(mat); // company info never goes to the Stable Horde community network
  const ready = { claude: !noClaude && claudeAskReady(), groq: groqReady(), horde: hordeReady(), gemini: geminiAskEnabled() && !!geminiConfig().key, freellmapi: freellmOn('chat') };
  // FreeLLMAPI gets this workspace's own notes and records only when this workspace's switch is on (and the master is not pulled); otherwise public guide text only
  const freeWithData = co.length > 0 && tenantDataAllowed(currentTenant()?.id ?? null);
  // a picture can only be read by a Groq vision model
  if (image && !ready.groq) return { refused: 'Questions about a picture need Groq to be connected. Please type your question instead.' };
  const order = image ? ['groq'] : askOrder().filter((p) => ready[p]);
  if (!order.length) {
    // every engine is off or has no key: the guide text itself still answers (never a guess)
    const t = !image ? templatedAnswer(mat, lang) : null;
    if (t) return { ...t, engine: 'guide', links: videoLinks(user, `${q} ${mat[0]?.title || ''}`), notes: ['No AI engine is switched on, so this answer is the help-guide text.'] };
  }
  if (!order.length) return { refused: geminiAskEnabled() || hordeReady() || groqReady() ? 'The AI helper could not answer right now.' : 'The AI helper is not switched on yet. Please ask your administrator or support.' };
  let out = null, lastErr = null, engine = null;
  const notes = []; // why an engine did not answer, shown under the answer (to workspace users: see tenantSafe)
  // workspace users see these notes: they say an engine was not used, never how the platform is configured (keys, console switches)
  for (const p of askOrder()) if (!ready[p] && !(p === 'gemini' || p === 'freellmapi' || p === 'claude')) notes.push(`${ENGINE_NAME[p]} was skipped: it is not available right now.`);
  const run = (provider, strict) => (provider === 'freellmapi' ? viaFreellm(q, freeWithData ? ref : refPublic, history, user, null, lang, strict, freeWithData)
    : provider === 'claude' ? viaClaude(q, refOf([...mat.filter((m) => !m.map), ...co]), history, user, image, lang, strict) // Claude gets the full menu map with addresses separately
    : (provider === 'groq' ? viaGroq : provider === 'gemini' ? viaGemini : viaHorde)(q, provider === 'horde' ? refPublic : ref, history, user, image, lang, strict));
  for (const provider of order) {
    try {
      out = await run(provider, false);
      // asked in Urdu / Roman Urdu / Arabic / Hindi but answered in English: one stricter retry on the same engine
      if (out?.answer && out.found !== false && !answerMatchesLanguage(lang, out.answer)) { const again = await run(provider, true).catch(() => null); if (again?.answer && answerMatchesLanguage(lang, again.answer)) out = again; }
      if (out?.answer) { engine = provider; noteEngine(provider, null); break; }
      if (out?.bad) { noteEngine(provider, new Error('it printed its reasoning instead of an answer')); notes.push(`${ENGINE_NAME[provider]} gave an unusable reply, so it was not shown.`); out = null; }
    } catch (e) { lastErr = e; noteEngine(provider, e); notes.push(`${ENGINE_NAME[provider]} failed: ${tenantSafe(e.message)}`); if (e.extra?.code && !['provider_error'].includes(e.extra.code)) break; } // a switch, limit or budget refusal applies to every engine
  }
  // no engine produced a good answer (busy, failed, or only reasoning): answer from the guide text itself, never from a guess
  if (!out?.answer) {
    const refusal = lastErr?.extra?.code && lastErr.extra.code !== 'provider_error';
    const t = !refusal && !image ? templatedAnswer(mat, lang) : null;
    if (t) return { ...t, engine: 'guide', links: videoLinks(user, `${q} ${mat[0]?.title || ''}`), notes };
    if (lastErr || notes.length) return { refused: refusal ? lastErr.message : 'The AI helper could not answer right now. Please try again in a moment.' };
    return null;
  }
  const answer = String(out?.answer || '').trim().slice(0, 3000);
  if (!answer) return null;
  const found = out.found !== false;
  return { answer, found, engine, notes, show: found ? out.show || null : null, action: found ? out.action || null : null, offers: found ? out.offers || [] : [], links: found ? videoLinks(user, `${q} ${mat[0]?.title || ''}`) : [], sources: found ? [...mat, ...co].filter((m) => !m.map && !m.rec).slice(0, 3).map((m) => m.title) : [] };
}

const SAMPLE_Q = 'How do I add an appointment?';
/**
 * Console: send one sample question to ONE engine only (no fallback, no rate limit) and report what came back: the answer, the model the ledger
 * recorded, how long it took and the error. Goes through the same gateways as real questions, so switches, ledger and scrubbing all apply.
 */
/** Console test for Claude: the same request shape real Ask questions use (agent rules, cached system block, the three tools), so a problem shows here too. */
async function claudeProbe(ref) {
  const system = [{ type: 'text', text: `${AGENT_RULES}\n\nMENU MAP: ${pathMap()}\n\nTOURS: ${tourMap()}`, cache_control: { type: 'ephemeral' } }, { type: 'text', text: voice() }];
  const runTool = async (name) => (name === 'search_help' ? ref || 'Nothing found in the guides for these words.' : { found: false, note: 'Not available in the console test.' });
  const { text } = await claudeWithTools({ feature: 'ask_assistant', purpose: 'ask_assistant', kind: 'ask', system, messages: [{ role: 'user', content: `QUESTION: ${SAMPLE_Q}` }], tools: TOOLS, runTool, maxRounds: 2, maxTokens: 2000 });
  let d = null;
  try { d = JSON.parse(String(text).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { d = null; }
  return { answer: typeof d?.answer === 'string' ? d.answer : cleanAnswer(text) };
}
export async function testAskEngine(engine) {
  if (!['claude', 'groq', 'horde', 'gemini', 'freellmapi'].includes(engine)) throw bad('Choose Claude, Groq, Stable Horde, Gemini or FreeLLMAPI.');
  const out = { engine, name: ENGINE_NAME[engine], question: SAMPLE_Q, ok: false, answer: null, model: null, ms: null, error: null, note: null };
  const keyed = { claude: claudeAskReady(), groq: groqReady(), horde: hordeReady(), gemini: !!geminiConfig().key, freellmapi: freellmOn('chat') }[engine];
  if (!keyed) { out.error = engine === 'claude' ? 'Claude is not connected, is switched off, or is unticked in the Ask engine list.' : engine === 'freellmapi' ? 'FreeLLMAPI is switched off, has no key, or its chat switch is off.' : engine === 'groq' ? (groqKey() ? 'Groq is switched off ("Use Groq in Ask" is unticked).' : 'No Groq key is saved yet.') : engine === 'horde' ? (hordeKey() && !hordeEnabled() ? 'Stable Horde is switched off.' : 'No Stable Horde key is saved yet.') : 'No Gemini key is saved yet.'; return out; }
  if (engine === 'gemini' && !geminiAskEnabled()) out.note = 'Gemini is switched off for Ask ("Allow Gemini for Ask"), so real questions never reach it. This test calls it anyway.';
  const mat = material(SAMPLE_Q, 'en');
  const ref = mat.map((m, i) => `[${i + 1}] ${m.title}: ${m.text}`).join('\n');
  const user = { id: null, name: 'Console test' };
  const provider = engine === 'horde' ? 'stablehorde' : engine === 'claude' ? 'anthropic' : engine;
  const before = ensureTable().prepare('SELECT COALESCE(MAX(id),0) n FROM ai_usage').get().n;
  const t0 = Date.now();
  try {
    const r = engine === 'freellmapi' ? await viaFreellm(SAMPLE_Q, ref, [], user, null, 'en', false, false) : engine === 'claude' ? await claudeProbe(ref) : await (engine === 'groq' ? viaGroq : engine === 'gemini' ? viaGemini : viaHorde)(SAMPLE_Q, ref, [], user, null, 'en', false);
    out.ms = Date.now() - t0;
    if (r?.bad) out.error = `It printed its reasoning instead of an answer: "${r.raw}"`;
    else if (r?.answer) { out.ok = true; out.answer = String(r.answer).slice(0, 1500); }
    else out.error = 'It sent back no answer.';
  } catch (e) { out.ms = Date.now() - t0; out.error = String(e.message || e).slice(0, 300); }
  out.model = ensureTable().prepare("SELECT model FROM ai_usage WHERE key_owner='platform' AND provider=? AND id>? ORDER BY id DESC LIMIT 1").get(provider, before)?.model || null;
  noteEngine(engine, out.ok ? null : new Error(out.error));
  return out;
}
