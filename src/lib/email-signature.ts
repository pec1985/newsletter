export function appendSignature(body: string, signature?: string) {
	return signature ? body + '\n\n' + signature.replaceAll('\\n', '\n') : body;
}
