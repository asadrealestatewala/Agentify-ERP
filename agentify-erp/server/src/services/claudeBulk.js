// One-off bulk jobs on the platform Claude key (Super Admin console > Blog agent > Bulk with Claude). Two jobs:
//   blog  - many blog DRAFTS through the normal blog agent pipeline (topics, research, write, checks), never auto-published
//   cards - one training card per feature (who it is for, where it is, steps, tips, What's New text, short help article, FAQ)
// Both run in the background with a few calls in parallel and stop at a dollar limit measured from the ai_usage ledger
// (Claude calls only, counted from the moment the job started), at a stop time, when the count is reached, or when stopped by hand.
import { claudeMessage, anthropicReady } from './anthropicGateway.js';
import { ensureTable } from './aiUsage.js';
import { store } from './blogStore.js';
import { proposeTopics, makeOne, settings as blogSettings, syncReviewAlert } from './blogAgent.js';
import { BRAND, BRAND_RULES } from './brandFacts.js';
import { bad } from '../util.js';

export const MAX = { blog: 600, cards: 400, concurrency: 16, budget: 200 };
const job = { blog: null, cards: null };

const ensureCards = () => { const d = store(); d.exec(`CREATE TABLE IF NOT EXISTS training_cards(id INTEGER PRIMARY KEY, feature TEXT NOT NULL, area TEXT, page TEXT, card TEXT NOT NULL, model TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`); return d; };
export const claudeSpentSince = (iso) => ensureTable().prepare("SELECT COALESCE(SUM(usd),0) s, COUNT(*) n, COALESCE(SUM(input_tokens),0) i, COALESCE(SUM(output_tokens),0) o FROM ai_usage WHERE provider='anthropic' AND key_owner='platform' AND at>=?").get(iso);

const view = (j) => j && ({ kind: j.kind, running: j.running, started_at: j.started_at, ended_at: j.ended_at, stop_reason: j.stop_reason, target: j.target, done: j.done, failed: j.failed,
  budget_usd: j.budget, stop_at: j.stopAt, concurrency: j.concurrency, spent: claudeSpentSince(j.started_at), last_errors: j.errors.slice(-5) });
export const status = () => ({ ready: anthropicReady(), blog: view(job.blog), cards: view(job.cards), cards_saved: ensureCards().prepare('SELECT COUNT(*) n FROM training_cards').get().n, max: MAX });

function newJob(kind, { target, budget_usd, concurrency, stop_at }) {
  if (!anthropicReady()) throw bad('Add the Claude key in Console > AI first.');
  if (job[kind]?.running) throw bad('That job is already running.');
  const t = Number(target), b = Number(budget_usd), c = Number(concurrency || 6);
  if (!Number.isInteger(t) || t < 1 || t > MAX[kind]) throw bad(`Choose 1 to ${MAX[kind]} items`);
  if (!(b > 0 && b <= MAX.budget)) throw bad(`The dollar limit must be above 0 and at most ${MAX.budget}`);
  if (!Number.isInteger(c) || c < 1 || c > MAX.concurrency) throw bad(`Run 1 to ${MAX.concurrency} at a time`);
  const stopAt = stop_at ? new Date(stop_at) : null; if (stopAt && Number.isNaN(stopAt.getTime())) throw bad('The stop time is not a valid date');
  job[kind] = { kind, running: true, started_at: new Date().toISOString(), ended_at: null, stop_reason: null, target: t, done: 0, failed: 0, budget: b, stopAt: stopAt?.toISOString() || null, concurrency: c, errors: [], stop: false };
  return job[kind];
}
/** Why a job must stop now, or null to go on. */
function why(j) {
  if (j.stop) return 'Stopped by hand';
  if (j.done >= j.target) return 'Finished';
  if (claudeSpentSince(j.started_at).s >= j.budget) return 'Dollar limit reached';
  if (j.stopAt && Date.now() >= Date.parse(j.stopAt)) return 'Stop time reached';
  if (j.failed >= 25 && j.failed > j.done) return 'Too many failures';
  return null;
}
async function pool(j, next) {
  const worker = async () => { for (;;) { if (why(j)) return; const item = await next(); if (!item) return; try { await item(); j.done++; } catch (e) { j.failed++; j.errors.push(String(e.message).slice(0, 200)); if (/busy|rate|overloaded/i.test(e.message)) await new Promise((r) => setTimeout(r, 8000)); } } };
  await Promise.all(Array.from({ length: j.concurrency }, worker));
}
const finish = (j) => { j.running = false; j.ended_at = new Date().toISOString(); j.stop_reason = why(j) || 'Nothing left to do'; };
export function stop(kind) { if (job[kind]) job[kind].stop = true; return status(); }

// ---- blog drafts
export function startBlog(opts = {}, by = null) {
  const s = blogSettings(); if (!s.tavily.set) throw bad('Add a Tavily key in the Blog agent settings first.');
  const j = newJob('blog', opts); const focus = String(opts.focus || s.focus);
  let queue = [], fetching = null, dry = 0;
  const next = async () => {
    while (!queue.length) {
      if (why(j) || dry >= 3) return null;
      if (!fetching) fetching = proposeTopics(20, focus, 6, 'claude').then((t) => { if (!t.length) dry++; queue.push(...t); }).catch((e) => { dry++; j.errors.push(`Topics: ${String(e.message).slice(0, 160)}`); }).finally(() => { fetching = null; });
      await fetching;
    }
    const t = queue.shift();
    return () => makeOne(t, { auto: false, engine: 'claude', softSearch: true });
  };
  pool(j, next).catch((e) => j.errors.push(String(e.message))).finally(() => { finish(j); syncReviewAlert(); });
  return status();
}

// ---- training cards
const CARD_SYSTEM = `You write short, practical training cards for ${BRAND}, a CRM and ERP for real estate agencies, property developers, housing societies and construction contractors (mainly in Pakistan; also UAE, UK, US, Canada). ${BRAND_RULES}
Each card teaches ONE feature to a busy office user who has never been trained. Use plain words and short sentences. Steps name the menu and buttons the user presses, as given in the feature notes; if the notes do not say the exact button, describe the action plainly ("open the record and choose Edit") and never invent screen names. No invented numbers, prices, laws or customer names.
Reply with JSON only: {"title": "How to ...", "summary": "one sentence", "roles": ["who uses it"], "where": "Menu > Page", "before_you_start": ["..."], "steps": ["...", "... 4 to 9 steps"], "tips": ["... 2 to 4"], "mistakes": ["... 1 to 3 common mistakes and how to avoid them"], "whats_new": "2 lines for a What's New pop-up", "help_article": "a 200-350 word help article in Markdown with ## headings", "faq": [["question","answer"], ... 3 items], "ask_phrases": ["5 ways a user might ask the in-app assistant about this"], "urdu_title": "the title in Urdu"}`;
const jsonOf = (t) => { try { return JSON.parse(String(t).match(/\{[\s\S]*\}/)?.[0] || ''); } catch { return null; } };

export function startCards(opts = {}) {
  const list = (Array.isArray(opts.features) ? opts.features : []).map((f) => ({ name: String(f?.name || '').trim().slice(0, 120), area: String(f?.area || '').slice(0, 80), page: String(f?.page || '').slice(0, 160), notes: String(f?.notes || '').slice(0, 1500) })).filter((f) => f.name);
  if (!list.length) throw bad('Send the list of features to write cards for.');
  const d = ensureCards();
  const have = new Set(opts.redo ? [] : d.prepare('SELECT feature FROM training_cards').all().map((r) => r.feature));
  const todo = list.filter((f) => !have.has(f.name));
  const j = newJob('cards', { ...opts, target: Math.max(1, Math.min(todo.length, MAX.cards)) });
  let i = 0;
  const next = async () => {
    const f = todo[i++]; if (!f) return null;
    return async () => {
      const prompt = `Feature: ${f.name}\nArea: ${f.area || '-'}\nWhere in the app: ${f.page || '-'}\nFeature notes:\n${f.notes || '(none)'}`;
      for (let attempt = 0; attempt < 2; attempt++) {
        const { text, model } = await claudeMessage({ feature: 'blog_agent', purpose: 'training_cards', kind: 'redesign', effort: 'high', maxTokens: 16000, timeout: 300_000, system: CARD_SYSTEM, messages: [{ role: 'user', content: prompt }] });
        const card = jsonOf(text);
        if (card?.title && Array.isArray(card.steps)) { d.prepare('INSERT INTO training_cards(feature, area, page, card, model) VALUES(?,?,?,?,?)').run(f.name, f.area, f.page, JSON.stringify(card), model); return; }
      }
      throw new Error(`${f.name}: no usable card twice`);
    };
  };
  if (!todo.length) { finish(j); return status(); }
  pool(j, next).catch((e) => j.errors.push(String(e.message))).finally(() => finish(j));
  return status();
}
export const listCards = () => ensureCards().prepare('SELECT id, feature, area, page, card, model, created_at FROM training_cards ORDER BY id').all().map((r) => ({ ...r, card: JSON.parse(r.card) }));
