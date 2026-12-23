import { fail, redirect } from '@sveltejs/kit';
import { COOKIE, LOCKED, addressOf, authEnabled, checkPassword, forgetMisses, locked, noteMiss, token } from '$lib/server/auth';

export function load() {
	if (!authEnabled()) redirect(303, '/');
}

export const actions = {
	default: async (event) => {
		const { request, cookies, url } = event;
		const who = `login:${addressOf(event)}`;
		if (locked(who)) return fail(429, { error: LOCKED });
		const form = await request.formData();
		// Ще раз, уже без очікувань до самого noteMiss: пачка одночасних спроб інакше пройшла б повз лічильник.
		if (locked(who)) return fail(429, { error: LOCKED });
		if (!checkPassword(String(form.get('password') ?? ''))) {
			noteMiss(who);
			return fail(401, { error: 'Не той пароль.' });
		}
		forgetMisses(who);
		cookies.set(COOKIE, token(), { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 60 * 60 * 24 * 30 });
		redirect(303, '/');
	}
};
