import { fail, redirect } from '@sveltejs/kit';
import { LOCKED, OWNER_COOKIE, OWNER_DAYS, addressOf, checkOwnerKey, forgetMisses, locked, noteMiss, ownerKey, ownerToken } from '$lib/server/auth';
import { log } from '$lib/server/log';

export function load({ locals }) {
	return { ready: !!ownerKey(), owner: locals.owner };
}

export const actions = {
	enter: async (event) => {
		const { request, cookies, url } = event;
		if (!ownerKey()) return fail(403, { error: '' });
		const who = `owner:${addressOf(event)}`;
		if (locked(who)) return fail(429, { error: LOCKED });
		const form = await request.formData();
		// Ще раз, уже без очікувань до самого noteMiss: пачка одночасних спроб інакше пройшла б повз лічильник.
		if (locked(who)) return fail(429, { error: LOCKED });
		if (!checkOwnerKey(String(form.get('key') ?? ''))) {
			noteMiss(who);
			log('warn', 'owner_wrong_key');
			return fail(401, { error: 'Не той ключ.' });
		}
		forgetMisses(who);
		log('info', 'owner_enter');
		cookies.set(OWNER_COOKIE, ownerToken(), { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 60 * 60 * 24 * OWNER_DAYS });
		redirect(303, '/owner');
	},
	leave: ({ cookies }) => {
		cookies.delete(OWNER_COOKIE, { path: '/' });
		redirect(303, '/owner');
	}
};
