import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
	CAT_MORALE, DAY_START, DEADLINE_DAY, HP_LOSS, HP_SICK, PIZZA_COST, PLANTS_MORALE, PROMO_AFTER, REST, REST_SOFA, ROLES, ROLE_NAME, START_MONEY, UPGRADES, UPGRADE_COST, UPGRADE_NAME, VIBE_BURNOUT_EDGE, dailyCost as costOf,
	type Brief, type BriefForm, type GameState, type Ledger, type Perks, type Role, type RunState, type Staff, type UpgradeId
} from '$lib/types';
import { log } from '../log';
import { ledger, setLedger, spendLedger } from '../ledger';
import { canSpend, canStart, noteSpend, noteStart, unNoteStart, type LimitCode } from '../limits';
import type { ModelClient } from '../model/client';
import type { ImageModel } from '../model/images';
import { caseOf } from '$lib/case';
import { customBrief, inboxFor, takenFrom } from './briefs';
import { planFor } from './events';
import { JOURNAL_VERSION, appendJournal, clearJournals, journalPath, pruneJournals, readJournal, type RunEntry, type RunSeed } from './journal';
import { Run, type Models } from './run';

/** Стартові баланси, які Влад назвав 04.10.2026; далі він вводить нові з консолей. */
const START_LEDGER = (): Ledger => ({
	claude: { usd: 2.2, at: '2026-10-04', spent: 0 },
	gemini: { usd: 5, at: '2026-10-04', spent: 0 }
});

const START_REP = 15;
const perksFor = (day: number): Perks => ({ day, pizza: false, praised: [] });
const junior = (): Staff => ({ grade: 'junior', done: 0, sulk: false });
/** Похвала не працює, коли людина вже втомлена: тоді їй треба вихідний або гроші. */
export const PRAISE_MAX_STRESS = 60;
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Витрати за день: оренда й зарплати за рівнем і грейдами. */
export const dailyCost = (s: GameState) => costOf(s.reputation, s.team);

/** Зерно з ідентифікатора гравця: вхідні, які він побачив до першої дії, ті самі й після неї. */
export function seedOf(player: string): number {
	let h = 2166136261;
	for (let i = 0; i < player.length; i++) h = Math.imul(h ^ player.charCodeAt(i), 16777619);
	return h >>> 0;
}

/** Без зерна — вхідні лише від дня, як у старих сейвах. */
export function newGame(seed?: number): GameState {
	return {
		...(seed === undefined ? {} : { seed }),
		day: 1,
		money: START_MONEY,
		reputation: START_REP,
		burnout: { strategist: 10, copywriter: 15, designer: 5 },
		morale: { strategist: 75, copywriter: 65, designer: 70 },
		hp: { strategist: 100, copywriter: 100, designer: 100 },
		perks: perksFor(1),
		team: { strategist: junior(), copywriter: junior(), designer: junior() },
		ask: null,
		clock: DAY_START,
		over: null,
		investorOk: false,
		inbox: inboxFor(1, START_REP, [], seed),
		history: [],
		activeRun: null,
		bankrupt: false,
		ledger: START_LEDGER()
	};
}

type Listener = (s: RunState) => void;

/** Старі журнали прибираємо раз на запуск сервера. */
const pruned = new Set<string>();

/**
 * Гра одного гравця. Стан гри — JSON на томі; активний бриф живе в памʼяті, а поруч пишеться його журнал:
 * після перезапуску сервера бриф відновлюється з журналу, а не вийшло — повертається у вхідні без втрат.
 */
export class Game {
	state: GameState;
	private runs = new Map<string, Run>();
	private listeners = new Map<string, Set<Listener>>();
	private counter = 0;

	/** dataDir — спільні архів, картинки й база; saveFile — сейв цього гравця. */
	constructor(private o: { dataDir: string; saveFile?: string; player?: string; model: ModelClient; images: ImageModel; models: Models; paceMs?: number; activeRuns?: () => number }) {
		this.state = this.load();
		if (!pruned.has(o.dataDir)) {
			pruned.add(o.dataDir);
			pruneJournals(o.dataDir);
		}
		clearJournals(o.dataDir, this.player, this.state.activeRun);
		if (this.state.activeRun) this.resume(this.state.activeRun);
	}

	private get player() {
		return this.o.player ?? 'main';
	}

	/** Бриф, на якому сервер перезапустився: той самий сценарій іде по журналу до місця, де став. */
	private resume(id: string) {
		const j = readJournal(journalPath(this.o.dataDir, this.player, id));
		if (j) return this.open(id, j.start.brief, j.start.seed, j.entries).start();
		log('error', 'replay_failed', { run: id, msg: 'журналу нема або він від іншої версії' });
		this.state.activeBrief ??= this.archivedBrief(id);
		this.giveBack();
		this.save();
	}

	/** Сейви, старші за журнали, пишуть лише номер брифу. Сам бриф тоді лежить в архіві прогону. */
	private archivedBrief(id: string): Brief | undefined {
		try {
			const a = JSON.parse(readFileSync(join(this.o.dataDir, 'runs', `${id}.json`), 'utf8')) as { player?: string; state?: RunState };
			const b = a.state?.brief;
			if (a.player !== this.player || a.state?.result || !b || !Number.isFinite(b.prepay)) return undefined;
			// У своєму брифі клієнта в грі звуть «Ти»; у вхідних і для команди він — «Замовник».
			return b.custom ? { ...b, client: { ...b.client, name: 'Замовник' } } : b;
		} catch {
			return undefined;
		}
	}

	private open(id: string, brief: Brief, seed: RunSeed, replay?: RunEntry[]): Run {
		const path = journalPath(this.o.dataDir, this.player, id);
		if (!replay) appendJournal(path, { k: 'start', v: JOURNAL_VERSION, id, at: new Date().toISOString(), brief, seed });
		const free = this.demo && this.imagesDemo;
		const run = new Run(id, brief, {
			...structuredClone(seed),
			model: this.o.model,
			images: this.o.images,
			models: this.o.models,
			dataDir: this.o.dataDir,
			paceMs: this.o.paceMs ?? 0,
			journal: (e) => appendJournal(path, e),
			replay,
			canSpend: () => (free ? null : (canSpend()?.message ?? null)),
			onChange: (r) => this.notify(r),
			onFinish: (r) => this.settle(r),
			onSpend: (p, usd) => this.spend(p, usd),
			// Видимий рахунок не чіпаємо: це оцінка, а не ціна з відповіді.
			onUnseen: (usd) => noteSpend(usd)
		});
		this.runs.set(id, run);
		return run;
	}

	/** Технічний збій: бриф знову перший у вхідних, передплату віддаємо, спробу за день не рахуємо. */
	private giveBack() {
		const s = this.state;
		if (s.activeBrief) {
			// Передплату могли вже витратити на піцу чи генератор. У борг не заганяємо: чого не повернули, на те бриф і подешевшав.
			const back = Math.min(s.activeBrief.prepay, Math.max(0, s.money));
			const owed = s.activeBrief.prepay - back;
			const b = owed ? { ...s.activeBrief, prepay: back, fee: s.activeBrief.fee - owed } : s.activeBrief;
			s.money -= back;
			s.inbox = [b, ...s.inbox.filter((x) => x.id !== b.id)];
			s.taken = (s.taken ?? []).filter((x) => x !== b.id);
			unNoteStart(this.player);
		}
		s.activeRun = null;
		delete s.activeBrief;
		clearJournals(this.o.dataDir, this.player);
	}

	get demo() {
		return this.o.model.demo;
	}

	get imagesDemo() {
		return this.o.images.demo;
	}

	/** Влад вводить залишок з консолі — від цієї миті витрати рахуються заново. */
	setBalance(provider: 'claude' | 'gemini', usd: number): string | null {
		if (!Number.isFinite(usd) || usd < 0 || usd > 100000) return 'Невірна сума.';
		setLedger(provider, usd);
		return null;
	}

	private spend(provider: 'claude' | 'gemini', usd: number) {
		// Спершу денна межа: якщо з рахунком щось не так, вона однаково має спрацювати.
		noteSpend(usd);
		spendLedger(provider, usd);
	}

	/** Стан для гравця: його гра + спільні на сервер рахунки API. */
	view(): GameState {
		return { ...this.state, ledger: ledger(this.o.dataDir) };
	}

	private dirty = false;

	/** Повний запис прогону: стан, усі запити й відповіді моделей — щоб розбирати, що агенти думали. */
	private archive(run: Run) {
		try {
			const dir = join(this.o.dataDir, 'runs');
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, `${run.id}.json`), JSON.stringify({ saved: new Date().toISOString(), player: this.o.player ?? 'main', state: run.state, trace: run.trace }, null, 1));
		} catch (e) {
			log('error', 'archive_failed', { run: run.id, msg: String(e).slice(0, 200) });
		}
	}

	private file() {
		return this.o.saveFile ?? join(this.o.dataDir, 'save.json');
	}

	private load(): GameState {
		try {
			const s = { ...newGame(), ...(JSON.parse(readFileSync(this.file(), 'utf8')) as GameState) };
			// Сейви до рівнів: брифи без рівня перегенеровуємо.
			if (s.inbox.some((b) => !b.custom && (!b.tier || !b.client.role || (b.tier >= 2 && !b.budget)))) s.inbox = inboxFor(s.day, s.reputation, s.taken ?? [], s.seed);
			if (!s.taken) {
				s.taken = takenFrom(s.history.map((h) => h.business));
				s.inbox = inboxFor(s.day, s.reputation, s.taken, s.seed);
			}
			if (!s.perks || s.perks.day !== s.day) s.perks = perksFor(s.day);
			if (typeof s.clock !== 'number') s.clock = DAY_START;
			s.team = Object.fromEntries(ROLES.map((r) => [r, s.team?.[r] ?? junior()])) as GameState['team'];
			return s;
		} catch {
			return newGame(this.o.player ? seedOf(this.o.player) : undefined);
		}
	}

	/** false — диск підвів. Гра йде далі з памʼяті: помилка тут лишила б бриф узятим, але не початим. */
	private save(): boolean {
		try {
			mkdirSync(dirname(this.file()), { recursive: true });
			const tmp = `${this.file()}.tmp`;
			writeFileSync(tmp, JSON.stringify(this.state, null, 1));
			renameSync(tmp, this.file());
			return true;
		} catch (e) {
			log('error', 'save_failed', { player: this.player, msg: String(e).slice(0, 200) });
			return false;
		}
	}

	run(id: string): Run | undefined {
		return this.runs.get(id);
	}

	subscribe(id: string, fn: Listener): () => void {
		const set = this.listeners.get(id) ?? new Set();
		set.add(fn);
		this.listeners.set(id, set);
		return () => set.delete(fn);
	}

	/** Останній заархівований етап кожного прогону: пишемо архів на кожній зміні етапу, а не лише в кінці. */
	private archived = new Map<string, string>();

	private notify(run: Run) {
		for (const fn of this.listeners.get(run.id) ?? []) fn(run.state);
		// Щоб недограний бриф не губився при рестарті сервера.
		if (this.archived.get(run.id) !== run.state.phase) {
			this.archived.set(run.id, run.state.phase);
			this.archive(run);
		}
		if (this.dirty) {
			this.dirty = false;
			this.save();
		}
	}

	/** Хто з команди вигорів повністю — без відпочинку новий бриф не взяти. */
	burnedOut(): string[] {
		return ROLES.filter((r) => this.state.burnout[r] >= 100);
	}

	start(input: { briefId?: string; custom?: BriefForm }, who: { owner?: boolean } = {}): { run?: Run; error?: string; code?: LimitCode } {
		if (this.state.bankrupt) return { error: 'Агенція збанкрутувала. Почни нову гру.' };
		if (this.state.activeRun && this.runs.get(this.state.activeRun)?.state.phase !== 'done') return { error: 'Спершу закінчи поточний бриф.' };
		if (this.burnedOut().length) return { error: 'Хтось у команді вигорів. Дай людям вихідний.' };
		if (this.state.sick?.length) return { error: `${this.state.sick.map((r, i) => (i ? ROLE_NAME[r].toLowerCase() : ROLE_NAME[r])).join(' і ')} на лікарняному. Дай команді вихідний.` };

		let brief: Brief | undefined;
		if (input.custom) {
			const f = input.custom;
			const total = Object.values(f).join('').trim().length;
			if (f.business.trim().length < 3) return { error: 'Напиши, що за бізнес.' };
			if (total < 25) return { error: 'Бриф закороткий: додай цілі або побажання.' };
			if (total > 1500) return { error: 'Бриф задовгий, до 1500 знаків разом.' };
			brief = customBrief(f, this.state.day, this.state.reputation);
		} else brief = this.state.inbox.find((b) => b.id === input.briefId);
		if (!brief) return { error: 'Такого брифу нема у вхідних.' };

		const { player } = this;
		const hit = canStart({ player, owner: !!who.owner, demo: this.demo, activeRuns: this.o.activeRuns?.() ?? 0 });
		if (hit) return { error: hit.message, code: hit.code };

		// Хвіст від гравця: двоє, що стартували в ту саму мілісекунду, не перетруть одне одному архів і картинки.
		const id = `r${Date.now().toString(36)}${(++this.counter).toString(36)}${seedOf(player).toString(36)}`;
		const { burnout, morale, hp, team, clock } = this.state;
		const run = this.open(id, brief, structuredClone({ burnout, morale, hp, staff: team, clock, plan: planFor(id, this.state.day, this.state.calm), generator: !!this.state.upgrades?.includes('generator') }));
		noteStart(player);
		this.state.activeRun = id;
		this.state.activeBrief = brief;
		this.state.inbox = this.state.inbox.filter((b) => b.id !== brief!.id);
		if (!brief.custom) this.state.taken = [...new Set([...(this.state.taken ?? []), brief.id])];
		// Передплата 20% приходить одразу, щойно береш бриф.
		this.state.money += brief.prepay;
		this.save();
		log('info', 'run_start', { player, run: id, brief: brief.id, custom: !!brief.custom, client: brief.client.name, business: brief.client.business });
		run.start();
		return { run };
	}

	/** Підсумок брифу: гроші, репутація, втома, новий день. */
	private settle(run: Run) {
		this.archive(run);
		const res = run.state.result;
		if (!res) {
			this.save();
			return;
		}
		const s = this.state;
		for (const r of ROLES) {
			s.burnout[r] = clamp(s.burnout[r] + res.burnoutDelta[r]);
			s.morale[r] = clamp(s.morale[r] + res.moraleDelta[r]);
		}
		if (res.technical) {
			this.giveBack();
			this.closeRun(run);
			return;
		}
		s.money += res.paid - run.state.brief.prepay;
		s.reputation = clamp(s.reputation + res.repDelta);
		if (res.verdict === 'ok') for (const r of ROLES) s.team[r].done += 1;
		// Після п'яти прийнятих проєктів джун приходить просити підвищення — по одному.
		if (!s.ask) s.ask = ROLES.find((r) => s.team[r].grade === 'junior' && !s.team[r].sulk && s.team[r].done >= PROMO_AFTER) ?? null;
		s.history = [
			{
				day: s.day,
				client: run.state.brief.client.name,
				business: run.state.brief.client.business,
				name: run.state.elements.name?.text ?? '—',
				verdict: res.verdict,
				paid: res.paid,
				repDelta: res.repDelta,
				case: caseOf(run.state),
				...(res.first ? { first: res.first } : {}),
				...(res.ideaState ? { ideaState: res.ideaState } : {}),
				...(res.killer ? { killer: res.killer } : {}),
				...(run.state.brief.custom ? { custom: true } : {})
			},
			...s.history
		].slice(0, 50);
		s.activeRun = null;
		delete s.activeBrief;
		this.nextDay();
		this.closeRun(run);
	}

	/** Спершу сейв, потім журнал: якщо сервер упаде між ними, підсумок уже враховано, а зайвий журнал прибереться сам. */
	private closeRun(run: Run) {
		// Не записалось — журнал лишаємо: після перезапуску бриф відновиться з нього.
		if (this.save() !== false) clearJournals(this.o.dataDir, this.player);
		this.notify(run);
		// Старі брифи з памʼяті прибираємо, лишаємо останній — щоб його було видно після завершення.
		for (const id of [...this.runs.keys()]) if (id !== run.id) this.runs.delete(id);
	}

	/**
	 * Новий день: оренда й зарплати, стрес від 50% забирає здоровʼя (дійшло до краю — лікарняний), нові брифи.
	 * На восьмий ранок інвестор дивиться на рахунок: у плюсі — живемо далі, ні — суд.
	 */
	private nextDay() {
		const s = this.state;
		s.money -= dailyCost(s);
		for (const r of ROLES) if (s.burnout[r] >= 50) s.hp[r] = clamp(s.hp[r] - (s.burnout[r] >= VIBE_BURNOUT_EDGE ? HP_LOSS.high : HP_LOSS.mid));
		// На лікарняний ідуть самі, а повертає лише вихідний.
		s.sick = ROLES.filter((r) => s.sick?.includes(r) || s.hp[r] <= HP_SICK);
		if (s.upgrades?.includes('plants')) for (const r of ROLES) s.morale[r] = clamp(s.morale[r] + PLANTS_MORALE);
		s.day += 1;
		s.clock = DAY_START;
		s.perks = perksFor(s.day);
		s.inbox = inboxFor(s.day, s.reputation, s.taken ?? [], s.seed);
		if (s.money < 0) s.over = 'bankrupt';
		else if (s.day === DEADLINE_DAY && !s.investorOk) {
			if (s.money > START_MONEY) s.investorOk = true;
			else s.over = 'investor';
		}
		s.bankrupt = !!s.over;
	}

	rest(): string | null {
		if (this.state.activeRun) return 'Спершу закінчи бриф.';
		if (this.state.bankrupt) return 'Гру закінчено.';
		const s = this.state;
		const rest = s.upgrades?.includes('sofa') ? REST_SOFA : REST;
		for (const r of ROLES) {
			s.burnout[r] = clamp(s.burnout[r] - rest.stress);
			s.morale[r] = clamp(s.morale[r] + rest.morale);
			s.hp[r] = clamp(s.hp[r] + rest.hp);
			// Образа минає після вихідного.
			s.team[r].sulk = false;
		}
		s.sick = s.sick?.filter((r) => s.hp[r] <= HP_SICK);
		this.nextDay();
		this.save();
		return null;
	}

	/** Відповідь на прохання про підвищення: так — зарплата ×2 і мораль; ні — образа до вихідного. */
	answer(yes: boolean): string | null {
		const s = this.state;
		const r = s.ask;
		if (!r) return 'Ніхто нічого не просить.';
		if (yes) {
			s.team[r] = { ...s.team[r], grade: 'middle' };
			s.morale[r] = clamp(s.morale[r] + 15);
		} else {
			s.team[r] = { ...s.team[r], sulk: true, done: 0 };
			s.morale[r] = clamp(s.morale[r] - 25);
		}
		s.ask = null;
		log('info', 'promo_answer', { role: r, yes });
		this.save();
		return null;
	}

	/**
	 * Кава — скільки завгодно: мораль +1, але й стрес +1. Піца — раз на день, мораль +8 за 400 ₴.
	 * Похвала — раз на день кожному: +6 моралі, але при стресі понад 60% лише дратує (−4).
	 */
	perk(kind: 'coffee' | 'pizza' | 'praise' | 'cat', role?: Role): { error?: string; note?: string } {
		const s = this.state;
		if (s.bankrupt) return { error: 'Гру закінчено.' };
		if (s.perks.day !== s.day) s.perks = perksFor(s.day);
		if (kind === 'pizza' && s.perks.pizza) return { error: 'Піца сьогодні вже була.' };
		if (kind === 'pizza' && s.money < PIZZA_COST) return { error: 'Нема грошей на піцу.' };
		if (kind === 'praise' && (!role || !ROLES.includes(role))) return { error: 'Кого хвалимо?' };
		if (kind === 'praise' && s.perks.praised.includes(role!)) return { error: 'Сьогодні вже хвалив — вдруге звучить підозріло.' };
		if (kind === 'cat' && s.perks.cat) return { error: 'Кіт уже наситився увагою. Завтра.' };
		const run = s.activeRun ? this.runs.get(s.activeRun) : undefined;
		const live = run && run.state.phase !== 'done' ? run : undefined;
		const stressOf = (r: Role) => (live ? live.state.agents[r].burnout : s.burnout[r]);
		const apply = (stress: Partial<Record<Role, number>>, morale: Partial<Record<Role, number>>) => {
			if (live) live.adjust(stress, morale);
			else for (const r of ROLES) {
				s.burnout[r] = clamp(s.burnout[r] + (stress[r] ?? 0));
				s.morale[r] = clamp(s.morale[r] + (morale[r] ?? 0));
			}
		};
		const moraleOf = (r: Role) => (live ? live.state.agents[r].morale : s.morale[r]);
		const all = (n: number) => Object.fromEntries(ROLES.map((r) => [r, n])) as Record<Role, number>;
		let note = '';
		if (kind === 'coffee') {
			// З кращою кавоваркою перша кава дня — без стресу; далі як завжди, нічия між мораллю і стресом.
			const free = !!s.upgrades?.includes('coffee') && !s.perks.coffees;
			s.perks.coffees = (s.perks.coffees ?? 0) + 1;
			// На краю шкали одна половина чашки пропала б, а друга ні — і кава лікувала б або калічила. Тож там вона не діє.
			const takes = Object.fromEntries(ROLES.filter((r) => free || (moraleOf(r) < 100 && stressOf(r) < 100)).map((r) => [r, 1])) as Partial<Record<Role, number>>;
			apply(free ? {} : takes, takes);
			note = free ? 'Кава готова: мораль +1' : Object.keys(takes).length ? 'Кава готова: мораль +1, стрес +1' : 'Кава вже нікого не бере';
		} else if (kind === 'cat') {
			s.perks.cat = true;
			apply({}, all(CAT_MORALE));
			note = `Кіт дався погладити: мораль +${CAT_MORALE}`;
		} else if (kind === 'pizza') {
			s.perks.pizza = true;
			s.money -= PIZZA_COST;
			apply({}, all(8));
			note = `Піца приїхала: мораль команди +8, −${PIZZA_COST} ₴`;
		} else {
			s.perks.praised = [...s.perks.praised, role!];
			if (stressOf(role!) > PRAISE_MAX_STRESS) {
				apply({}, { [role!]: -4 });
				note = 'Похвала не зайшла: втома понад 60%, треба вихідний або гроші. Мораль −4';
			} else {
				apply({}, { [role!]: 6 });
				note = 'Похвала зайшла: мораль +6';
			}
		}
		log('info', 'perk', { kind, role });
		this.save();
		return { note };
	}

	/** Покращення офісу за ігрові гроші; можна й посеред брифу. */
	buy(item: UpgradeId): { error?: string; note?: string } {
		const s = this.state;
		if (s.bankrupt) return { error: 'Гру закінчено.' };
		if (!UPGRADES.includes(item)) return { error: 'Такого не продають.' };
		if (s.upgrades?.includes(item)) return { error: 'Це вже стоїть в офісі.' };
		const cost = UPGRADE_COST[item];
		if (s.money < cost) return { error: 'Не вистачає грошей.' };
		s.money -= cost;
		s.upgrades = [...(s.upgrades ?? []), item];
		// Куплений посеред відключення генератор вмикається одразу.
		if (item === 'generator' && s.activeRun) this.runs.get(s.activeRun)?.power();
		log('info', 'upgrade', { item });
		this.save();
		return { note: `${UPGRADE_NAME[item]}: −${cost.toLocaleString('uk-UA')} ₴` };
	}

	/** «Без тривог»: діє з наступного брифу. */
	setCalm(on: boolean) {
		this.state.calm = on;
		this.save();
	}

	reset() {
		for (const r of this.runs.values()) r.drop();
		this.runs.clear();
		clearJournals(this.o.dataDir, this.player);
		this.state = newGame(Math.floor(Math.random() * 2 ** 31));
		this.save();
	}
}
