import { json } from '@sveltejs/kit';
import { draftWithKnowledge } from '#lib/server/drafting-agent.js';
import { settings } from '#lib/server/settings.js';
import type { RequestHandler } from './$types';

type ConversationMessage = { role: 'user' | 'assistant'; content: string };

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user)
		return json({ message: 'Sign in to use the writing assistant.' }, { status: 401 });

	const input = await request.json().catch(() => null);
	if (
		!input ||
		typeof input.subject !== 'string' ||
		typeof input.body !== 'string' ||
		!Array.isArray(input.messages) ||
		input.messages.length < 1 ||
		input.messages.length > 40 ||
		input.messages.some(
			(message: unknown) =>
				!message ||
				typeof message !== 'object' ||
				!['user', 'assistant'].includes((message as ConversationMessage).role) ||
				typeof (message as ConversationMessage).content !== 'string' ||
				(message as ConversationMessage).content.length > 10000
		) ||
		input.messages.at(-1)?.role !== 'user' ||
		input.subject.length > 500 ||
		input.body.length > 50000
	)
		return json(
			{ message: 'Check your draft and assistant message, then try again.' },
			{ status: 400 }
		);

	try {
		const config = await settings(true);
		const result = await draftWithKnowledge(
			{ id: null, subject: input.subject, body: input.body },
			input.messages as ConversationMessage[],
			config
		);
		return json({
			subject: result.subject,
			body: result.body,
			message:
				result.message ||
				'I’ve updated your draft. Take a look and tell me what you’d like to change.',
			sources: result.sources
		});
	} catch (cause) {
		return json(
			{ message: cause instanceof Error ? cause.message : 'Could not draft this email.' },
			{ status: 502 }
		);
	}
};
