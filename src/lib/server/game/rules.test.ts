import { describe, expect, it } from 'vitest';
import type { ClientVerdict, CoreCard } from '$lib/types';
import { needOf } from '$lib/picks';
import { clientCard, systemFor } from './characters';
import { DEMO } from './demo';
import { guessKiller, guessState, nameAllowed } from './idea';
import { fitMix, mixSize, mixText, normClient, normIdeas, normJudge, normNaming, normPositioning, prompt, spoken, vibeText, type ClientAsk, type Pos } from './steps';
import { countWord, numbersFit, partingLine, vibeLine } from './vibe';

const POS: Pos = { positioning: 'Для своїх', role: 'сусід', enemy: 'нудьга' };
const card = (p: Partial<CoreCard> = {}): CoreCard => ({ positioning: 'Для своїх', idea: 'Дошка сорому: вішаємо найгірший відгук у рамку', how: 'Біля входу висить відгук', name: 'Без понтів', slogan: 'Лаяли? Виправили', ...p }) as CoreCard;

describe('слова клієнта про команду', () => {
	for (const vibe of ['fresh', 'normal', 'tired'] as const)
		it.each([1, 2, 3, 4, 5])(`${vibe}, n = %i: число в репліці збігається з порахованим, без дужок і чужого роду`, (n) => {
			for (const cringe of [0, 1, n]) for (const g of ['m', 'f'] as const) for (let i = 0; i < 40; i++) {
				const need = needOf(n, vibe, cringe);
				const line = vibeLine(vibe, need, n, g, `s${i}`);
				expect(line).not.toMatch(/[{}|]/);
				expect(numbersFit(line, need, n) || need === 0).toBe(true);
				if (need > 0 && need < n && vibe !== 'tired') expect(line.toLowerCase()).toContain(countWord(need));
				if (g === 'f') expect(line).not.toMatch(/сказав|назвав|спокійний|пішов|певен/);
				else expect(line).not.toMatch(/сказала|назвала|спокійна|пішла|певна/);
			}
		});

	it('число, якого не рахували, ловиться і словом, і цифрою', () => {
		expect(numbersFit('Візьміть хоч дві.', 2, 5)).toBe(true);
		expect(numbersFit('Візьміть хоч чотири.', 2, 5)).toBe(false);
		expect(numbersFit('Візьміть 4.', 2, 5)).toBe(false);
		expect(numbersFit('Вдвічі веселіші, ніж учора.', 2, 5)).toBe(true);
	});

	it('на порозі говорить у своєму роді', () => {
		for (let i = 0; i < 20; i++) for (const heard of [true, false]) expect(partingLine(heard, 'f', `p${i}`)).not.toMatch(/добрий|записав|казав|[{}|]/);
	});

	it('промпт описує вигляд людей і точне число, а не якість роботи', () => {
		expect(vibeText('fresh', 2, 5, 'm')).toMatch(/усміхаються[\s\S]*2 з 5[\s\S]*«дві»/);
		expect(vibeText('tired', 3, 3, 'm')).toMatch(/позіхають[\s\S]*обовʼязкові всі 3/);
		expect(vibeText('fresh', 0, 1, 'm')).toContain('лишити все як є');
		for (const v of ['fresh', 'normal', 'tired'] as const) expect(vibeText(v, 1, 2, 'f')).toContain('а не про роботу');
	});

	it('втома міняє лише тон думки: картка сонного й бадьорого вимагає однаково сильної роботи', () => {
		const tired = systemFor('copywriter', 95, 5), fresh = systemFor('copywriter', 0, 95);
		for (const s of [tired, fresh]) expect(s).not.toMatch(/без жодної ініціативи|на крок сміливіше|рівно завдання/);
	});
});

describe('правки, що повертаються', () => {
	const back = [{ text: 'золота рамка', kind: 'fear' }, { text: 'лого більше', kind: 'air' }];
	it('разом із новими не більше семи, і зайвою стає дрібниця, а не страх', () => {
		const m = fitMix({ empty: 3, dumb: 1, serious: 2 }, 3);
		expect(mixSize(m) + 3).toBe(7);
		expect(m).toMatchObject({ empty: 1, dumb: 1, serious: 2 });
	});
	it('у завданні — окремим списком «зліше», кількість спільна', () => {
		const t = mixText({ empty: 1, dumb: 0, serious: 1 }, undefined, 'core', back, 'f');
		expect(t).toMatch(/рівно 4 вимоги/);
		expect(t).toMatch(/просила, тебе не почули. Повтори кожну зліше[\s\S]*1\. золота рамка \(fear\)\n2\. лого більше \(air\)/);
	});
	it('модель забула повторити — правка однаково перша, а тип її не міняється', () => {
		const c = normClient({ opening: 'Ну.', reaction: 'Х', mood: 40, demands: [{ text: 'ЛОГО БІЛЬШЕ', say: 'Лого!', kind: 'fear', again: 2 }, { text: 'нова', say: 'Нова!', kind: 'air', again: 0 }] }, 'core', false, { back });
		expect(c.demands).toEqual(['золота рамка', 'ЛОГО БІЛЬШЕ', 'нова']);
		expect(c.kinds).toEqual(['fear', 'air', 'air']);
		expect(c.cringe).toEqual([0]);
	});
});

describe('вголос — лише те, що є у вимогах', () => {
	it('повторену вимогу показуємо раз: і поряд з відкинутою, і поміж нових', () => {
		const d = (text: string, again = 0) => ({ text, say: text, kind: 'air', again });
		const c = normClient({ opening: '', reaction: 'Х', mood: 40, demands: [d('Знаку руху', 1), d('знаку руху '), d('Більше неба'), d('Більше неба')] }, 'core', false, { back: [{ text: 'Знаку руху', kind: 'air' }] });
		expect(c.demands).toEqual(['Знаку руху', 'Більше неба']);
	});

	it('перша репліка без прохань, далі вимоги його словами, остання — про команду', () => {
		const c = normClient({ opening: 'Додайте моє фото!', reaction: 'Х', mood: 40, demands: [1, 2, 3, 4].map((i) => ({ text: `п${i}`, say: `кажу ${i}`, kind: 'air', again: 0 })) }, 'core', false);
		expect(c.opening).toBe('');
		expect(spoken(c, 'Сонні мухи.')).toEqual(['кажу 1', 'кажу 2', 'кажу 3', 'Сонні мухи.']);
	});
	it('класика є завжди: в повному колі вона замінює дрібницю, а не страх', () => {
		const seven = [...'aaaffff'].map((k, i) => ({ text: `п${i}`, say: 'с', kind: k === 'a' ? 'air' : 'fear', again: 0 }));
		const c = normClient({ opening: '', reaction: 'Х', mood: 40, demands: seven }, 'content', false, { classic: 's' });
		expect(c.demands).toHaveLength(7);
		expect(c.demands[2]).toMatch(/САЙТ|QR|АКЦІЯ|телефон|зірочок|Instagram/i);
		const own = normClient({ opening: '', reaction: 'Х', mood: 40, demands: [{ text: 'номер телефону', say: 'с', kind: 'fear', again: 0 }] }, 'content', false, { classic: 's' });
		expect(own.demands).toEqual(['номер телефону']);
	});
	it('останнє коло: завжди згода, без правок', () => {
		expect(normClient({ lines: ['Беру.'], reaction: 'Х', mood: 10 }, 'core', true)).toMatchObject({ verdict: 'ok', demands: [], lines: ['Беру.'], mood: 85 });
	});
});

describe('промпти', () => {
	it('переробка під клієнта: предмет лишається, на нього чіпляють клієнтове; старого правила нема', () => {
		const texts = [
			prompt.reposition('клієнт', ['х'], POS),
			prompt.rename('клієнт', ['х'], POS, false, 'Свої', 'Поруч', 'Книжка скарг', 'Лежить біля каси', ['Чужі']),
			prompt.recontent('instagram', 'клієнт', ['х'], { id: 'instagram', text: 'т', details: [], reworks: 0 })
		];
		for (const t of texts) {
			expect(t).toContain('Предмет ідеї лишається на місці');
			expect(t).not.toMatch(/безпечні слова|прибирай те, чого бояться/);
		}
		expect(texts[1]).toContain('«Чужі»');
		// керівник калічити не просить
		expect(prompt.rename('керівник агенції', ['х'], POS, false, 'Свої', 'Поруч')).not.toContain('Предмет ідеї лишається на місці');
	});
	it('клієнтові й судді не кажуть слів, що видають правила гри', () => {
		const c = clientCard({ name: 'Ігор', gender: 'm', business: 'двері', archetype: 'х', voice: '' } as never, 'бриф');
		expect(c).not.toMatch(/rework|reject|verdict/);
		const j = prompt.judge(card(), card({ slogan: 'Найкращі' }), ['перша', 'друга']);
		expect(j).toMatch(/0\. перша\n1\. друга/);
		expect(j).not.toMatch(/репутац|гроші/);
	});
	it('минулого разу нічого не міняли — клієнтові не кажуть, що робота після правок', () => {
		const ask: ClientAsk = { items: [], stage: 'core', round: 2, last: false, gender: 'f' };
		expect(prompt.client({ ...ask, kept: true })).toContain('дозволила нічого не міняти');
		expect(prompt.client({ ...ask, kept: true })).not.toContain('після твоїх правок');
		expect(prompt.client(ask)).toContain('після твоїх правок');
	});
});

describe('відповіді команди', () => {
	it('менше трьох ідей — добираємо з чернеток, але не ту саму; не вийшло — помилка кроку', () => {
		const ideas = [{ idea: 'Дошка сорому', how: 'х', why: '' }, { idea: 'Стілець для чекання', how: 'х', why: '' }];
		expect(normIdeas({ ideas, variants: ['дошка ганьби', 'банка за слова'] }).ideas.map((x) => x.idea)).toEqual(['Дошка сорому', 'Стілець для чекання', 'банка за слова']);
		expect(() => normIdeas({ ideas, variants: [] })).toThrow();
	});
	it('пари назв тримаються порядку ідей: дірка посередині — помилка, а не зсув', () => {
		const o = (name: string) => ({ name, slogan: 'с', why: '' });
		expect(normNaming({ options: [o('А'), o('Б'), o('В')] }).options.map((x) => x.name)).toEqual(['А', 'Б', 'В']);
		expect(() => normNaming({ options: [o('А'), o(''), o('В')] })).toThrow();
	});
	it('позиціонування несуть свій інсайт', () => {
		const o = (i: number) => ({ text: `Текст ${i}`, role: 'р', enemy: 'в', insight: `інсайт ${i}`, direction: `напрям ${i}`, why: '' });
		expect(normPositioning({ options: [o(1), o(2), o(3)] }).options[1]).toMatchObject({ insight: 'інсайт 2', direction: 'напрям 2' });
	});
	it('суддя: номер поза списком — без убивці, невідомий стан — помилка', () => {
		expect(normJudge({ state: 'altered', line: 9 }, ['а'])).toEqual({ state: 'crippled', killer: undefined });
		expect(() => normJudge({ state: 'хтозна', line: 0 }, ['а'])).toThrow();
	});
});

describe('стан ідеї без судді', () => {
	it('без змін — жива, предмет упізнається — покалічена, інше — мертва', () => {
		expect(guessState(card(), card())).toBe('alive');
		expect(guessState(card(), card({ slogan: 'Найкращі' }))).toBe('crippled');
		expect(guessState(card(), card({ idea: 'Дошка пошани: вішаємо найгірший відгук у золоту рамку' }))).toBe('crippled');
		expect(guessState(card(), card({ idea: 'Знижки для всіх', how: 'Телефонуйте зараз' }))).toBe('dead');
	});
	it('убивця: перша взята зі страху там, де змінилась ідея; далі назва й слоган; далі перша взята', () => {
		const v = (round: number, hit: ClientVerdict['hit'], picked: number[]): ClientVerdict => ({ stage: 'core', round, reaction: '', lines: [], demands: [`${round}а`, `${round}б`, `${round}в`], kinds: ['air', 'fear', 'fear'], verdict: 'rework', mood: 50, picked, hit });
		expect(guessKiller([v(1, ['slogan'], [2]), v(2, ['idea'], [2, 1])])).toBe('2б');
		expect(guessKiller([v(1, ['slogan'], [2, 0]), v(2, ['logo'], [1])])).toBe('1в');
		expect(guessKiller([v(1, ['logo'], [2, 0])])).toBe('1а');
		expect(guessKiller([])).toBeUndefined();
	});
	it('назва: про шрифт у назві — не привід, керівник може назвати свою', () => {
		expect(nameAllowed('Тепло', 'Свої', ['Шрифт у назві зробіть нормальний'], [], true)).toBe(false);
		expect(nameAllowed('Тепло', 'Свої', ['Хай люди бачать, що ми свої'], [], true)).toBe(false);
		expect(nameAllowed('Тепло', 'Свої', ['Назва незрозуміла'], ['Тепло'], true)).toBe(false);
		expect(nameAllowed('Тепло', 'Свої', ['Назва хай буде «Тепло»'], ['тепло'], false)).toBe(true);
	});
});

describe('матеріал демо', () => {
	it('девʼять різних ідей; слово, якого злякаються, є в самій ідеї; назви й слогани короткі', () => {
		expect(new Set(DEMO.map((d) => d.name)).size).toBe(9);
		expect(new Set(DEMO.map((d) => d.idea.split(' ')[0])).size).toBeGreaterThanOrEqual(8);
		for (const d of DEMO) {
			expect(d.idea).toContain(d.scary);
			expect(d.name.split(' ').length).toBeLessThanOrEqual(3);
			expect(d.threads.posts).toHaveLength(3);
			expect(d.reels).toHaveLength(3);
			expect(d.video.scenes).toHaveLength(4);
		}
	});
});
