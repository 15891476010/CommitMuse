import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const output = vscode.window.createOutputChannel('CommitMuse');
let extensionRootPath = '';

type RequestFormat = 'simple' | 'openaiCompatible';
type RunMode = 'preview' | 'fillScmInput';
type OutputLanguage = 'zh-CN' | 'en' | 'zh-TW';

interface CommitRuleOption {
	label: string;
	value: string;
	description: string;
}

interface CommitMuseConfiguration {
	apiEndpoint: string;
	apiKey: string;
	model: string;
	requestFormat: RequestFormat;
	useDefaultPrompt: boolean;
	outputLanguage: OutputLanguage;
	commitRuleSource: string;
	customPrompt: string;
	enableStreaming: boolean;
	maxDiffBytes: number;
	includeStaged: boolean;
	includeUnstaged: boolean;
}

interface SimpleAiResponse {
	summary?: string;
	message?: string;
	text?: string;
	result?: string;
	content?: string;
	choices?: Array<{
		message?: {
			content?: string;
		};
		text?: string;
	}>;
}

interface GitChanges {
	status: string;
	stagedDiff: string;
	unstagedDiff: string;
}

interface GitExtension {
	getAPI(version: 1): GitApi;
}

interface GitApi {
	repositories: GitRepository[];
}

interface GitRepository {
	rootUri: vscode.Uri;
	inputBox: {
		value: string;
	};
}

export function activate(context: vscode.ExtensionContext) {
	extensionRootPath = context.extensionUri.fsPath;
	const settingsProvider = new CommitMuseSettingsProvider(context.extensionUri);

	context.subscriptions.push(
		output,
		vscode.window.registerWebviewViewProvider('commitmuse.settingsView', settingsProvider),
		vscode.commands.registerCommand('commitmuse.generateCommitMessage', async () => {
			await runWithVisibleErrors(() => runCommitMuse('preview'));
		}),
		vscode.commands.registerCommand('commitmuse.generateCommitMessageToScmInput', async () => {
			await runWithVisibleErrors(() => runCommitMuse('fillScmInput'));
		}),
		vscode.commands.registerCommand('commitmuse.openSettings', async () => {
			await vscode.commands.executeCommand('workbench.view.extension.commitmuse');
		}),
		vscode.commands.registerCommand('commitmuse.testEndpoint', async () => {
			await runWithVisibleErrors(testEndpoint);
		}),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration('commitmuse')) {
				settingsProvider.refresh();
			}
		})
	);
}

export function deactivate() {}

class CommitMuseSettingsProvider implements vscode.WebviewViewProvider {
	private view?: vscode.WebviewView;

	constructor(private readonly extensionUri: vscode.Uri) {}

	resolveWebviewView(webviewView: vscode.WebviewView) {
		this.view = webviewView;
		webviewView.webview.options = {
			enableScripts: true,
			localResourceRoots: [this.extensionUri],
		};
		webviewView.webview.html = this.getHtml(webviewView.webview);
		webviewView.webview.onDidReceiveMessage((message: { command?: string; payload?: Partial<CommitMuseConfiguration> }) => {
			void this.handleMessage(message);
		});
	}

	refresh() {
		if (this.view) {
			this.view.webview.html = this.getHtml(this.view.webview);
		}
	}

	private async handleMessage(message: { command?: string; payload?: Partial<CommitMuseConfiguration> }) {
		switch (message.command) {
			case 'save':
				await updateConfiguration(message.payload ?? {});
				vscode.window.showInformationMessage('CommitMuse settings saved.');
				this.refresh();
				break;
			case 'generate':
				await runWithVisibleErrors(() => runCommitMuse('fillScmInput'));
				break;
			case 'preview':
				await runWithVisibleErrors(() => runCommitMuse('preview'));
				break;
			case 'test':
				await runWithVisibleErrors(testEndpoint);
				break;
			case 'openSettings':
				await vscode.commands.executeCommand('workbench.action.openSettings', 'commitmuse');
				break;
			default:
				break;
		}
	}

	private getHtml(webview: vscode.Webview) {
		const nonce = getNonce();
		const config = getConfiguration();
		const commitRuleOptions = getCommitRuleOptions();
		const endpoint = escapeHtml(config.apiEndpoint);
		const apiKey = escapeHtml(config.apiKey);
		const model = escapeHtml(config.model);
		const customPrompt = escapeHtml(config.customPrompt);
		const maxDiffBytes = String(config.maxDiffBytes);
		const useDefaultPrompt = config.useDefaultPrompt ? 'checked' : '';
		const enableStreaming = config.enableStreaming ? 'checked' : '';
		const includeStaged = config.includeStaged ? 'checked' : '';
		const includeUnstaged = config.includeUnstaged ? 'checked' : '';
		const requestFormatDropdown = buildDropdownHtml('requestFormat', [
			{ label: '简单格式：{ prompt, model }', value: 'simple', description: '直接请求你填写的接口地址。' },
			{ label: 'OpenAI 兼容格式', value: 'openaiCompatible', description: '自动使用 chat completions 请求结构。' },
		], config.requestFormat);
		const outputLanguageDropdown = buildDropdownHtml('outputLanguage', [
			{ label: '简体中文（默认）', value: 'zh-CN', description: '输出简体中文。' },
			{ label: 'English', value: 'en', description: 'Output English.' },
			{ label: '繁體中文', value: 'zh-TW', description: '輸出繁體中文。' },
		], config.outputLanguage);
		const commitRuleDropdown = buildDropdownHtml('commitRuleSource', commitRuleOptions, config.commitRuleSource);

		return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
	<style>
		:root {
			--cm-radius: 6px;
		}
		body {
			padding: 0;
			margin: 0;
			color: var(--vscode-foreground);
			background: var(--vscode-sideBar-background);
			font-family: var(--vscode-font-family);
			font-size: var(--vscode-font-size);
		}
		.wrap {
			padding: 14px 12px 18px;
		}
		.header {
			margin-bottom: 14px;
			padding-bottom: 12px;
			border-bottom: 1px solid var(--vscode-sideBarSectionHeader-border, var(--vscode-panel-border));
		}
		.title {
			margin: 0 0 4px;
			font-size: 15px;
			font-weight: 700;
			line-height: 1.4;
		}
		.subtitle {
			margin: 0;
			color: var(--vscode-descriptionForeground);
			font-size: 12px;
			line-height: 1.5;
		}
		.section {
			margin-bottom: 14px;
			padding: 12px;
			border: 1px solid var(--vscode-panel-border);
			border-radius: var(--cm-radius);
			background: var(--vscode-editor-background);
		}
		.section-title {
			margin: 0 0 10px;
			color: var(--vscode-sideBarTitle-foreground, var(--vscode-foreground));
			font-size: 12px;
			font-weight: 700;
			letter-spacing: 0;
		}
		.field {
			margin-bottom: 10px;
		}
		.field:last-child {
			margin-bottom: 0;
		}
		label {
			display: block;
			margin-bottom: 5px;
			font-weight: 600;
			line-height: 1.4;
		}
		input, textarea {
			box-sizing: border-box;
			width: 100%;
			min-height: 30px;
			padding: 5px 8px;
			border: 1px solid var(--vscode-input-border);
			border-radius: 3px;
			color: var(--vscode-input-foreground);
			background: var(--vscode-input-background);
			outline: none;
		}
		textarea {
			min-height: 122px;
			resize: vertical;
			line-height: 1.5;
			font-family: var(--vscode-editor-font-family, var(--vscode-font-family));
		}
		input:focus, textarea:focus {
			border-color: var(--vscode-focusBorder);
		}
		.combo {
			position: relative;
		}
		.combo-trigger {
			display: flex;
			align-items: center;
			justify-content: space-between;
			width: 100%;
			min-height: 32px;
			margin: 0;
			padding: 5px 8px;
			border: 1px solid var(--vscode-input-border);
			border-radius: 3px;
			color: var(--vscode-input-foreground);
			background: var(--vscode-input-background);
			font-weight: 500;
			text-align: left;
		}
		.combo-trigger:hover {
			background: var(--vscode-input-background);
			border-color: var(--vscode-focusBorder);
		}
		.combo-arrow {
			margin-left: 8px;
			color: var(--vscode-descriptionForeground);
			transition: transform 140ms ease;
		}
		.combo.open .combo-arrow {
			transform: rotate(180deg);
		}
		.combo-menu {
			position: absolute;
			z-index: 20;
			top: calc(100% + 4px);
			left: 0;
			right: 0;
			max-height: 220px;
			overflow: auto;
			padding: 4px;
			border: 1px solid var(--vscode-dropdown-border, var(--vscode-panel-border));
			border-radius: 5px;
			background: var(--vscode-dropdown-background, var(--vscode-editor-background));
			box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
			pointer-events: none;
			transition: opacity 120ms ease, transform 120ms ease;
		}
		.combo.open .combo-menu {
			opacity: 1;
			transform: translateY(0) scale(1);
			pointer-events: auto;
		}
		.combo-option {
			width: 100%;
			margin: 0;
			padding: 7px 8px;
			border-radius: 3px;
			color: var(--vscode-dropdown-foreground, var(--vscode-foreground));
			background: transparent;
			font-weight: 500;
			text-align: left;
		}
		.combo-option:hover {
			background: var(--vscode-list-hoverBackground);
		}
		.combo-option.active {
			background: var(--vscode-list-activeSelectionBackground);
			color: var(--vscode-list-activeSelectionForeground);
		}
		.combo-option-description {
			margin-top: 2px;
			color: var(--vscode-descriptionForeground);
			font-size: 11px;
			font-weight: 400;
			line-height: 1.35;
		}
		input[type="checkbox"] {
			width: auto;
			margin-right: 6px;
			vertical-align: middle;
		}
		button {
			width: 100%;
			min-height: 31px;
			margin-top: 8px;
			padding: 6px 10px;
			border: 0;
			border-radius: 3px;
			color: var(--vscode-button-foreground);
			background: var(--vscode-button-background);
			cursor: pointer;
			font-weight: 600;
			text-align: center;
		}
		button:hover {
			background: var(--vscode-button-hoverBackground);
		}
		button.secondary {
			color: var(--vscode-button-secondaryForeground);
			background: var(--vscode-button-secondaryBackground);
		}
		button.secondary:hover {
			background: var(--vscode-button-secondaryHoverBackground);
		}
		.check {
			display: flex;
			align-items: center;
			margin-bottom: 8px;
			font-weight: 500;
		}
		.check:last-child {
			margin-bottom: 0;
		}
		.hint {
			margin-top: 4px;
			color: var(--vscode-descriptionForeground);
			font-size: 12px;
			line-height: 1.4;
		}
		.badge {
			display: inline-block;
			margin-left: 6px;
			padding: 1px 5px;
			border-radius: 999px;
			color: var(--vscode-badge-foreground);
			background: var(--vscode-badge-background);
			font-size: 11px;
			font-weight: 600;
		}
	</style>
</head>
<body>
	<div class="wrap">
		<header class="header">
			<h1 class="title">CommitMuse</h1>
			<p class="subtitle">&#26681;&#25454;&#24403;&#21069; Git &#20462;&#25913;&#21644;&#25552;&#20132;&#35268;&#33539;&#65292;&#29983;&#25104;&#21487;&#30452;&#25509;&#20351;&#29992;&#30340;&#25552;&#20132;&#20449;&#24687;&#12290;</p>
		</header>

		<section class="section">
			<h2 class="section-title">AI &#25509;&#21475;&#37197;&#32622; <span class="badge">&#24517;&#22635;</span></h2>
			<div class="field">
				<label for="apiEndpoint">AI &#25509;&#21475;&#22320;&#22336;</label>
				<input id="apiEndpoint" value="${endpoint}" placeholder="https://api.example.com/v1">
				<div class="hint">&#31616;&#21333;&#26684;&#24335;&#20250;&#30452;&#25509;&#35831;&#27714;&#35813;&#22320;&#22336;&#65307;OpenAI &#20860;&#23481;&#26684;&#24335;&#21487;&#22635; /v1&#65292;&#25554;&#20214;&#20250;&#33258;&#21160;&#35831;&#27714; /v1/chat/completions&#12290;</div>
			</div>
			<div class="field">
				<label for="apiKey">API Key</label>
				<input id="apiKey" value="${apiKey}" type="password" placeholder="&#21487;&#36873;&#65292;&#20316;&#20026; Bearer Token &#21457;&#36865;">
			</div>
			<div class="field">
				<label for="model">&#27169;&#22411;&#21517;&#31216;</label>
				<input id="model" value="${model}" placeholder="&#21487;&#36873;&#65292;&#20363;&#22914; gpt-4o-mini">
			</div>
			<div class="field">
				<label for="requestFormat">&#35831;&#27714;&#26684;&#24335;</label>
				${requestFormatDropdown}
			</div>
		</section>

		<section class="section">
			<h2 class="section-title">&#25552;&#31034;&#35789;&#19982;&#25552;&#20132;&#35268;&#33539;</h2>
			<div class="field">
				<label class="check"><input id="useDefaultPrompt" type="checkbox" ${useDefaultPrompt}>&#21551;&#29992; CommitMuse &#40664;&#35748;&#25552;&#31034;&#35789;</label>
				<div class="hint">&#20851;&#38381;&#21518;&#65292;&#20165;&#20351;&#29992;&#20320;&#30340;&#33258;&#23450;&#20041;&#25552;&#31034;&#35789;&#12289;&#25552;&#20132;&#35268;&#33539;&#21644; Git diff&#12290;</div>
			</div>
			<div class="field">
				<label class="check"><input id="enableStreaming" type="checkbox" ${enableStreaming}>&#21551;&#29992;&#27969;&#24335;&#39044;&#35272;&#36755;&#20986;</label>
				<div class="hint">&#20165;&#22312; OpenAI &#20860;&#23481;&#26684;&#24335;&#30340;&#39044;&#35272;&#27169;&#24335;&#29983;&#25928;&#65307;&#22635;&#20837;&#25552;&#20132;&#26694;&#20173;&#31561;&#24453;&#23436;&#25972;&#32467;&#26524;&#12290;</div>
			</div>
			<div class="field">
				<label for="outputLanguage">&#36755;&#20986;&#35821;&#35328;</label>
				${outputLanguageDropdown}
			</div>
			<div class="field">
				<label for="commitRuleSource">Git &#25552;&#20132;&#35268;&#33539;</label>
				${commitRuleDropdown}
				<div class="hint">&#40664;&#35748;&#20351;&#29992;&#38463;&#37324;&#24052;&#24052;&#25552;&#20132;&#35268;&#33539;&#65307;&#22914;&#26524;&#24403;&#21069;&#39033;&#30446;&#26681;&#30446;&#24405;&#23384;&#22312;&#25552;&#20132;&#35268;&#33539;&#25991;&#20214;&#65292;&#21487;&#20197;&#22312;&#27492;&#36873;&#25321;&#12290;</div>
			</div>
			<div class="field">
				<label for="customPrompt">&#33258;&#23450;&#20041;&#25552;&#31034;&#35789;</label>
				<textarea id="customPrompt" placeholder="&#20363;&#22914;&#65306;&#35831;&#20248;&#20808;&#29983;&#25104;&#36866;&#21512;&#26412;&#39033;&#30446;&#30340;&#20013;&#25991; Conventional Commit&#65292;&#24182;&#36991;&#20813;&#25552;&#21040;&#26080;&#20851;&#25991;&#20214;&#12290;">${customPrompt}</textarea>
				<div class="hint">&#36825;&#27573;&#20869;&#23481;&#20250;&#21644;&#40664;&#35748;&#25552;&#31034;&#35789;&#12289;&#25552;&#20132;&#35268;&#33539;&#19968;&#36215;&#21457;&#32473; AI&#12290;</div>
			</div>
		</section>

		<section class="section">
			<h2 class="section-title">Git &#20869;&#23481;&#33539;&#22260;</h2>
			<div class="field">
				<label for="maxDiffBytes">&#26368;&#22823; Diff &#23383;&#33410;&#25968;</label>
				<input id="maxDiffBytes" value="${maxDiffBytes}" type="number" min="10000">
				<div class="hint">&#29992;&#20110;&#38480;&#21046;&#21457;&#36865;&#32473; AI &#30340; diff &#22823;&#23567;&#65292;&#36991;&#20813;&#35831;&#27714;&#36807;&#22823;&#12290;</div>
			</div>
			<div class="field">
				<label class="check"><input id="includeStaged" type="checkbox" ${includeStaged}>&#21253;&#21547;&#24050;&#26242;&#23384;&#20462;&#25913;</label>
				<label class="check"><input id="includeUnstaged" type="checkbox" ${includeUnstaged}>&#21253;&#21547;&#26410;&#26242;&#23384;&#20462;&#25913;</label>
			</div>
		</section>

		<section class="section">
			<h2 class="section-title">&#25805;&#20316;</h2>
			<button id="save">&#20445;&#23384;&#37197;&#32622;</button>
			<button id="generate">&#29983;&#25104;&#24182;&#22635;&#20837;&#25552;&#20132;&#26694;</button>
			<button id="preview" class="secondary">&#39044;&#35272;&#23436;&#25972;&#32467;&#26524;</button>
			<button id="test" class="secondary">&#27979;&#35797; AI &#25509;&#21475;</button>
			<button id="openSettings" class="secondary">&#25171;&#24320; VS Code &#21407;&#29983;&#35774;&#32622;</button>
		</section>
	</div>
	<script nonce="${nonce}">
		const vscode = acquireVsCodeApi();
		function readPayload() {
			return {
				apiEndpoint: document.getElementById('apiEndpoint').value.trim(),
				apiKey: document.getElementById('apiKey').value.trim(),
				model: document.getElementById('model').value.trim(),
				requestFormat: document.getElementById('requestFormat').value,
				useDefaultPrompt: document.getElementById('useDefaultPrompt').checked,
				enableStreaming: document.getElementById('enableStreaming').checked,
				outputLanguage: document.getElementById('outputLanguage').value,
				commitRuleSource: document.getElementById('commitRuleSource').value,
				customPrompt: document.getElementById('customPrompt').value.trim(),
				maxDiffBytes: Number(document.getElementById('maxDiffBytes').value || 120000),
				includeStaged: document.getElementById('includeStaged').checked,
				includeUnstaged: document.getElementById('includeUnstaged').checked
			};
		}
		document.querySelectorAll('.combo').forEach((combo) => {
			const input = combo.querySelector('input[type="hidden"]');
			const trigger = combo.querySelector('.combo-trigger');
			const label = combo.querySelector('.combo-label');
			trigger.addEventListener('click', () => {
				document.querySelectorAll('.combo.open').forEach((openCombo) => {
					if (openCombo !== combo) {
						openCombo.classList.remove('open');
					}
				});
				combo.classList.toggle('open');
			});
			combo.querySelectorAll('.combo-option').forEach((option) => {
				option.addEventListener('click', () => {
					input.value = option.dataset.value;
					label.textContent = option.dataset.label;
					combo.querySelectorAll('.combo-option').forEach((item) => item.classList.remove('active'));
					option.classList.add('active');
					combo.classList.remove('open');
				});
			});
		});
		document.addEventListener('click', (event) => {
			if (!event.target.closest('.combo')) {
				document.querySelectorAll('.combo.open').forEach((combo) => combo.classList.remove('open'));
			}
		});
		document.getElementById('save').addEventListener('click', () => vscode.postMessage({ command: 'save', payload: readPayload() }));
		document.getElementById('generate').addEventListener('click', () => vscode.postMessage({ command: 'generate' }));
		document.getElementById('preview').addEventListener('click', () => vscode.postMessage({ command: 'preview' }));
		document.getElementById('test').addEventListener('click', () => vscode.postMessage({ command: 'test' }));
		document.getElementById('openSettings').addEventListener('click', () => vscode.postMessage({ command: 'openSettings' }));
	</script>
</body>
</html>`;
	}
}

async function runWithVisibleErrors(action: () => Promise<void>) {
	try {
		await action();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		output.appendLine(`[error] ${message}`);
		vscode.window.showErrorMessage(`CommitMuse: ${message}`);
	}
}

async function updateConfiguration(values: Partial<CommitMuseConfiguration>) {
	const config = vscode.workspace.getConfiguration('commitmuse');
	const target = vscode.ConfigurationTarget.Global;

	if (typeof values.apiEndpoint === 'string') {
		await config.update('apiEndpoint', values.apiEndpoint, target);
	}
	if (typeof values.apiKey === 'string') {
		await config.update('apiKey', values.apiKey, target);
	}
	if (typeof values.model === 'string') {
		await config.update('model', values.model, target);
	}
	if (values.requestFormat === 'simple' || values.requestFormat === 'openaiCompatible') {
		await config.update('requestFormat', values.requestFormat, target);
	}
	if (typeof values.useDefaultPrompt === 'boolean') {
		await config.update('useDefaultPrompt', values.useDefaultPrompt, target);
	}
	if (values.outputLanguage === 'zh-CN' || values.outputLanguage === 'en' || values.outputLanguage === 'zh-TW') {
		await config.update('outputLanguage', values.outputLanguage, target);
	}
	if (typeof values.commitRuleSource === 'string') {
		await config.update('commitRuleSource', values.commitRuleSource, target);
	}
	if (typeof values.customPrompt === 'string') {
		await config.update('customPrompt', values.customPrompt, target);
	}
	if (typeof values.enableStreaming === 'boolean') {
		await config.update('enableStreaming', values.enableStreaming, target);
	}
	if (typeof values.maxDiffBytes === 'number' && Number.isFinite(values.maxDiffBytes)) {
		await config.update('maxDiffBytes', Math.max(10000, Math.floor(values.maxDiffBytes)), target);
	}
	if (typeof values.includeStaged === 'boolean') {
		await config.update('includeStaged', values.includeStaged, target);
	}
	if (typeof values.includeUnstaged === 'boolean') {
		await config.update('includeUnstaged', values.includeUnstaged, target);
	}
}

async function testEndpoint() {
	const config = getConfiguration();

	if (!config.apiEndpoint) {
		throw new Error('Please configure commitmuse.apiEndpoint first.');
	}

	const result = await requestAiSummary('Return exactly: CommitMuse endpoint ok', config);
	output.appendLine(`[test] ${result}`);
	vscode.window.showInformationMessage('CommitMuse: AI endpoint responded.');
}

async function runCommitMuse(mode: RunMode) {
	const workspaceFolder = getActiveWorkspaceFolder();

	if (!workspaceFolder) {
		throw new Error('Please open a Git workspace first.');
	}

	const config = getConfiguration();

	if (!config.apiEndpoint) {
		const action = await vscode.window.showWarningMessage(
			'CommitMuse: Please configure AI Endpoint first.',
			'Open CommitMuse'
		);

		if (action === 'Open CommitMuse') {
			await vscode.commands.executeCommand('workbench.view.extension.commitmuse');
		}
		return;
	}

	await vscode.window.withProgress(
		{
			location: vscode.ProgressLocation.Notification,
			title: 'CommitMuse is generating commit message...',
			cancellable: false,
		},
		async (progress) => {
			const cwd = workspaceFolder.uri.fsPath;

			progress.report({ message: 'Checking Git repository...' });
			await assertGitRepository(cwd);

			progress.report({ message: 'Reading Git changes...' });
			const changes = await collectGitChanges(cwd, config);

			if (!changes.status && !changes.stagedDiff && !changes.unstagedDiff) {
				vscode.window.showInformationMessage('CommitMuse: No Git changes found.');
				return;
			}

			progress.report({ message: 'Reading commit rules...' });
			const commitRules = await readCommitRules(cwd, config);

			progress.report({ message: 'Calling AI endpoint...' });
			const prompt = buildCommitPrompt(changes, commitRules, config.maxDiffBytes, mode, config);

			if (mode === 'preview' && shouldUseStreaming(config)) {
				await showStreamingMarkdown(prompt, config);
				return;
			}

			const result = await requestAiSummary(prompt, config);

			if (mode === 'fillScmInput') {
				const commitMessage = extractCommitMessage(result);
				await fillGitCommitInput(cwd, commitMessage);
				vscode.window.showInformationMessage('CommitMuse: Commit message filled.');
				return;
			}

			await showMarkdown(result);
		}
	);
}

function getActiveWorkspaceFolder() {
	const activeUri = vscode.window.activeTextEditor?.document.uri;

	if (activeUri) {
		const activeFolder = vscode.workspace.getWorkspaceFolder(activeUri);

		if (activeFolder) {
			return activeFolder;
		}
	}

	return vscode.workspace.workspaceFolders?.[0];
}

function getConfiguration(): CommitMuseConfiguration {
	const config = vscode.workspace.getConfiguration('commitmuse');
	const requestFormat = config.get<RequestFormat>('requestFormat', 'simple');
	const outputLanguage = config.get<OutputLanguage>('outputLanguage', 'zh-CN');

	return {
		apiEndpoint: config.get<string>('apiEndpoint', '').trim(),
		apiKey: config.get<string>('apiKey', '').trim(),
		model: config.get<string>('model', '').trim(),
		requestFormat,
		useDefaultPrompt: config.get<boolean>('useDefaultPrompt', true),
		outputLanguage,
		commitRuleSource: config.get<string>('commitRuleSource', 'alibaba'),
		customPrompt: config.get<string>('customPrompt', '').trim(),
		enableStreaming: config.get<boolean>('enableStreaming', true),
		maxDiffBytes: config.get<number>('maxDiffBytes', 120000),
		includeStaged: config.get<boolean>('includeStaged', true),
		includeUnstaged: config.get<boolean>('includeUnstaged', true),
	};
}

async function assertGitRepository(cwd: string) {
	try {
		await runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
	} catch {
		throw new Error('Current workspace is not inside a Git repository.');
	}
}

async function collectGitChanges(cwd: string, config: CommitMuseConfiguration): Promise<GitChanges> {
	const status = await runGit(cwd, ['status', '--porcelain=v1']);
	const stagedDiff = config.includeStaged ? await runGit(cwd, ['diff', '--cached', '--no-ext-diff', '--']) : '';
	const unstagedDiff = config.includeUnstaged ? await runGit(cwd, ['diff', '--no-ext-diff', '--']) : '';

	return {
		status: status.trim(),
		stagedDiff: truncateByBytes(stagedDiff.trim(), config.maxDiffBytes),
		unstagedDiff: truncateByBytes(unstagedDiff.trim(), config.maxDiffBytes),
	};
}

async function runGit(cwd: string, args: string[]) {
	const { stdout } = await execFileAsync('git', args, {
		cwd,
		maxBuffer: 1024 * 1024 * 30,
	});

	return stdout;
}

async function readCommitRules(workspaceRoot: string, config: CommitMuseConfiguration) {
	if (config.commitRuleSource.startsWith('file:')) {
		const relativePath = config.commitRuleSource.slice('file:'.length);
		const filePath = path.join(workspaceRoot, relativePath);
		const content = await fs.readFile(filePath, 'utf8');

		return `Selected repository commit rule file: ${relativePath}\n\n${truncateByBytes(content.trim(), 20000)}`;
	}

	return readBuiltInCommitRule(config.commitRuleSource);
}

function getCommitRuleOptions(): CommitRuleOption[] {
	const options: CommitRuleOption[] = [
		{
			label: '默认：阿里巴巴提交规范',
			value: 'alibaba',
			description: 'Built-in Alibaba-style commit convention.',
		},
		{
			label: '默认：腾讯提交规范',
			value: 'tencent',
			description: 'Built-in Tencent-style commit convention.',
		},
	];
	const workspaceRoot = getActiveWorkspaceFolder()?.uri.fsPath;

	if (!workspaceRoot) {
		return options;
	}

	for (const relativePath of findCommitRuleFiles(workspaceRoot)) {
		options.push({
			label: `项目文件：${relativePath}`,
			value: `file:${relativePath}`,
			description: relativePath,
		});
	}

	return options;
}

function buildDropdownHtml(id: string, options: CommitRuleOption[], selectedValue: string) {
	const selected = options.find((option) => option.value === selectedValue) ?? options[0];
	const optionsHtml = options.map((option) => {
		const active = option.value === selected.value ? 'active' : '';
		const description = option.description
			? `<div class="combo-option-description">${escapeHtml(option.description)}</div>`
			: '';

		return [
			`<button type="button" class="combo-option ${active}" data-value="${escapeHtml(option.value)}" data-label="${escapeHtml(option.label)}">`,
			`<div>${escapeHtml(option.label)}</div>`,
			description,
			'</button>',
		].join('');
	}).join('');

	return [
		`<div class="combo" data-combo="${escapeHtml(id)}">`,
		`<input id="${escapeHtml(id)}" type="hidden" value="${escapeHtml(selected.value)}">`,
		'<button type="button" class="combo-trigger">',
		`<span class="combo-label">${escapeHtml(selected.label)}</span>`,
		'<span class="combo-arrow">⌄</span>',
		'</button>',
		`<div class="combo-menu">${optionsHtml}</div>`,
		'</div>',
	].join('');
}

function findCommitRuleFiles(workspaceRoot: string) {
	const result = new Set<string>();

	visitCommitRuleDirectory(workspaceRoot, workspaceRoot, result, 0);

	return [...result].sort((left, right) => left.localeCompare(right));
}

function visitCommitRuleDirectory(root: string, current: string, result: Set<string>, depth: number) {
	if (depth > 3) {
		return;
	}

	let entries: string[];

	try {
		entries = readdirSync(current);
	} catch {
		return;
	}

	for (const entry of entries) {
		if (IGNORED_SCAN_DIRS.has(entry)) {
			continue;
		}

		const fullPath = path.join(current, entry);
		let stat;

		try {
			stat = statSync(fullPath);
		} catch {
			continue;
		}

		if (stat.isFile() && isCommitRuleFileName(entry)) {
			result.add(toRelativeWorkspacePath(root, fullPath));
			continue;
		}

		if (stat.isDirectory()) {
			visitCommitRuleDirectory(root, fullPath, result, depth + 1);
		}
	}
}

function isCommitRuleFileName(fileName: string) {
	return COMMIT_RULE_FILE_NAMES.has(fileName)
		|| /^\.commitlintrc(\.(json|ya?ml|js|cjs|mjs|ts))?$/i.test(fileName)
		|| /^commitlint\.config\.(js|cjs|mjs|ts)$/i.test(fileName);
}

function toRelativeWorkspacePath(root: string, fullPath: string) {
	return path.relative(root, fullPath).replace(/\\/g, '/');
}

async function readBuiltInCommitRule(source: string) {
	const fileName = source === 'tencent' ? 'tencent-commit.md' : 'alibaba-commit.md';
	const rulePath = path.join(extensionRootPath, 'rules', fileName);
	const content = await fs.readFile(rulePath, 'utf8');

	return `Built-in CommitMuse commit rule: rules/${fileName}\n\n${content.trim()}`;
}

function buildCommitPrompt(
	changes: GitChanges,
	commitRules: string,
	maxDiffBytes: number,
	mode: RunMode,
	config: CommitMuseConfiguration
) {
	const parts: string[] = [];

	if (config.useDefaultPrompt) {
		parts.push(...getDefaultPromptLines(mode, config.outputLanguage));
	}

	if (config.customPrompt) {
		parts.push('# Custom User Prompt', config.customPrompt);
	}

	parts.push(
		'# Output Language',
		getOutputLanguageInstruction(config.outputLanguage),
		'',
		'# Repository Commit Rules',
		commitRules,
		'',
		'# Git Status',
		changes.status || 'No status output.',
		'',
		`# Staged Diff (max ${maxDiffBytes} bytes)`,
		changes.stagedDiff || 'No staged diff.',
		'',
		`# Unstaged Diff (max ${maxDiffBytes} bytes)`,
		changes.unstagedDiff || 'No unstaged diff.'
	);

	return parts.join('\n');
}

function getDefaultPromptLines(mode: RunMode, outputLanguage: OutputLanguage) {
	const outputRequirement = mode === 'fillScmInput'
		? [
			'Output requirements:',
			'- Output exactly one final commit message.',
			'- Do not output Markdown.',
			'- Do not output explanations.',
			'- Do not wrap the message in quotes.',
			'- If repository rules require a multi-line commit message, output multiple lines; otherwise prefer one line.',
		]
		: [
			'Output format:',
			'1. Recommended commit message: provide one best commit message.',
			'2. Alternatives: provide three alternatives.',
			'3. Rationale: briefly explain the basis.',
			'4. Notes: mention truncation, large files, unclear rules, or overly broad changes when relevant.',
		];

	return [
		'You are a commit message generator that strictly follows repository commit rules.',
		'Generate a suitable commit message from the repository rules, Git status, and diff.',
		`Preferred output language: ${getOutputLanguageInstruction(outputLanguage)}`,
		'',
		...outputRequirement,
		'',
		'Commit message requirements:',
		'- Concise, accurate, and directly usable with git commit.',
		'- Do not invent changes that are not present in the diff.',
		'- If there are multiple unrelated changes, mention split-commit advice in preview mode. In fill mode, choose the main change group.',
		'- If only partial diff is visible, generate conservatively from visible content.',
		'',
	];
}

function getOutputLanguageInstruction(outputLanguage: OutputLanguage) {
	if (outputLanguage === 'en') {
		return 'English';
	}

	if (outputLanguage === 'zh-TW') {
		return 'Traditional Chinese';
	}

	return 'Simplified Chinese';
}

async function requestAiSummary(prompt: string, config: CommitMuseConfiguration) {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
	};

	if (config.apiKey) {
		headers.Authorization = `Bearer ${config.apiKey}`;
	}

	const endpoint = resolveApiEndpoint(config);
	output.appendLine(`[request] POST ${endpoint}`);

	const response = await fetch(endpoint, {
		method: 'POST',
		headers,
		body: JSON.stringify(buildRequestBody(prompt, config)),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`AI endpoint failed with ${response.status}: ${errorText || response.statusText}`);
	}

	const data = await response.json() as SimpleAiResponse;
	const content = parseAiResponse(data);

	if (!content) {
		throw new Error('AI endpoint returned no usable text. Expected summary, message, text, result, content, or choices[0].message.content.');
	}

	return content;
}

function shouldUseStreaming(config: CommitMuseConfiguration) {
	return config.enableStreaming && config.requestFormat === 'openaiCompatible';
}

async function showStreamingMarkdown(prompt: string, config: CommitMuseConfiguration) {
	const doc = await vscode.workspace.openTextDocument({
		content: '# CommitMuse\n\n',
		language: 'markdown',
	});
	const editor = await vscode.window.showTextDocument(doc, {
		preview: false,
	});
	let content = '';

	await requestAiSummaryStream(prompt, config, async (chunk) => {
		content += chunk;
		await replaceDocumentContent(editor, `# CommitMuse\n\n${content}`);
	});

	if (!content.trim()) {
		throw new Error('AI endpoint returned an empty stream.');
	}
}

async function requestAiSummaryStream(
	prompt: string,
	config: CommitMuseConfiguration,
	onChunk: (chunk: string) => Promise<void>
) {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'text/event-stream',
	};

	if (config.apiKey) {
		headers.Authorization = `Bearer ${config.apiKey}`;
	}

	const endpoint = resolveApiEndpoint(config);
	output.appendLine(`[stream] POST ${endpoint}`);

	const response = await fetch(endpoint, {
		method: 'POST',
		headers,
		body: JSON.stringify(buildRequestBody(prompt, config, true)),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`AI endpoint failed with ${response.status}: ${errorText || response.statusText}`);
	}

	if (!response.body) {
		throw new Error('AI endpoint did not return a readable stream.');
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';

	while (true) {
		const { value, done } = await reader.read();

		if (done) {
			break;
		}

		buffer += decoder.decode(value, { stream: true });
		const events = buffer.split(/\r?\n\r?\n/);
		buffer = events.pop() ?? '';

		for (const event of events) {
			const chunk = parseSseChunk(event);

			if (chunk === '[DONE]') {
				return;
			}

			if (chunk) {
				await onChunk(chunk);
			}
		}
	}

	const tail = parseSseChunk(buffer);

	if (tail && tail !== '[DONE]') {
		await onChunk(tail);
	}
}

function parseSseChunk(event: string) {
	const dataLines = event
		.split(/\r?\n/)
		.filter((line) => line.startsWith('data:'))
		.map((line) => line.slice('data:'.length).trim());

	if (!dataLines.length) {
		return '';
	}

	const data = dataLines.join('\n');

	if (data === '[DONE]') {
		return '[DONE]';
	}

	try {
		const parsed = JSON.parse(data) as SimpleAiResponse;

		return parsed.choices?.[0]?.message?.content
			|| parsed.choices?.[0]?.text
			|| (parsed.choices?.[0] as { delta?: { content?: string } } | undefined)?.delta?.content
			|| parsed.content
			|| parsed.text
			|| '';
	} catch {
		return data;
	}
}

async function replaceDocumentContent(editor: vscode.TextEditor, content: string) {
	const document = editor.document;
	const fullRange = new vscode.Range(
		document.positionAt(0),
		document.positionAt(document.getText().length)
	);

	await editor.edit((editBuilder) => {
		editBuilder.replace(fullRange, content);
	});
}

function resolveApiEndpoint(config: CommitMuseConfiguration) {
	const endpoint = config.apiEndpoint.trim();

	if (config.requestFormat !== 'openaiCompatible') {
		return endpoint;
	}

	const withoutTrailingSlash = endpoint.replace(/\/+$/, '');

	if (/\/v1$/i.test(withoutTrailingSlash)) {
		return `${withoutTrailingSlash}/chat/completions`;
	}

	return endpoint;
}

function buildRequestBody(prompt: string, config: CommitMuseConfiguration, stream = false) {
	if (config.requestFormat === 'openaiCompatible') {
		return {
			model: config.model || undefined,
			messages: [
				{
					role: 'user',
					content: prompt,
				},
			],
			temperature: 0.2,
			stream,
		};
	}

	return {
		prompt,
		model: config.model || undefined,
	};
}

function parseAiResponse(data: SimpleAiResponse) {
	return data.summary
		|| data.message
		|| data.text
		|| data.result
		|| data.content
		|| data.choices?.[0]?.message?.content
		|| data.choices?.[0]?.text
		|| '';
}

async function fillGitCommitInput(workspaceRoot: string, commitMessage: string) {
	const gitExtension = vscode.extensions.getExtension<GitExtension>('vscode.git');

	if (!gitExtension) {
		throw new Error('VS Code Git extension is not available.');
	}

	const git = gitExtension.isActive ? gitExtension.exports : await gitExtension.activate();
	const api = git.getAPI(1);
	const repository = findGitRepository(api, workspaceRoot);

	if (!repository) {
		throw new Error('No active VS Code Git repository found for this workspace.');
	}

	repository.inputBox.value = commitMessage;
}

function findGitRepository(api: GitApi, workspaceRoot: string) {
	const normalizedWorkspaceRoot = normalizePath(workspaceRoot);

	return api.repositories.find((repository) => {
		return normalizedWorkspaceRoot.startsWith(normalizePath(repository.rootUri.fsPath));
	});
}

function extractCommitMessage(content: string) {
	const trimmedContent = content.trim();
	const fenced = trimmedContent.match(/```(?:\w+)?\s*([\s\S]*?)```/);
	const rawMessage = fenced?.[1]?.trim() || trimmedContent;
	const lines = rawMessage
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#') && !line.startsWith('- '));

	if (!lines.length) {
		throw new Error('AI endpoint returned no commit message.');
	}

	const firstLine = lines[0]
		.replace(/^["'`]+|["'`]+$/g, '')
		.replace(/^(recommended commit message|commit message|message)\s*[:：]\s*/i, '')
		.trim();

	if (!firstLine) {
		throw new Error('AI endpoint returned an empty commit message.');
	}

	return firstLine;
}

async function showMarkdown(content: string) {
	const doc = await vscode.workspace.openTextDocument({
		content: `# CommitMuse\n\n${content.trim()}\n`,
		language: 'markdown',
	});

	await vscode.window.showTextDocument(doc, {
		preview: false,
	});
}

function truncateByBytes(value: string, maxBytes: number) {
	const buffer = Buffer.from(value, 'utf8');

	if (buffer.byteLength <= maxBytes) {
		return value;
	}

	return `${buffer.subarray(0, maxBytes).toString('utf8')}\n\n[CommitMuse: content truncated to ${maxBytes} bytes]`;
}

function isFileNotFoundError(error: unknown) {
	return typeof error === 'object'
		&& error !== null
		&& 'code' in error
		&& (error as { code?: string }).code === 'ENOENT';
}

function normalizePath(filePath: string) {
	return path.resolve(filePath).toLowerCase();
}

function escapeHtml(value: string) {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function getNonce() {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	let nonce = '';

	for (let index = 0; index < 32; index += 1) {
		nonce += chars.charAt(Math.floor(Math.random() * chars.length));
	}

	return nonce;
}

const COMMIT_RULE_FILE_CANDIDATES = [
	'.commitlintrc',
	'.commitlintrc.json',
	'.commitlintrc.yaml',
	'.commitlintrc.yml',
	'.commitlintrc.js',
	'.commitlintrc.cjs',
	'.commitlintrc.mjs',
	'commitlint.config.js',
	'commitlint.config.cjs',
	'commitlint.config.mjs',
	'commitlint.config.ts',
	'.czrc',
	'.gitmessage',
	'CONTRIBUTING.md',
];

const COMMIT_RULE_FILE_NAMES = new Set(COMMIT_RULE_FILE_CANDIDATES);

const IGNORED_SCAN_DIRS = new Set([
	'.git',
	'.hg',
	'.svn',
	'.idea',
	'.vscode',
	'node_modules',
	'dist',
	'out',
	'build',
	'target',
	'.next',
	'.nuxt',
	'.turbo',
	'.cache',
	'unpackage',
]);
