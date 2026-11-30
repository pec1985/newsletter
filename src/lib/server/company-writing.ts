export function companyWritingInstructions(config: Record<string, string>) {
	return `Always follow these company writing instructions:
Company: ${config.companyName || ''}
Description: ${config.companyContext || ''}
Tone of voice: ${config.companyTone || ''}
Audience: ${config.companyAudience || ''}
Writing rules: ${config.companyRules || ''}
Terminology: ${config.companyTerminology || ''}`;
}
