import { expect, test } from 'bun:test';
import { readDraftResponse } from '../src/lib/draft-response';

test('reads the draft and its knowledge sources', async () => {
	const draft = { subject: 'Hello', body: 'Welcome!', message: 'Draft ready.', sources: [] };
	expect(await readDraftResponse(Response.json(draft))).toEqual(draft);
});

test('preserves the error reported by the draft endpoint', async () => {
	const response = Response.json({ message: 'Sign in to use the assistant.' }, { status: 401 });
	await expect(readDraftResponse(response)).rejects.toThrow('Sign in to use the assistant.');
});

test('reports an HTML gateway timeout', async () => {
	const response = new Response('<html><h1>Gateway Timeout</h1></html>', { status: 504 });
	await expect(readDraftResponse(response)).rejects.toThrow('timed out');
});

test('rejects HTML and incomplete successful responses before applying the draft', async () => {
	for (const response of [new Response('<html>'), Response.json({ subject: 'Partial' })])
		await expect(readDraftResponse(response)).rejects.toThrow('unreadable draft');
});
