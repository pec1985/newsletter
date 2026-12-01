export async function readDraftResponse(response: Response) {
	const draft = await response.json().catch(() => {
		console.warn('[compose-draft] Could not read JSON response', {
			status: response.status,
			contentType: response.headers.get('content-type'),
			redirected: response.redirected
		});
		return null;
	});
	if (!response.ok) {
		if (typeof draft?.message === 'string' && draft.message) throw new Error(draft.message);
		if (response.status === 504)
			throw new Error('The writing assistant timed out. Please try again.');
		throw new Error(`The writing assistant request failed (HTTP ${response.status}).`);
	}
	if (
		typeof draft?.subject !== 'string' ||
		typeof draft.body !== 'string' ||
		typeof draft.message !== 'string'
	)
		throw new Error('The writing assistant returned an unreadable draft. Please try again.');
	return draft;
}
