import { afterEach, beforeEach, expect, test } from 'bun:test';
import { challenge, oauthConfig, requestedScope } from '../src/lib/server/mcp-oauth';

const settings = ['APP_ORIGIN', 'MCP_OAUTH_REDIRECT_URI', 'MCP_OAUTH_CLIENT_SECRET'] as const;
const previous = new Map<string, string | undefined>();
beforeEach(() => {
	for (const key of settings) previous.set(key, process.env[key]);
	process.env.APP_ORIGIN = 'https://newsletter.example';
	process.env.MCP_OAUTH_REDIRECT_URI = 'http://127.0.0.1:8000/callback';
	delete process.env.MCP_OAUTH_CLIENT_SECRET;
});
afterEach(() => {
	for (const [key, value] of previous) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

test('MCP tokens bind to the configured public resource', () => {
	expect(oauthConfig()?.resource).toBe('https://newsletter.example/mcp');
	expect(oauthConfig()?.callback).toBe('http://127.0.0.1:8000/callback');
});

test('OAuth requires a registered callback and a secure issuer', () => {
	delete process.env.MCP_OAUTH_REDIRECT_URI;
	expect(oauthConfig()).toBeNull();
	process.env.MCP_OAUTH_REDIRECT_URI = 'https://deployment.example/callback';
	expect(oauthConfig('https://client.example/custom')?.callback).toBe(
		'https://client.example/custom'
	);
	process.env.MCP_OAUTH_REDIRECT_URI = 'https://client.example/callback';
	process.env.APP_ORIGIN = 'http://newsletter.example';
	expect(oauthConfig).toThrow();
});

test('PKCE matches the RFC 7636 S256 example', () => {
	expect(challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
		'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
	);
});

test('MCP consent preserves explicitly requested permissions and rejects unknown scopes', () => {
	expect(requestedScope(null)).toBe('drafts:write emails:read');
	expect(requestedScope('emails:read')).toBe('emails:read');
	expect(requestedScope('drafts:write')).toBe('drafts:write');
	expect(requestedScope('emails:read drafts:write')).toBe('drafts:write emails:read');
	expect(requestedScope('emails:read emails:send')).toBeNull();
	expect(requestedScope('')).toBeNull();
});
