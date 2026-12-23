import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REP_BY_IDEA, REP_GIVEUP, REP_OWN, ROLES, type Brief, type Burnout } from '$lib/types';
import { needOf, needsCringe } from '$lib/picks';
import type { CallOptions, RequestParams } from '../model/client';
import { FakeModel } from '../model/fake';
import { FakeImages } from '../model/images';
import { inboxFor } from './briefs';
import { fake } from './fake';
import { Run } from './run';

const MODELS = { agent: 'a', review: 'r', client: 'c', gpt: 'g' };
const all = (n: number): Burnout => ({ strategist: n, copywriter: n, designer: n });
const FRESH = { morale: all(95), burnout: all(0) };
const NORMAL = { morale: all(60), burnout: all(35) };
const TIRED = { morale: all(25), burnout: all(70) };
type Answer = (p: RequestParams, o: CallOptions) => unknown;

/** Модель, якій тест може підмінити окремі відповіді; undefined — відповідає демо. */
function mk(answer: Answer = () => undefined, team = NORMAL, brief: Brief = inboxFor(1, 40)[0], id = 'rounds') {
	const model = new FakeModel();
	const orig = model.call.bind(model);
	model.call = async (p, o) => {
		const x = answer(p, o);
		return orig(p, x === undefined ? o : { ...o, fake: () => x });
	};
	const images = new FakeImages();
	const run = new Run(id, brief, { model, images, models: MODELS, dataDir: mkdtempSync(join(tmpdir(), 'rounds-')), burnout: structuredClone(team.burnout), morale: structuredClone(team.morale) });
	run.start();
	return { run, model, images };
}
const last = (p: RequestParams) => { const c = p.messages.at(-1)!.content; return typeof c === 'string' ? c : JSON.stringify(c); };
const until = async (run: Run, f: () => boolean, picks = [0, 0, 0]) => {
	for (let i = 0; !f(); i++) {
		if (i > 3000) throw new Error(`завис на ${run.state.phase}`);
		if (run.state.phase === 'pick_position') run.decide({ action: 'pick', index: picks[0] });
		else if (run.state.phase === 'pick_name') run.decide({ action: 'pick', index: picks[1] });
		else if (run.state.phase === 'pick_logo') run.decide({ action: 'pick', index: picks[2] });
		else if (run.state.phase === 'player_core' || run.state.phase === 'player_content') run.decide({ action: 'submit' });
		await new Promise((r) => setTimeout(r, 0));
	}
};
const clientTurn = (run: Run, n: number) => until(run, () => run.state.phase.startsWith('client_decision') && run.state.verdicts.length === n);
const isClient = (o: CallOptions) => o.purpose === 'client' && o.who.endsWith(':client');
/** Коло клієнта з відомих правок: a — повітря, q — питання, f — страх. */
const turn = (kinds: string, tag = 'правка') => ({
	opening: 'Дивлюсь.', vibe_line: '', reaction: 'Ну таке.', mood: 45,
	demands: [...kinds].map((k, i) => ({ text: `${tag} ${i}`, say: `кажу ${tag} ${i}`, kind: k === 'a' ? 'air' : k === 'q' ? 'question' : 'fear', again: 0 }))
});
const clientPrompts = (model: FakeModel) => model.requests.filter((r) => r.purpose === 'client' && r.who.endsWith(':client')).map((r) => last(r.params));

describe('вигляд команди вирішує, скільки правок обовʼязкові', () => {
	it('бадьорі: з пʼяти досить двох не найстрашніших, і зайвого кола нема', async () => {
		let n = 0;
		const { run, model } = mk((_, o) => (isClient(o) && n++ === 0 ? turn('aqaff') : undefined), FRESH);
		await clientTurn(run, 1);
		expect(run.state.verdicts[0]).toMatchObject({ vibe: 'fresh', need: 2, needCringe: false });
		expect(run.decide({ action: 'retry', picks: [0, 1] })).toBeNull();
		await clientTurn(run, 2);
		expect(run.state.verdicts[0].satisfied).toBe(true);
		// відпущене забуто назавжди, а не повертається
		const next = clientPrompts(model)[1];
		expect(next).toMatch(/більше не згадуй:\n- правка 2\n- правка 3\n- правка 4/);
		expect(next).not.toContain('Повтори кожну зліше');
		run.decide({ action: 'retry' });
		await clientTurn(run, 3);
		expect(run.state.verdicts[2].verdict).toBe('ok');
		run.drop();
	});

	it('сонні: ті самі пʼять — чотири й обовʼязково страшна; відкинуте вертається зліше, одне зайве коло', async () => {
		let n = 0;
		const { run, model } = mk((_, o) => (isClient(o) && n++ === 0 ? turn('aqaff') : undefined), TIRED);
		await clientTurn(run, 1);
		expect(run.state.verdicts[0]).toMatchObject({ vibe: 'tired', need: 4, needCringe: true });
		run.decide({ action: 'retry', picks: [0, 1] });
		await clientTurn(run, 2);
		expect(run.state.verdicts[0].satisfied).toBe(false);
		const next = clientPrompts(model)[1];
		const again = next.slice(next.indexOf('Повтори кожну зліше'));
		for (const i of [2, 3, 4]) expect(again).toContain(`правка ${i}`);
		const asked = next.slice(next.indexOf('не повторюйся'), next.indexOf('Повтори кожну зліше'));
		expect(asked).toContain('правка 0');
		for (const i of [2, 3, 4]) expect(asked).not.toContain(`правка ${i}`);
		expect(run.state.verdicts[1].demands.slice(0, 3)).toEqual(['правка 2', 'правка 3', 'правка 4']);
		// вдруге не почули — більше не додає кіл: на четвертому він у захваті
		run.decide({ action: 'retry', picks: [0] });
		await clientTurn(run, 3);
		expect(clientPrompts(model)[2]).not.toContain('Повтори кожну зліше');
		run.decide({ action: 'retry', picks: [0] });
		await clientTurn(run, 4);
		expect(run.state.verdicts[3].verdict).toBe('ok');
		run.drop();
	});

	for (const [vibe, team] of [['fresh', FRESH], ['normal', NORMAL], ['tired', TIRED]] as const)
		it.each(['f', 'af', 'aqf', 'aqff', 'aqaff', 'a', 'aa', 'aaa', 'aaaa', 'aaaaa'])(`${vibe}: коло «%s» — число з правила, репліка про команду остання`, async (kinds) => {
			const { run } = mk((_, o) => (isClient(o) ? turn(kinds) : undefined), team);
			await clientTurn(run, 1);
			const v = run.state.verdicts[0], cringe = [...kinds].filter((k) => k === 'f').length;
			expect(v).toMatchObject({ vibe, need: needOf(kinds.length, vibe, cringe), needCringe: needsCringe(vibe, cringe) });
			expect(v.vibeLine).toBeTruthy();
			expect(v.lines.at(-1)).toBe(v.vibeLine);
			// узяв рівно стільки, скільки сказано (і страшну, якщо треба) — клієнта почули
			const picks = [...kinds].map((_, i) => i).sort((a, b) => Number(kinds[b] === 'f') - Number(kinds[a] === 'f')).slice(0, v.need);
			expect(run.decide({ action: 'retry', picks })).toBeNull();
			await clientTurn(run, 2);
			expect(run.state.verdicts[0].satisfied).toBe(true);
			run.drop();
		});

	it('єдина страшна правка бадьорій команді: можна лишити як є, і переробки нема', async () => {
		let n = 0;
		const { run, model } = mk((_, o) => (isClient(o) && n++ === 0 ? turn('f') : undefined), FRESH);
		await clientTurn(run, 1);
		expect(run.state.verdicts[0].need).toBe(0);
		expect(run.decide({ action: 'retry', picks: [] })).toBeNull();
		await clientTurn(run, 2);
		expect(model.requests.some((r) => r.purpose === 'rework')).toBe(false);
		expect(run.state.log.some((l) => l.text === 'Лишили як є.')).toBe(true);
		expect(clientPrompts(model)[1]).not.toContain('після твоїх правок');
		run.drop();
	});

	it('порожньо можна лише тоді, коли клієнт дозволив', async () => {
		const { run } = mk((_, o) => (isClient(o) ? turn('af') : undefined), NORMAL);
		await clientTurn(run, 1);
		expect(run.decide({ action: 'retry', picks: [] })).toMatch(/хоча б одну/);
		run.drop();
	});

	it('репліка моделі з чужим числом не проходить, зі своїм — звучить дослівно', async () => {
		const say = async (vibe_line: string) => {
			// Склад кола не менший за заданий промптом, щоб обіцяне число збіглося з порахованим.
			const { run } = mk((p, o) => {
				if (!isClient(o)) return undefined;
				const n = Number(/рівно (\d)/.exec(last(p))?.[1] ?? 1), serious = Number(/- (\d) — «серйозна»/.exec(last(p))?.[1] ?? 0);
				return { ...turn('f'.repeat(serious) + 'a'.repeat(n - serious)), vibe_line: vibe_line.replace('{K}', /скажи словом: «(.)/.exec(last(p))?.[1] === 'д' ? 'Дві' : 'Три') };
			}, NORMAL);
			await clientTurn(run, 1);
			const v = run.state.verdicts[0];
			run.drop();
			return v.vibeLine;
		};
		// Сказав і число, і про серйозну — ні слова не міняємо.
		expect(await say('Лиця нормальні. {K}, і хоч одна серйозна.')).toMatch(/^Лиця нормальні\. (Дві|Три), і хоч одна серйозна\.$/);
		// Про людей сказав, а число забув — його слова лишаються, число дописане.
		expect(await say('Нормальні у вас лиця. Працюйте.')).toMatch(/^Нормальні у вас лиця\. Працюйте\. (Дві|Три) обовʼязково\. .*(дрібниц|серйозн)/);
		expect(await say('Зробіть сім і йдіть.')).not.toContain('сім');
	});

	it('вигляд команди не потрапляє в завдання команді', async () => {
		const work = async (team: typeof FRESH) => {
			const { run, model } = mk((_, o) => (o.purpose === 'gpt' ? { answer: 'усі обіцяють якість', source: '' } : undefined), team);
			await clientTurn(run, 1);
			run.drop();
			return model.requests.filter((r) => ['read', 'core'].includes(r.purpose)).map((r) => last(r.params));
		};
		const [a, b] = [await work(FRESH), await work(TIRED)];
		expect(a.length).toBe(b.length);
		expect(a).toEqual(b);
	});
});

describe('клієнта не почули', () => {
	const only = (kinds: string, team = NORMAL, brief = inboxFor(1, 15)[0]) => { let n = 0; return mk((_, o) => (isClient(o) && !o.who.includes('judge') && n < 9 ? turn(kinds, `коло${++n}`) : undefined), team, brief); };

	it('удруге — він дописує обовʼязкове сам, і воно йде в роботу; більше кіл не стає', async () => {
		const { run, model } = only('aqaff');
		await clientTurn(run, 1);
		expect(run.state.verdicts[0]).toMatchObject({ rounds: 3, need: 3 });
		expect(run.state.verdicts[0].extra).toBeUndefined();
		run.decide({ action: 'retry', picks: [0] });
		await clientTurn(run, 2);
		expect(run.state.verdicts[0].forced).toBeUndefined();
		const v = run.state.verdicts[1];
		// Вікно знає наперед: коло додано, ще одного не буде.
		expect(v).toMatchObject({ round: 2, rounds: 4, extra: true });
		const mine = [v.demands.length - 5];
		expect(run.decide({ action: 'retry', picks: mine })).toBeNull();
		await clientTurn(run, 3);
		const after = run.state.verdicts[1];
		expect(after.satisfied).toBe(false);
		expect(after.forced!.length).toBeGreaterThan(0);
		expect(after.picked).toEqual([...mine, ...after.forced!].sort((a, b) => a - b));
		expect(after.picked!.length).toBeGreaterThanOrEqual(after.need!);
		expect(after.forced!.some((i) => after.cringe!.includes(i))).toBe(true);
		const work = model.requests.filter((r) => r.purpose === 'rework').map((r) => last(r.params)).join('\n');
		for (const i of after.forced!) expect(work).toContain(after.demands[i]);
		expect(run.state.log.some((l) => l.who === 'client' && /список|дописав|дописала/.test(l.text))).toBe(true);
		run.decide({ action: 'retry', picks: [0] });
		await clientTurn(run, 4);
		expect(run.state.verdicts[3]).toMatchObject({ verdict: 'ok', round: 4, rounds: 4 });
		run.drop();
	});

	it('ігнорувати його не вигідніше, ніж брати рівно стільки, скільки сказано', async () => {
		// Скільки серйозних правок дійшло до ідеї за платформу: хто щоразу бере одну дрібницю і хто бере обовʼязкове.
		const taken = async (lazy: boolean, id: string) => {
			const { run } = mk(undefined, NORMAL, inboxFor(1, 15)[0], id);
			await until(run, () => {
				const v = run.state.verdicts.at(-1);
				if (run.state.phase !== 'client_decision_core' || !v) return false;
				if (v.verdict === 'ok') return true;
				const order = v.demands.map((_, i) => i).sort((a, b) => Number(v.cringe!.includes(a)) - Number(v.cringe!.includes(b)));
				const need = v.needCringe ? [...order.slice(0, v.need! - 1), order.at(-1)!] : order.slice(0, v.need);
				run.decide({ action: 'retry', picks: lazy ? order.slice(0, 1) : need });
				return false;
			});
			const n = run.state.verdicts.flatMap((v) => (v.picked ?? []).filter((i) => v.cringe!.includes(i))).length;
			const stress = ROLES.reduce((a, r) => a + run.state.agents[r].burnout, 0);
			run.drop();
			return { n, stress };
		};
		let lazy = 0, fair = 0, lazyStress = 0, fairStress = 0;
		for (let i = 0; i < 12; i++) {
			const a = await taken(true, `lz${i}`), b = await taken(false, `lz${i}`);
			lazy += a.n; fair += b.n; lazyStress += a.stress; fairStress += b.stress;
		}
		expect(lazy).toBeGreaterThanOrEqual(fair);
		expect(lazyStress).toBeGreaterThan(fairStress);
	});

	it('відкинули обидві з пари, що суперечить, — вертається лише його половина', async () => {
		const big = inboxFor(1, 80)[0];
		const four = {
			opening: 'Ну.', vibe_line: '', reaction: 'Х', mood: 45, clash: [1, 2],
			demands: [['слоган коротший', 'fear', 'me'], ['слоган довший', 'fear', 'other'], ['тінь знаку', 'air', 'me'], ['фон темніший', 'air', 'other']].map(([text, kind, who]) => ({ text, say: text, kind, who, again: 0 }))
		};
		let n = 0;
		const { run, model } = mk((_, o) => (isClient(o) && n++ === 0 ? four : undefined), NORMAL, big);
		await clientTurn(run, 1);
		run.decide({ action: 'retry', picks: [2] });
		await clientTurn(run, 2);
		const next = clientPrompts(model)[1];
		const back = next.slice(next.indexOf('Повтори кожну зліше'));
		expect(back).toContain('слоган коротший');
		expect(back).not.toContain('слоган довший');
		expect(next).toMatch(/більше не згадуй:\n- слоган довший/);
		run.drop();
	});

	it('узяв рівно стільки, скільки він сказав, і лишився винен — неможливо: про серйозну він каже сам', async () => {
		for (const [kinds, team] of [['aqaff', NORMAL], ['aaaaf', TIRED], ['aaf', NORMAL], ['aff', NORMAL], ['aaaa', TIRED]] as const) {
			const { run } = only(kinds, team);
			await clientTurn(run, 1);
			const v = run.state.verdicts[0];
			const safe = kinds.length - v.cringe!.length;
			expect(/дрібниц|серйозн/.test(v.vibeLine!), `${kinds}: ${v.vibeLine}`).toBe(!!v.needCringe && v.need! <= safe);
			run.drop();
		}
	});

	it('мораль і бічна панель не видають вирок, поки гравець не відповів', async () => {
		let run!: Run;
		let was: number[] = [];
		// Мораль у мить, коли клієнта вже питають: усе, що зміниться звідси до відповіді гравця, — підказка наперед.
		run = mk((_, o) => {
			if (!isClient(o) || was.length) return undefined;
			was = ROLES.map((r) => run.state.agents[r].morale);
			return turn('aqaff');
		}, NORMAL, inboxFor(1, 15)[0]).run;
		await clientTurn(run, 1);
		expect(ROLES.map((r) => run.state.agents[r].morale)).toEqual(was);
		run.decide({ action: 'retry' });
		await until(run, () => run.state.phase === 'player_core');
		for (const [i, r] of ROLES.entries()) expect(run.state.agents[r].morale).toBeLessThan(was[i]);
		run.drop();
	});

	it('останнє коло: у завданні — лише зроблене, кожне раз', async () => {
		const { run, model } = only('aa', FRESH);
		await clientTurn(run, 1);
		run.decide({ action: 'retry', picks: [0] });
		await clientTurn(run, 2);
		run.decide({ action: 'retry', picks: [1] });
		await clientTurn(run, 3);
		const t = clientPrompts(model)[2];
		expect(t).toMatch(/зробила на твоє прохання:\n- коло1 0\n- коло2 1\n/);
		expect(t).not.toContain('вигадай інше');
		run.drop();
	});
});

describe('три ідеї на вибір', () => {
	it('рецензії йдуть поруч із назвами, а не після; різні предмети; вибір ставить ідею, назву і слоган', async () => {
		const { run, model } = mk();
		let namingDone = false, reviewsBefore = 0;
		const orig = model.call.bind(model);
		model.call = async (p, o) => {
			if (o.purpose === 'core' && last(p).includes('Твої три ідеї')) {
				await new Promise((r) => setTimeout(r, 20));
				namingDone = true;
			} else if (o.who.includes('review:') && !namingDone) reviewsBefore++;
			return orig(p, o);
		};
		await until(run, () => run.state.phase === 'pick_name');
		expect(reviewsBefore).toBe(2);
		const b = run.state.bundles!;
		expect(new Set(b.map((x) => x.idea)).size).toBe(3);
		expect(new Set(b.map((x) => x.name)).size).toBe(3);
		for (const x of b) expect(x.remarks).toMatchObject({ strategist: expect.any(String), designer: expect.any(String) });
		run.decide({ action: 'pick', index: 2 });
		expect(run.state.phase).toBe('pick_name');
		await until(run, () => run.state.phase === 'pick_logo');
		expect(run.state.elements).toMatchObject({ idea: { text: b[2].idea, details: [b[2].how] }, name: { text: b[2].name }, slogan: { text: b[2].slogan } });
		run.drop();
	});

	it('рецензія впала або крива — картки без неї, гра йде', async () => {
		const { run, model } = mk((_, o) => (o.who.includes('review:designer') ? { remarks: ['одна'] } : undefined));
		const orig = model.call.bind(model);
		model.call = async (p, o) => { if (o.who.includes('review:strategist')) throw new Error('503'); return orig(p, o); };
		await until(run, () => run.state.phase === 'pick_name');
		expect(run.state.bundles).toHaveLength(3);
		expect(run.state.bundles![0].remarks).toBeUndefined();
		run.drop();
	});

	it('«ще три» — інші ідеї, забраковані названо і копірайтеру, і в назвах', async () => {
		const { run, model } = mk();
		await until(run, () => run.state.phase === 'pick_name');
		const before = run.state.bundles!;
		run.decide({ action: 'more' });
		await until(run, () => run.state.phase === 'pick_name' && run.state.rerolls === 1);
		for (const x of run.state.bundles!) expect(before.map((y) => y.idea)).not.toContain(x.idea);
		const asks = model.requests.filter((r) => r.purpose === 'core' && r.who.endsWith('copywriter')).map((r) => last(r.params));
		expect(asks[2]).toContain(before[0].idea);
		expect(asks[3]).toContain(before[0].name);
		run.drop();
	});

	it('інсайт далі — від обраного позиціонування, старий ніде не лишається', async () => {
		const { run, model } = mk();
		await until(run, () => run.state.phase === 'pick_name', [2, 0, 0]);
		const option = run.state.posOptions![2];
		const idea = model.requests.find((r) => r.purpose === 'core' && r.who.endsWith('copywriter'))!;
		const said = JSON.stringify(idea.params.messages);
		expect(last(idea.params)).toContain(option.insight!);
		expect(said).not.toContain(run.state.posOptions![0].insight!);
		expect(run.state.strategy).toMatchObject({ insight: option.insight, direction: option.direction });
		run.drop();
	});
});

describe('правки калічать, але не стирають', () => {
	const DEMANDS = { ...turn(''), demands: [{ text: 'Слоган замініть на «Найкращі з 1998 року»', say: 'Найкращі!', kind: 'fear', again: 0 }, { text: 'Фон знака зробіть теплішим', say: 'Тепліше', kind: 'air', again: 0 }] };
	it('знімок «Принесли», штамп до/після і що саме зачепило', async () => {
		const { run } = mk((_, o) => (isClient(o) ? DEMANDS : undefined));
		await clientTurn(run, 1);
		const first = run.state.first!;
		run.decide({ action: 'retry', picks: [1, 0] });
		await until(run, () => run.state.phase === 'player_core');
		expect(run.state.stamp).toMatchObject({ round: 1, line: DEMANDS.demands[0].text, full: true, before: { slogan: first.slogan }, after: { slogan: 'Найкращі з 1998 року' } });
		expect(run.state.stamp!.before).toEqual(first);
		expect(run.state.verdicts[0].hit).toEqual(expect.arrayContaining(['slogan', 'logo']));
		expect(run.state.first).toEqual(first);
		run.drop();
	});

	it('знак, якого правка не стосується, не значиться переробленим', async () => {
		const { run } = mk((_, o) => (isClient(o) ? DEMANDS : undefined), NORMAL, inboxFor(1, 15)[0]);
		await clientTurn(run, 1);
		const logo = structuredClone(run.state.elements.logo);
		run.decide({ action: 'retry', picks: [0] });
		await until(run, () => run.state.phase === 'player_core');
		expect(run.state.changed).toEqual(['slogan']);
		expect(run.state.elements.logo).toEqual(logo);
		run.drop();
	});

	it('назву міняє лише правка про назву, і відкинута гравцем не повертається', async () => {
		const rename = async (demand: string, name: (r: Run) => string) => {
			let me: Run;
			const { run } = mk((_, o) => {
				if (isClient(o)) return { ...DEMANDS, demands: [{ ...DEMANDS.demands[0], text: demand }] };
				if (o.purpose === 'rework' && o.who.endsWith('copywriter')) { const e = me.state.elements; return { thought: '', changed: true, idea: e.idea!.text, how: e.idea!.details[0], name: name(me), slogan: 'Інший слоган', why: '' }; }
				return undefined;
			});
			me = run;
			await clientTurn(run, 1);
			const was = run.state.elements.name!.text;
			run.decide({ action: 'retry', picks: [0] });
			await until(run, () => run.state.phase === 'player_core');
			const now = run.state.elements.name!.text;
			run.drop();
			return { was, now };
		};
		const colour = await rename('Колір фону теплішим', () => 'Тепло');
		expect(colour.now).toBe(colour.was);
		const back = await rename('Назву замініть, незрозуміла', (r) => r.state.bundles![1].name);
		expect(back.now).toBe(back.was);
		expect((await rename('Назву замініть, незрозуміла', () => 'Тепло')).now).toBe('Тепло');
	});

	it('перше коло реклами завжди має класику, і вголос лунає лише те, що є у вимогах', async () => {
		const { run } = mk((p, o) => (isClient(o) && last(p).includes('Платформу ти вже') ? turn('aa', 'дрібниця') : undefined));
		await until(run, () => {
			if (run.state.phase === 'client_decision_core') run.decide(run.state.verdicts.at(-1)!.verdict === 'ok' ? { action: 'continue' } : { action: 'retry' });
			return run.state.phase === 'client_decision_content';
		});
		const v = run.state.verdicts.at(-1)!;
		expect(v.demands.join(' ')).toMatch(/САЙТ|QR|АКЦІЯ|телефон|зірочок|Instagram/);
		expect(v.demands).toHaveLength(3);
		run.drop();
	});
});

describe('стан ідеї й репутація', () => {
	const finish = async (run: Run, picks: (cringe: number[], n: number) => number[]) => {
		await until(run, () => {
			if (run.state.phase.startsWith('client_decision')) {
				const v = run.state.verdicts.at(-1)!;
				run.decide(v.verdict === 'ok' ? { action: 'continue' } : { action: 'retry', picks: picks(v.cringe ?? [], v.demands.length) });
			}
			return run.state.phase === 'done';
		});
		return run.state.result!;
	};
	const idea = (o: CallOptions) => o.purpose === 'client' && o.who.endsWith(':client');
	const FEARS = [{ text: 'Допишіть до ідеї слово «преміум»', say: 'Преміум!', kind: 'fear', again: 0 }, { text: 'Лого більше', say: 'Більше!', kind: 'air', again: 0 }];

	it('ідею не зачепили — жива, суддю не питали', async () => {
		const { run, model } = mk((_, o) => (idea(o) ? { ...turn(''), demands: FEARS } : undefined), FRESH);
		const r = await finish(run, () => [1]);
		expect(r).toMatchObject({ verdict: 'ok', ideaState: 'alive', repDelta: REP_BY_IDEA.alive });
		expect(r.killer).toBeUndefined();
		expect(model.requests.some((x) => x.who.endsWith('judge'))).toBe(false);
		expect(r.paid).toBe(run.state.brief.fee);
	});

	it.each([['altered', 'crippled'], ['gone', 'dead']] as const)('суддя каже %s — %s, гроші повні, убивця — справжня репліка', async (state, want) => {
		const { run, model } = mk((_, o) => (idea(o) ? { ...turn(''), demands: FEARS } : o.who.endsWith('judge') ? { state, line: 0 } : undefined));
		const r = await finish(run, (_, n) => [...Array(n).keys()]);
		expect(r).toMatchObject({ ideaState: want, repDelta: REP_BY_IDEA[want], killer: FEARS[0].text });
		expect(r.first?.idea).toBe(run.state.first!.idea);
		expect(r.paid).toBe(run.state.brief.fee);
		expect(model.requests.filter((x) => x.who.endsWith('judge'))).toHaveLength(1);
	});

	it('ідея слово в слово та сама — «нічого не лишилось» не буває, хоч би що сказав суддя', async () => {
		const { run } = mk((_, o) => (idea(o) ? { ...turn(''), demands: [{ text: 'Слоган замініть на «Найкращі з 1998 року»', say: 'Найкращі!', kind: 'fear', again: 0 }] } : o.who.endsWith('judge') ? { state: 'gone', line: 0 } : undefined), NORMAL, inboxFor(1, 15)[0]);
		const r = await finish(run, (_, n) => [...Array(n).keys()]);
		expect(run.state.elements.idea!.text).toBe(run.state.first!.idea);
		expect(r).toMatchObject({ ideaState: 'crippled', repDelta: REP_BY_IDEA.crippled });
	});

	it('убивцю шукаємо серед узятих правок, а не серед жартів з порога', async () => {
		const { run, model } = mk((_, o) => (idea(o) ? { ...turn(''), opening: 'Моя мама плакала.', demands: FEARS } : undefined));
		await finish(run, (_, n) => [...Array(n).keys()]);
		const ask = last(model.requests.find((x) => x.who.endsWith('judge'))!.params);
		expect(ask).toContain(FEARS[0].text);
		expect(ask).not.toContain('Моя мама плакала');
	});

	it('свій бриф: правка про колір знака — справа дизайнера, і колір саме той', async () => {
		const { run, model } = mk(undefined, NORMAL, { ...inboxFor(1, 40)[0], custom: true });
		await until(run, () => run.state.phase === 'client_core');
		const before = structuredClone(run.state.elements);
		run.decide({ action: 'feedback', notes: ['зробіть лого синім'] });
		await until(run, () => run.state.phase === 'player_core');
		expect(model.requests.filter((r) => r.purpose === 'rework').map((r) => r.who.split(':')[1])).toEqual(['designer']);
		expect(run.state.elements).toMatchObject({ idea: before.idea, name: before.name, slogan: before.slogan });
		expect(run.state.elements.logo!.text).toContain('синій');
		run.drop();
	});

	it('суддя впав — рахує код, бриф іде далі', async () => {
		const { run } = mk((_, o) => {
			if (o.who.endsWith('judge')) throw new Error('529');
			return idea(o) ? { ...turn(''), demands: FEARS } : undefined;
		});
		const r = await finish(run, (_, n) => [...Array(n).keys()]);
		expect(r).toMatchObject({ verdict: 'ok', ideaState: 'crippled', killer: FEARS[0].text });
	});

	it('кинув проєкт — мінус; свій бриф — свій рядок, без судді й вигляду команди', async () => {
		const a = mk();
		await clientTurn(a.run, 1);
		a.run.decide({ action: 'giveup' });
		await until(a.run, () => a.run.state.phase === 'done');
		expect(a.run.state.result).toMatchObject({ verdict: 'reject', repDelta: REP_GIVEUP });

		const own = { ...inboxFor(1, 40)[0], custom: true };
		const { run, model } = mk(undefined, NORMAL, own);
		await until(run, () => {
			if (run.state.phase === 'client_core' || run.state.phase === 'client_content') run.decide(run.state.verdicts.length ? { action: 'continue' } : { action: 'feedback', notes: ['більше гумору'] });
			return run.state.phase === 'done';
		});
		expect(run.state.result).toMatchObject({ verdict: 'ok', repDelta: REP_OWN });
		expect(run.state.result!.ideaState).toBeUndefined();
		expect(run.state.stamp).toMatchObject({ round: 1, line: 'більше гумору', full: true });
		expect(run.state.verdicts[0].vibe).toBeUndefined();
		expect(model.requests.some((x) => x.who.endsWith('judge'))).toBe(false);
	});
});

describe('демо', () => {
	it('фейк клієнта каже про вигляд команди через раз: решту бере набір', () => {
		const ask = (round: number) => (fake.client({ stage: 'core', round, last: false, gender: 'm', name: 'Без понтів', idea: 'Дошка сорому: щотижня', slogan: 'x', seed: `s:core:${round}`, mix: { empty: 1, dumb: 1, serious: 1 }, asked: [], back: [], vibe: { vibe: 'normal', need: 2, n: 3 } }) as { vibe_line: string }).vibe_line;
		expect([ask(1), ask(2)].filter(Boolean)).toHaveLength(1);
	});

	it.each(['d1', 'd2', 'd3', 'd4', 'd5', 'd6'])('бриф %s: правки за бриф не повторюються, предмет ідеї лишається', async (id) => {
		const { run } = mk(undefined, NORMAL, inboxFor(1, 40)[id.charCodeAt(1) % 3], id);
		await until(run, () => {
			if (run.state.phase.startsWith('client_decision')) run.decide(run.state.verdicts.at(-1)!.verdict === 'ok' ? { action: 'continue' } : { action: 'retry' });
			return run.state.phase === 'done';
		});
		const demands = run.state.verdicts.flatMap((v) => v.demands);
		expect(new Set(demands).size).toBe(demands.length);
		const object = run.state.first!.idea.split(':')[0].split(' ').at(-1)!.toLowerCase();
		expect(run.state.elements.idea!.text.toLowerCase()).toContain(object.slice(0, 5));
	});
});
