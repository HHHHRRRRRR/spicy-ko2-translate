// NAME: spicy-ko2
// AUTHOR: spicy-ko2 contributors
// VERSION: 1.39.3
// LICENSE: MIT
// DESCRIPTION: An unofficial extension that shows a translation under Spicy Lyrics lyrics (Korean, English, Japanese, Spanish or Portuguese). It uses Google Translate and AI engines (Gemini, Claude, OpenAI-compatible services); you can add and edit several AI engines, and each engine can hold several API keys. Supports engine priority, translation style, per-song saved translations and manual edits, re-translation, credit translation, lyric spacing, a settings window in the profile menu, and export/import. All engines are off at first, so you must turn one on in the settings window before anything is translated.

(async function spicyKo2() {
  'use strict';

  // Hot reload / clean up duplicate runs
  try { window.__sko2Cleanup && window.__sko2Cleanup(); } catch (e) {}

  const delay = ms => new Promise(r => setTimeout(r, ms));
  while (!(window.Spicetify && Spicetify.Player && Spicetify.Menu && Spicetify.PopupModal)) {
    await delay(300);
  }

  // ───────────────────────── Constants ─────────────────────────
  const VERSION = '1.39.3'; // Must match the header VERSION
  const LS_SETTINGS = 'spicy_ko2_settings';
  const LS_KEY = 'spicy_ko2_gemini_key'; // Legacy: before 2.10 the Gemini key was kept separately; moved to the per-engine store on first run
  const LS_USAGE = 'spicy_ko2_usage'; // Today's usage (this computer only, never exported)
  const LS_ENGKEYS = 'spicy_ko2_engine_keys'; // API keys per engine { id: 'key1, key2' }; stored apart from settings, never exported
  const DB_NAME = 'spicy_ko2';
  const STORE = 'translations';

  // Built-in default engine (Google Translate); cannot be deleted
  const ENGINES = {
    google: { label: 'Google Translate', desc: 'No key needed. Fast, but close to a literal translation', short: 'No key needed' },
    deepl: { label: 'DeepL', desc: 'Needs a key. Goes through a relay server. Natural everyday translation', short: 'Needs a key (relay server)' }
  };
  const BUILTIN = Object.keys(ENGINES);
  // AI request types. A fresh install has one Gemini engine, editable and deletable like any other
  const AI_TYPES = {
    gemini: { label: 'Gemini', base: '' },
    openai: { label: 'OpenAI-compatible AI', base: 'https://api.openai.com/v1' },
    anthropic: { label: 'Claude', base: 'https://api.anthropic.com' }
  };
  const DEFAULT_GEMINI = 'gemini-2.5-flash';
  // AI services; services with the same request type differ only by address
  const OAI_HELP = 'Create the key on that service’s website. Picking the model with “Load list” is the easy way.';
  const LOCAL_HELP = 'This is a server on your computer, so the key can stay empty. Start the server first.';
  const SERVICES = [
    { id: 'gemini', label: 'Gemini', full: 'Google Gemini', name: 'Gemini', type: 'gemini', keyPh: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey', help: '' },
    { id: 'claude', label: 'Claude', full: 'Anthropic Claude', name: 'Claude', type: 'anthropic', base: '', keyPh: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys', modelPh: 'e.g. claude-haiku-4-5', help: 'Create a key in the Anthropic Console. You pay for what you use.' },
    { id: 'openai', label: 'OpenAI', full: 'OpenAI GPT', name: 'OpenAI', type: 'openai', base: 'https://api.openai.com/v1', keyPh: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys', modelPh: 'e.g. gpt-4.1-mini', help: OAI_HELP },
    { id: 'openrouter', label: 'OpenRouter', name: 'OpenRouter', type: 'openai', base: 'https://openrouter.ai/api/v1', keyPh: 'sk-or-…', keyUrl: 'https://openrouter.ai/keys', modelPh: 'e.g. openai/gpt-4.1-mini', help: OAI_HELP },
    { id: 'groq', label: 'Groq', name: 'Groq', type: 'openai', base: 'https://api.groq.com/openai/v1', keyPh: 'gsk_…', keyUrl: 'https://console.groq.com/keys', help: OAI_HELP },
    { id: 'deepseek', label: 'DeepSeek', name: 'DeepSeek', type: 'openai', base: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', modelPh: 'e.g. deepseek-chat', help: OAI_HELP },
    { id: 'mistral', label: 'Mistral AI', name: 'Mistral AI', type: 'openai', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', help: OAI_HELP },
    { id: 'xai', label: 'xAI', full: 'xAI Grok', name: 'xAI', type: 'openai', base: 'https://api.x.ai/v1', keyPh: 'xai-…', keyUrl: 'https://console.x.ai/team/default/api-keys', help: OAI_HELP },
    { id: 'ollama', label: 'Ollama', name: 'Ollama', type: 'openai', base: 'http://localhost:11434/v1', local: true, help: LOCAL_HELP },
    { id: 'lmstudio', label: 'LM Studio', name: 'LM Studio', type: 'openai', base: 'http://localhost:1234/v1', local: true, help: LOCAL_HELP },
    { id: 'custom', label: 'Custom API', name: '', type: 'openai', base: '', custom: true, help: 'Enter your API server’s address. Any server that uses the OpenAI style (chat/completions) works. Use that service’s own key and model.' }
  ];
  const SVC = {};
  SERVICES.forEach(v => { SVC[v.id] = v; });
  const MAX_AI = 50; // Safety cap for settings / backup files
  // Translation styles, in settings-window order. context (default): whole-song context; free: reads like a Korean song; literal: close to the source
  const STYLES = { context: 'Context', free: 'Free', literal: 'Literal' };
  // Old style ids (test, test1, test2, context2: trial styles removed in 1.32.0) → current ids; converted when read from settings, records and backups
  const STYLE_OLD = { apple: 'context', natural: 'free', adaptive: 'free', test: 'context', test1: 'context', test2: 'context', context2: 'context' };
  const normStyle = k => (STYLES[k] ? k : STYLE_OLD[k] || '');
  const styleName = k => STYLES[normStyle(k)] || '';
  // One-line style descriptions for the settings window
  const STYLE_INFO = {
    context: { short: 'Reads the whole song and conveys what lines really mean, in plain words.' },
    free: { short: 'Rewritten naturally, the way a Korean song lyric would read.' },
    literal: { short: 'Keeps the original words and expressions as much as possible.' }
  };
  // Korean prompts (rewritten in 1.34.0 to about a third of the tokens): principles only, no word pairs and no example lines,
  // because pairs and examples cost tokens and pull every song toward them. Neutral on purpose (1.34.1): no default genre, tone or kind of lyric.
  // 반말 is only the tie-breaker, because free and literal send chunks at the same time and each would otherwise pick its own register. One rule list serves first translation, re-translation and review.
  const STYLE_INSTR = {
    context:
      "Faithful and plain. Work out from the whole song what each line refers to and write that meaning so it is clear on first read. Say it the way a Korean speaker would say the same thing in that situation. Reword wherever the original's wording would sound stiff or unclear in Korean, idioms and slang included. A line that is already plain stays plain: neither explain it nor replace it with what it implies. For wordplay, carry over the joke or what it means, not the words.",
    free:
      "It should sound as if written for a Korean song. Keep each line's meaning, mood, images and formality. Replace idioms and slang with Korean expressions of the same meaning and strength, and keep metaphors as images instead of explaining them.",
    literal:
      "Follow the original's words, order, images and even its ambiguity. Change only what Korean grammar needs. Give slang and idioms a Korean counterpart of the same strength. Where natural Korean and the original pull apart, follow the original."
  };
  // Literal puts the source before naturalness
  const voiceKo = style => (style === 'literal'
    ? 'Write correct, readable Korean that stays close to the original.'
    : 'Write natural spoken Korean, never translationese (번역투): no passives, noun-heavy phrasing or bookish forms copied from the original\'s grammar.');
  // All styles translate only that line's content: translations are stored per source line, so content shifting to a neighbouring line would desync repeated lines
  const rulesKo = style => [
    "Never add, drop or invent meaning, and keep every line's content on its own line. Keep lines short enough to read while sung: cut filler (also a line-opening connective that carries nothing), never meaning."
      + (style === 'literal' ? '' : ' Particles, endings and a word for whose something is, where Korean needs them to read clearly, are not added meaning.'),
    "Register: follow the original's tone and who is being addressed; where it gives no sign, use 반말. Keep one register for the whole song.",
    style === 'literal'
      ? 'Pronouns: keep the ones the original states wherever Korean grammar allows, and add none.'
      : 'Pronouns: leave out subjects and objects where Korean would, but keep one that carries contrast or shows whose something is.',
    'A line cut off mid-sentence becomes a natural Korean piece that makes sense when read by itself and leads into the next line: a complete clause, a connective ending or a noun phrase, whichever reads best, never a dangling particle.',
    'Every line must be real Korean: no original text left in, no romanization, and no foreign words merely spelled by sound in Hangul. Translate greetings, terms of address and exclamations that mean something by their meaning.',
    'Write by sound only names, loanwords Koreans really use, and sound words (keep their length and number of repeats). A name whose words matter to the line is translated instead. Common abbreviations stay in Latin letters.',
    'Amounts, times, dates and years in Arabic digits with Korean units; small counts in native Korean words.',
    'Curses aimed at someone keep their force; a swear used only for emphasis becomes a natural Korean intensifier. Infer words masked with asterisks.',
    'In a line that already contains Korean, keep the Korean words unchanged and in order, and translate only the foreign words around them.',
    'Words in parentheses are background vocals: translate them and keep the parentheses. Keep ♪, section labels and a " / " of the original as they are.',
    'Keep quotation marks only when they open and close on the same line of the original. No period or comma at the end of a line; keep ? and !.'
  ];
  // What an answer line may hold (first translation, re-translation, review)
  const LINE_ONLY = 'Only the final translation: no alternatives, original text, notes, arrows or Markdown.';
  // Appended when re-requesting lines that came back untranslated
  const AGAIN_NOTE_KO = '\n\nSome of these lines came back untranslated before. Every answer line must be Korean: translate every English word by its meaning and never just spell it by sound. Only names and ad-libs go into Korean letters as they sound.';
  const EN = () => S.lang === 'en';
  const againNoteG = L => `\n\nSome of these lines came back untranslated before. Every answer line must be ${L}: translate the words of the original language, write names the way ${L} media write them and ad-libs as sounds.`;
  const againNote = () => (KO() ? AGAIN_NOTE_KO : againNoteG(LI().name));
  // Appended when review mode re-translates lines left in English
  const LEFT_NOTE_KO = '\n\nThese lines were left in English (or another foreign language) the last time. Translate every one of them into natural Korean: give the English words their meaning, write names in Korean letters and ad-libs as they sound. A line with no Korean letters is a wrong answer.';
  const leftNoteG = L => `\n\nThese lines were left in their original language the last time. Translate every one of them into natural ${L}: no word of the original language may remain except names and sound words, and no romanization.`;
  const leftNote = () => (KO() ? LEFT_NOTE_KO : leftNoteG(LI().name));
  const isContext = () => S.style === 'context';
  // Retired model → Google's replacement; applied at startup so saved settings don't 404
  const RETIRED = {
    'gemini-2.0-flash': 'gemini-3.6-flash', 'gemini-2.0-flash-001': 'gemini-3.6-flash',
    'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite', 'gemini-2.0-flash-lite-001': 'gemini-3.5-flash-lite',
    'gemini-3-pro-preview': 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite-preview': 'gemini-3.5-flash-lite',
    'gemini-2.5-flash-preview-05-20': 'gemini-2.5-flash', 'gemini-2.5-flash-preview-09-2025': 'gemini-2.5-flash',
    'gemini-2.5-flash-lite-preview-09-2025': 'gemini-2.5-flash-lite',
    'gemini-2.5-pro-preview-03-25': 'gemini-2.5-pro', 'gemini-2.5-pro-preview-05-06': 'gemini-2.5-pro', 'gemini-2.5-pro-preview-06-05': 'gemini-2.5-pro'
  };
  const liveModel = m => RETIRED[String(m).replace(/^models\//, '')] || m;

  // Display language (Korean / English / Japanese / Spanish / Brazilian Portuguese).
  // Code text is English; in the other languages it is swapped through the tables below (UI_KO, UI_TR). ${} marks where a value goes, $1 $2 on the other side put it back; plurals are separate rows.
  // Independent of the translation language (S.lang). User material (titles, lyrics, examples) carries data-sko-raw and is left alone
  function detectUi() {
    let l = '';
    try { l = String((Spicetify.Locale && Spicetify.Locale.getLocale && Spicetify.Locale.getLocale()) || document.documentElement.lang || navigator.language || ''); } catch (e) {}
    return !l || /^ko\b/i.test(l) ? 'ko' : /^ja\b/i.test(l) ? 'ja' : /^es\b/i.test(l) ? 'es' : /^pt\b/i.test(l) ? 'pt-BR' : 'en';
  }
  // Language choices for the two selects; add a line to offer a new language.
  // Display language needs a column in UI_TR and a line in UI_LOC; translation language needs a prompt and store. Names use each language's own script
  const UI_LANGS = [['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['es', 'Español'], ['pt-BR', 'Português (Brasil)']];
  const UI_LOC = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', es: 'es-419', 'pt-BR': 'pt-BR' }; // Dates and numbers
  const uiOk = l => Object.prototype.hasOwnProperty.call(UI_LOC, l);
  // Translation languages: code → name used in prompts (name), name shown in the select (native), Korean name for guides (ko), name in the other display languages (in), Google code (gtl).
  // script: 'hangul' / 'latin' / 'ja'. Korean and English have their own prompts; the rest use shared core rules + LANG_PROFILE
  const LANG_INFO = {
    ko: { name: 'Korean', native: '한국어', ko: '한국어', in: { ja: '韓国語', es: 'coreano', 'pt-BR': 'coreano' }, dl: 'KO', gtl: 'ko', script: 'hangul' },
    en: { name: 'English', native: 'English', ko: '영어', in: { ja: '英語', es: 'inglés', 'pt-BR': 'inglês' }, dl: 'EN-US', gtl: 'en', script: 'latin' },
    ja: { name: 'Japanese', native: '日本語', ko: '일본어', in: { ja: '日本語', es: 'japonés', 'pt-BR': 'japonês' }, dl: 'JA', gtl: 'ja', script: 'ja' },
    es: { name: 'Spanish', native: 'Español', ko: '스페인어', in: { ja: 'スペイン語', es: 'español', 'pt-BR': 'espanhol' }, dl: 'ES', gtl: 'es', script: 'latin' },
    'pt-BR': { name: 'Brazilian Portuguese', native: 'Português (Brasil)', ko: '포르투갈어(브라질)', in: { ja: 'ポルトガル語 (ブラジル)', es: 'portugués (Brasil)', 'pt-BR': 'português (Brasil)' }, dl: 'PT-BR', gtl: 'pt', script: 'latin' }
  };
  const TR_LANGS = Object.keys(LANG_INFO).map(k => [k, LANG_INFO[k].native]);
  // Settings text that differs per translation language, and the Display tab preview translation
  const LANG_UI = {
    ko: { toast: 'Translates into Korean', note: '', free: '' },
    en: { toast: 'Translates into English (non-English songs only)', note: 'With English, only non-English lines are translated; English lines stay as they are. ', free: 'Rewritten naturally, the way an English song lyric would read.' },
    ja: { toast: 'Translates into Japanese (non-Japanese lines only)', note: 'With 日本語, only non-Japanese lines are translated; Japanese lines stay as they are. ', free: 'Rewritten naturally, the way a Japanese song lyric would read.' },
    es: { toast: 'Translates into Spanish (non-Spanish lines only)', note: 'With Español, only non-Spanish lines are translated; Spanish lines stay as they are. ', free: 'Rewritten naturally, the way a Spanish-language song lyric would read.' },
    'pt-BR': { toast: 'Translates into Brazilian Portuguese (non-Portuguese lines only)', note: 'With Português (Brasil), only non-Portuguese lines are translated; Portuguese lines stay as they are. ', free: 'Rewritten naturally, the way a Brazilian song lyric would read.' }
  };
  const LU = () => LANG_UI[S.lang] || LANG_UI.ko;
  const langOk = l => Object.prototype.hasOwnProperty.call(LANG_INFO, l);
  const LI = () => LANG_INFO[S.lang] || LANG_INFO.ko;
  // A translation language's name in the display language
  const langName = k => { const x = LANG_INFO[k]; return S.ui === 'ko' ? x.ko : (x.in && x.in[S.ui]) || x.name; };
  const KO = () => S.lang === 'ko';
  // Languages other than Korean and English (shared core rules + language profile)
  const GEN = () => !KO() && !EN();
  // Latin-script languages (English, Spanish, Portuguese): lines already in that language are detected by words and skipped
  const LATIN_T = () => LI().script === 'latin';
  // Plural helper: pl(n, 'line', 'lines')
  const pl = (n, one, many) => (String(n) === '1' ? one : many);
  const UI_KO = [
    ['Google Translate', 'Google 번역'],
    ['No key needed. Fast, but close to a literal translation', '키 없이 사용, 빠르지만 직역에 가까움'],
    ['OpenAI-compatible AI', 'OpenAI 호환 AI'],
    ['Create the key on that service’s website. Picking the model with “Load list” is the easy way.', '키는 그 서비스 사이트에서 만들어요. 모델은 “목록 불러오기”로 고르면 편해요.'],
    ['This is a server on your computer, so the key can stay empty. Start the server first.', '이 컴퓨터의 서버라 키는 비워도 돼요. 서버를 먼저 켜 두세요.'],
    ['e.g. claude-haiku-4-5', '예: claude-haiku-4-5'],
    ['e.g. gemini-2.5-flash', '예: gemini-2.5-flash'],
    ['Choose a model', '모델 선택'],
    ['Type a model name…', '직접 입력…'],
    ['Model list', '모델 목록'],
    ['Create a key in the Anthropic Console. You pay for what you use.', 'Anthropic 콘솔에서 키를 만들어요. 쓴 만큼 요금이 나가요.'],
    ['e.g. gpt-4.1-mini', '예: gpt-4.1-mini'],
    ['e.g. openai/gpt-4.1-mini', '예: openai/gpt-4.1-mini'],
    ['e.g. deepseek-chat', '예: deepseek-chat'],
    ['Custom API', '커스텀 API'],
    ['Enter your API server’s address. Any server that uses the OpenAI style (chat/completions) works. Use that service’s own key and model.', '커스텀 API 서버 주소를 넣어요. OpenAI 방식(chat/completions)을 쓰는 서버면 돼요. 키와 모델은 그 서비스 것을 써요.'],
    ['Context', '문맥'],
    ['Free', '의역'],
    ['Literal', '직역'],
    ['Reads the whole song and conveys what lines really mean, in plain words.', '곡 전체를 보고 속뜻까지 알기 쉽게 옮겨요.'],
    ['Rewritten naturally, the way a Korean song lyric would read.', '한국 노래 가사처럼 자연스럽게 바꿔 써요.'],
    ['Keeps the original words and expressions as much as possible.', '원문의 단어와 표현을 최대한 살려 옮겨요.'],
    ['You were using mode A, so the translation style was switched to “Context”', 'A 방식을 쓰고 있어서 번역 스타일을 ‘문맥’으로 바꿨어요'],
    ['engine info', '엔진 정보가'],
    ['API key', 'API 키'],
    ['model name', '모델 이름이'],
    ['Usage limit exceeded (429). Try again in a moment or add another key', '사용 한도를 넘었어요 (429). 잠시 뒤에 다시 하거나 다른 키를 넣어 보세요'],
    ['Limit exceeded', '사용 한도 초과'],
    ['The API key is not valid (400)', 'API 키가 올바르지 않아요 (400)'],
    ['API key error', 'API 키 오류'],
    ['Not available in this region (403)${}', '이 지역에서는 쓸 수 없어요 (403)$1'],
    ['Unsupported region', '지원하지 않는 지역'],
    ['This API key can’t be used (${})${}', '이 API 키로는 쓸 수 없어요 ($1)$2'],
    ['Model not found (${}). Choose another model in settings', '모델을 찾을 수 없어요 ($1). 설정에서 다른 모델을 고르세요'],
    ['Model not found', '모델을 찾을 수 없음'],
    ['Request error (400)${}', '요청 오류 (400)$1'],
    ['Request error', '요청 오류'],
    ['The Gemini server is busy (503). Please try again in a moment', 'Gemini 서버가 바빠요 (503). 잠시 뒤에 다시 해 주세요'],
    ['Server busy', '서버가 바쁨'],
    ['Gemini server error (${})', 'Gemini 서버 오류 ($1)'],
    ['Server error', '서버 오류'],
    ['The response was too long and got cut off (MAX_TOKENS)', '응답이 너무 길어서 중간에 끊겼어요 (MAX_TOKENS)'],
    ['Response cut off', '응답이 잘림'],
    ['Blocked by the safety filter (${})', '안전 필터에 걸렸어요 ($1)'],
    ['Safety filter', '안전 필터에 걸림'],
    ['Blocked by the recitation filter (RECITATION)', '인용 필터에 걸렸어요 (RECITATION)'],
    ['Recitation filter', '인용 필터에 걸림'],
    ['Response stopped: ', '응답 중단: '],
    ['Response interrupted', '응답이 끊김'],
    ['No API key', 'API 키 없음'],
    ['Connection failed', '연결 실패'],
    ['No response', '응답 없음'],
    ['Empty response', '응답이 비어 있음'],
    ['Authentication failed', '인증 실패'],
    ['Request blocked (', '요청이 차단됐어요 ('],
    ['Request blocked', '요청이 차단됨'],
    ['No response from Gemini (${} s). Please try again in a moment', 'Gemini 응답이 없어요 ($1초). 잠시 뒤에 다시 해 주세요'],
    ['Can’t connect to Gemini (network)', 'Gemini에 연결할 수 없어요 (네트워크)'],
    [' (all ${} keys)', ' (키 $1개 모두)'],
    ['Couldn’t get the model list', '모델 목록을 받지 못했어요'],
    ['No ${}', '$1 없어요'],
    ['No model', '모델 없음'],
    [' · Reviewing…', ' · 검수 중…'],
    [' · Review fixed ${} line', ' · 검수 $1줄 고침'],
    [' · Review fixed ${} lines', ' · 검수 $1줄 고침'],
    [' · Review: nothing to fix', ' · 검수: 고칠 곳 없음'],
    ['${} · Review failed (${})', '$1 · 검수 실패 ($2)'],
    ['Reviewing…', '검수 중…'],
    ['Review: nothing to fix', '검수: 고칠 곳 없음'],
    ['Review fixed ${} line', '검수 $1줄 고침'],
    ['Review fixed ${} lines', '검수 $1줄 고침'],
    ['Review failed (${})', '검수 실패 ($1)'],
    ['Couldn’t fix ${} line still left as in the original', '원문 그대로인 $1줄은 못 고침'],
    ['Couldn’t fix ${} lines still left as in the original', '원문 그대로인 $1줄은 못 고침'],
    ['Retranslating ${} missing line…', '빠진 $1줄 다시 번역 중…'],
    ['Retranslating ${} missing lines…', '빠진 $1줄 다시 번역 중…'],
    ['Retranslating ${} missing chunk…', '빠진 $1조각 다시 번역 중…'],
    ['Retranslating ${} missing chunks…', '빠진 $1조각 다시 번역 중…'],
    ['No AI engine available for review', '검수할 AI 엔진이 없어요'],
    ['No translation came back', '번역 결과가 없어요'],
    ['This engine no longer exists', '없어진 엔진이에요'],
    ['No engine', '엔진 없음'],
    ['Unexpected Google response format', 'Google 응답 형식 오류'],
    ['Google request failed', 'Google 요청 실패'],
    ['The API key is not valid (401)${}', 'API 키가 올바르지 않아요 (401)$1'],
    ['The translation API is turned off for this key’s project (403)${}', '이 키의 프로젝트에서 번역 API 가 꺼져 있어요 (403)$1'],
    ['API needs to be enabled', 'API 사용 설정 필요'],
    ['This API key can’t be used (403)${}', '이 API 키로는 쓸 수 없어요 (403)$1'],
    ['Usage limit used up, or billing is required (${})${}', '사용 한도를 다 썼거나 결제가 필요해요 ($1)$2'],
    ['Usage limit exceeded (429). Try again in a moment or add another key${}', '사용 한도를 넘었어요 (429). 잠시 뒤에 다시 하거나 다른 키를 넣어 보세요$1'],
    ['Model not found${}. Check the model name${}', '모델을 찾을 수 없어요$1. 모델 이름을 확인해 주세요$2'],
    ['Address not found (404). Check the address again${}', '주소를 찾을 수 없어요 (404). 주소를 다시 확인해 주세요$1'],
    ['Address not found', '주소를 찾을 수 없음'],
    ['The request is too large (413)', '보내는 내용이 너무 커요 (413)'],
    ['Request error (${})${}', '요청 오류 ($1)$2'],
    ['The server is busy (${}). Please try again in a moment', '서버가 바빠요 ($1). 잠시 뒤에 다시 해 주세요'],
    ['Server error (${})${}', '서버 오류 ($1)$2'],
    ['Can’t connect. Check your internet connection or the address', '연결할 수 없어요. 인터넷 연결이나 주소를 확인해 주세요'],
    ['Can’t connect to the server on this computer. Check that the server is running and that browser access (CORS) is allowed', '이 컴퓨터의 서버에 연결할 수 없어요. 서버가 켜져 있는지, 브라우저 접속 허용(CORS) 설정이 됐는지 확인해 주세요'],
    ['The response was too long and got cut off', '응답이 너무 길어서 중간에 끊겼어요'],
    ['Blocked by the safety filter', '안전 필터에 걸렸어요'],
    ['No response (${} s). Please try again in a moment', '응답이 없어요 ($1초). 잠시 뒤에 다시 해 주세요'],
    ['Unexpected server response format', '서버 응답 형식 오류'],
    ['No response (15 s)', '응답이 없어요 (15초)'],
    ['Not an AI engine', 'AI 엔진이 아니에요'],
    ['Waiting', '대기 중'],
    ['spicy-ko2 translate: another lyrics-translation extension is also on. Translations may show twice, or the line spacing may be off.', 'spicy-ko2 translate: 다른 가사 번역 확장이 같이 켜져 있어요. 번역이 두 번 보이거나 줄 간격이 어긋날 수 있어요.'],
    ['Couldn’t translate', '번역하지 못했어요'],
    ['Translating…', '번역중…'],
    [' · ${} line couldn’t be translated', ' · $1줄은 번역하지 못함'],
    [' · ${} lines couldn’t be translated', ' · $1줄은 번역하지 못함'],
    ['Done (${})${}', '완료 ($1)$2'],
    ['Error — ', '오류 — '],
    ['This song doesn’t need translation', '번역이 필요 없는 곡이에요'],
    ['Playing on another device, so no translation', '다른 기기에서 재생 중이라 번역하지 않아요'],
    ['Nothing is playing', '재생 중인 곡이 없어요'],
    ['Turn on a translation engine first', '먼저 번역 엔진을 켜 주세요'],
    ['This is not a song, so there is nothing to translate', '노래가 아니라서 번역할 내용이 없습니다'],
    ['Already translating', '이미 번역 중이에요'],
    ['Open the lyrics view and press again once the lyrics are showing', '가사 화면을 열어 가사가 보일 때 다시 눌러 주세요'],
    ['Not a JSON file', 'JSON 파일이 아니에요'],
    ['Not a backup file from this extension', '이 확장 프로그램의 백업 파일이 아니에요'],
    ['Engines', '엔진'],
    ['Display', '표시'],
    ['✗ ', '✗ '],
    ['tab:Library', '저장'],
    ['‘${}’ has no ${}. Add it, or turn on another engine.', '‘$1’ 엔진에 $2 없어요. 넣거나 다른 엔진을 켜 주세요.'],
    ['No engine is turned on. Turn on at least one to translate.', '켜진 엔진이 없어요. 하나 이상 켜야 번역돼요.'],
    ['Deleted the saved translation of the current song', '현재 곡의 저장된 번역을 지웠어요'],
    ['Deleted all saved translations', '저장된 번역을 모두 지웠어요'],
    ['Translation engines', '번역 엔진'],
    ['Used in order from the top. Drag the handle to reorder.', '위에서부터 차례로 써요. 손잡이를 끌어 순서를 바꿔요.'],
    ['Drag to reorder', '끌어서 순서 바꾸기'],
    ['Reorder ${} (Up/Down arrow keys)', '$1 순서 바꾸기 (위/아래 방향키)'],
    ['Edit ${}', '$1 편집'],
    ['Edit', '편집'],
    ['Use ${}', '$1 사용'],
    ['Add engine', '엔진 추가'],
    ['You can have up to ${} AI engines.', 'AI 엔진은 $1개까지예요.'],
    ['Gemini, Claude, GPT and more. You can add the same service more than once.', 'Gemini·Claude·GPT 등. 같은 서비스를 여러 개 넣어도 돼요.'],
    ['Translate only when playing on this computer', '이 컴퓨터에서 들을 때만'],
    ['This computer', '이 컴퓨터'],
    ['Another device', '다른 기기'],
    ['Unknown', '알 수 없음'],
    [' (if unknown, it translates as usual)', ' (알 수 없으면 평소처럼 번역해요)'],
    ['Does not translate when another device, like a phone, is playing. Now: ${}${}', '휴대폰 등 다른 기기에서 틀면 번역하지 않아요. 지금: $1$2'],
    ['OK', '정상'],
    ['Key error', '키 오류'],
    ['tokens', '토큰'],
    ['requests', '요청'],
    ['Remaining ${}: ${} / ${}', '남은 $1 $2 / $3'],
    ['≈ ', '약 '],
    ['Tokens ${}${}', '토큰 $1$2'],
    ['Per song ${}${}', '곡당 $1$2'],
    ['${} songs · about ${} tokens per song', '곡 $1개 · 곡당 약 $2토큰'],
    ['${} songs · about ${} characters per song', '곡 $1개 · 곡당 약 $2자'],
    ['${} songs · about ≈ ${} tokens per song', '곡 $1개 · 곡당 약 $2토큰 (추정)'],
    ['${} key has problems', '키 $1개 문제'],
    ['${} keys have problems', '키 $1개 문제'],
    ['${} key', '키 $1개'],
    ['${} keys', '키 $1개'],
    ['${}% used (${})', '$1% 사용 ($2)'],
    ['No limit info', '한도 정보 없음'],
    ['This service doesn’t report its remaining limit', '이 서비스는 남은 한도를 알려 주지 않아요'],
    ['Off', '꺼짐'],
    ['No key', '키 없음'],
    ['No info', '정보 없음'],
    ['Skipped: no ${}. Add it under “Edit”.', '$1 없어서 건너뛰어요. “편집”에서 넣어 주세요.'],
    ['Model changed', '모델 변경'],
    ['That model has been retired, so it was switched: ${} → ${}', '끝난 모델이라 바꿨어요: $1 → $2'],
    ['Error', '오류'],
    ['${} key was rejected. Check the keys under “Edit”.', '키 $1개가 거절됐어요. “편집”에서 키를 확인해 주세요.'],
    ['${} keys were rejected. Check the keys under “Edit”.', '키 $1개가 거절됐어요. “편집”에서 키를 확인해 주세요.'],
    ['Cooling down', '쉬는 중'],
    ['Retries in ${} s${}', '$1초 뒤 다시 써요$2'],
    ['Some keys have problems', '일부 키 문제'],
    ['Near limit', '한도 근처'],
    ['Ready', '준비됨'],
    [' · ${} failed', ' · 실패 $1회'],
    ['${} request${}', '요청 $1회$2'],
    ['${} requests${}', '요청 $1회$2'],
    ['Tokens ${}${} (in ${} · out ${})', '토큰 $1$2 (입력 $3 · 출력 $4)'],
    ['Remaining ${}: ${} / ${} · as of ${}', '남은 $1 $2 / $3 · $4 기준'],
    ['Not used yet', '아직 안 씀'],
    ['Key ${} ${}', '키 $1 $2'],
    ['No requests yet today.', '오늘은 아직 요청하지 않았어요.'],
    ['Cooling down · retries in ${} s${}', '쉬는 중 · $1초 뒤 다시 써요$2'],
    ['Usage today', '오늘 사용량'],
    ['Edit ▴', '편집 ▴'],
    ['Edit ▾', '편집 ▾'],
    ['Close', '닫기'],
    ['This is the built-in engine that needs no key, so there is nothing to set.', '키 없이 쓰는 기본 엔진이라 설정할 게 없어요.'],
    ['The address isn’t valid. It must start with https:// (a server on this computer can also use http://localhost)', '주소가 올바르지 않아요. https:// 로 시작해야 해요 (이 컴퓨터의 서버는 http://localhost 도 돼요)'],
    ['Enter the server address', '서버 주소를 넣어 주세요'],
    ['AI service', 'AI 서비스'],
    ['Name', '이름'],
    ['Engine name', '엔진 이름'],
    ['The server must allow this app to connect. For example, for Ollama add ${} to OLLAMA_ORIGINS and restart it.', '서버가 이 앱의 접속을 허용해야 해요. 예: Ollama는 OLLAMA_ORIGINS에 $1 를 넣고 다시 켜요.'],
    ['e.g. https://example.com/v1', '예: https://example.com/v1'],
    ['Server address', '서버 주소'],
    [' (can be empty)', ' (비워도 돼요)'],
    [' · ${} key', ' · 키 $1개'],
    [' · ${} keys', ' · 키 $1개'],
    ['Show', '보기'],
    ['Hide', '숨기기'],
    ['Get a key ↗', '키 받기 ↗'],
    ['Get a key', '키 받기'],
    ['Fetches the models this service offers', '서비스에서 쓸 수 있는 모델 목록을 받아와요'],
    ['Load list', '목록 불러오기'],
    ['Gemini model', 'Gemini 모델'],
    ['Enter the API key first', 'API 키를 먼저 넣어 주세요'],
    ['Loading the model list…', '모델 목록을 불러오는 중…'],
    ['No models available', '사용 가능한 모델이 없어요'],
    ['Loaded ${} model', '모델 $1개를 불러왔어요'],
    ['Loaded ${} models', '모델 $1개를 불러왔어요'],
    ['Couldn’t load the model list: ', '모델 목록을 불러오지 못했어요: '],
    ['Model', '모델'],
    ['Model name', '모델 이름'],
    ['Loaded ${} model.', '모델 $1개를 불러왔어요.'],
    ['Loaded ${} models.', '모델 $1개를 불러왔어요.'],
    ['The model list is empty. Type a name instead.', '모델 목록이 비어 있어요. 이름을 직접 써 주세요.'],
    ['Slow · safe for limits', '느림 · 한도에 안전'],
    ['Normal', '보통'],
    ['Fast · may hit limits', '빠름 · 한도에 잘 걸림'],
    ['Concurrent requests', '동시 요청 수'],
    [' · default', ' · 기본'],
    ['1 (${})', '1개 ($1)'],
    ['2 (${})', '2개 ($1)'],
    ['3 (${})', '3개 ($1)'],
    ['1 · default (${})', '1개 · 기본 ($1)'],
    ['2 · default (${})', '2개 · 기본 ($1)'],
    ['3 · default (${})', '3개 · 기본 ($1)'],
    ['How many requests are sent at once when a long song is split up. Lower it if your limit is low. Doesn’t apply to the Context style.', '긴 곡을 나눠 보낼 때 한 번에 보내는 수예요. 한도가 낮으면 줄이세요. 문맥 스타일은 해당 없어요.'],
    ['Test connection', '연결 테스트'],
    ['Enter the model name', '모델 이름을 넣어 주세요'],
    ['Testing…', '테스트 중…'],
    ['Failed', '실패'],
    [' · all ${} keys', ' · 키 $1개 모두'],
    ['✓ Connected${} (${})', '✓ 연결 성공$1 ($2)'],
    ['Only ${} of ${} keys connect — ${}', '키 $2개 중 $1개만 연결돼요 — $3'],
    ['Add', '추가'],
    ['Engine saved', '엔진을 저장했어요'],
    ['Engine added (at the bottom of the list; drag to reorder)', '엔진을 추가했어요 (목록 맨 아래, 끌어서 순서를 바꿀 수 있어요)'],
    ['Delete', '삭제'],
    ['Press again to delete', '한 번 더 눌러 삭제'],
    ['Engine deleted', '엔진을 삭제했어요'],
    ['This engine’s settings and keys will be erased. Saved translations stay.', '이 엔진의 설정과 키가 지워져요. 저장된 번역은 남아요.'],
    ['Advanced (name · concurrent requests)', '고급 설정 (이름 · 동시 요청)'],
    ['Name (auto if empty)', '이름 (비우면 자동)'],
    ['Service', '서비스'],
    ['Separate several keys with commas. If one key is blocked, the next is used. Stored only on this computer.', '여러 개면 쉼표로. 한 키가 막히면 다음 키를 써요. 이 컴퓨터에만 저장돼요.'],
    ['Rewritten naturally, the way an English song lyric would read.', '영어 노래 가사처럼 자연스럽게 바꿔 써요.'],
    ['Same line, compared (selected style)', '같은 문장으로 비교 (선택한 스타일)'],
    ['Translation style', '번역 스타일'],
    ['Translate to', '번역 언어'],
    ['Review', '검수'],
    ['UI', '화면'],
    ['Don’t translate ad-lib lines', '추임새는 그대로 두기'],
    ['Look up Korean spellings of names', '이름 한글 표기 찾기'],
    ['Looks up how this song’s artists and producers are written in Korean on Wikidata.', '이 곡의 가수·제작자 이름을 위키데이터에서 찾아요.'],
    ['Test', '테스트'],
    ['Lines like “Yeah”, “Oh” or “Ha ha” are left as they are.', 'Yeah, Oh 같은 줄은 번역하지 않아요.'],
    ['Fixes awkward lines in one more pass after translating (1 extra request)', '어색한 줄을 한 번 더 고쳐요. 요청이 1번 늘어요.'],
    ['Translate into', '번역 언어'],
    ['Language', '언어'],
    ['Today', '오늘'],
    ['Yesterday', '어제'],
    ['Choose your languages', '언어를 골라 주세요'],
    ['Picked to match your Spotify language. Close this and it won’t appear again.', 'Spotify 언어를 보고 골라 뒀어요. 닫으면 다시 뜨지 않아요.'],
    ['You can change languages at the top right', '언어는 오른쪽 위 탭 줄에서 바꿀 수 있어요'],
    ['Translates into English (non-English songs only)', '영어로 번역해요 (영어가 아닌 노래만)'],
    ['Translates into Korean', '한국어로 번역해요'],
    ['Translates into Japanese (non-Japanese lines only)', '일본어로 번역해요 (일본어가 아닌 줄만)'],
    ['Translates into Spanish (non-Spanish lines only)', '스페인어로 번역해요 (스페인어가 아닌 줄만)'],
    ['Translates into Brazilian Portuguese (non-Portuguese lines only)', '포르투갈어(브라질)로 번역해요 (포르투갈어가 아닌 줄만)'],
    ['With 日本語, only non-Japanese lines are translated; Japanese lines stay as they are. Each language keeps its own saved translations.', '日本語는 일본어가 아닌 줄만 번역하고, 일본어 줄은 그대로 둬요. 언어마다 번역 기록이 따로 저장돼요.'],
    ['With Español, only non-Spanish lines are translated; Spanish lines stay as they are. Each language keeps its own saved translations.', 'Español은 스페인어가 아닌 줄만 번역하고, 스페인어 줄은 그대로 둬요. 언어마다 번역 기록이 따로 저장돼요.'],
    ['With Português (Brasil), only non-Portuguese lines are translated; Portuguese lines stay as they are. Each language keeps its own saved translations.', 'Português (Brasil)는 포르투갈어가 아닌 줄만 번역하고, 포르투갈어 줄은 그대로 둬요. 언어마다 번역 기록이 따로 저장돼요.'],
    ['Rewritten naturally, the way a Japanese song lyric would read.', '일본 노래 가사처럼 자연스럽게 바꿔 써요.'],
    ['Rewritten naturally, the way a Spanish-language song lyric would read.', '스페인어 노래 가사처럼 자연스럽게 바꿔 써요.'],
    ['Rewritten naturally, the way a Brazilian song lyric would read.', '브라질 노래 가사처럼 자연스럽게 바꿔 써요.'],
    ['Language to translate lyrics into', '가사를 번역할 언어'],
    ['With English, only non-English lines are translated; English lines are left as they are.', 'English는 영어가 아닌 줄만 번역하고, 영어 줄은 그대로 둬요.'],
    ['Each language keeps its own saved translations.', '언어마다 번역 기록이 따로 저장돼요.'],
    ['With English, only non-English lines are translated; English lines stay as they are. Each language keeps its own saved translations.', 'English는 영어가 아닌 줄만 번역하고, 영어 줄은 그대로 둬요. 언어마다 번역 기록이 따로 저장돼요.'],
    ['Each language keeps its own saved translations. Switching leaves the other language’s records untouched.', '언어마다 번역 기록이 따로 저장돼요. 바꿔도 다른 언어의 기록은 그대로예요.'],
    ['Options', '옵션'],
    ['Style and review apply to AI engines only. Retranslating includes a review.', '스타일과 검수는 AI 엔진에만 적용돼요. 재번역은 검수까지 해요.'],
    ['Advanced', '고급'],
    ['Dark background', '어두운 배경'],
    ['Light background', '밝은 배경'],
    ['Translation text', '번역 글자'],
    ['Lyrics view', '가사 화면'],
    ['Dark', '어둡게'],
    ['Light', '밝게'],
    ['Line spacing', '줄 간격'],
    ['Spicy’s original spacing.', 'Spicy는 원래 간격이에요.'],
    ['Default', '기본'],
    ['Wide', '넓게'],
    ['Wider', '더 넓게'],
    ['Slightly wide', '조금 넓게'],
    ['Shift + click: settings', 'Shift+클릭: 설정'],
    ['Translation button', '번역 버튼'],
    ['The on/off button at the bottom right of the lyrics view.', '가사 화면 오른쪽 아래 켜기·끄기 버튼이에요.'],
    ['Always', '항상'],
    ['On mouse hover', '마우스 올릴 때'],
    ['Hidden', '숨김'],
    ['Shown', '표시'],
    ['Text size', '글자 크기'],
    ['Scales with the size of the original text.', '원문 크기에 맞춰 커져요.'],
    ['Large', '크게'],
    ['Larger', '더 크게'],
    ['Brightness', '밝기'],
    ['Brightness of the translation on the line being sung.', '지금 부르는 줄의 번역 밝기예요.'],
    ['Bright', '밝게'],
    ['Brighter', '더 밝게'],
    ['Nearby blur', '앞뒤 흐림'],
    ['Blurs the lyrics before and after the current line so it stands out.', '지금 줄이 잘 보이게 앞뒤 가사를 더 흐리게 해요.'],
    ['Strong', '강하게'],
    ['Stronger', '더 강하게'],
    ['Saved songs', '저장된 곡'],
    ['Saved size (approx.)', '저장된 용량 (약)'],
    ['Search by song title or artist', '곡 제목이나 가수 검색'],
    ['Search saved lyrics', '저장된 가사 검색'],
    ['Show more', '더 보기'],
    ['Show the saved songs list', '저장된 곡 목록 보기'],
    ['No saved translations yet.\nTranslate a song with the translation button in the lyrics view and it will show up here.', '아직 저장된 번역이 없어요.\n가사 화면의 번역 버튼으로 곡을 번역하면 여기에 쌓여요.'],
    ['lines', '줄'],
    ['Edited ${} line', '수정 $1줄'],
    ['Edited ${} lines', '수정 $1줄'],
    ['Untitled', '제목 없음'],
    ['View lyrics of ${}', '$r1 가사 보기'],
    ['Playing', '재생 중'],
    ['Play this song', '이 곡 재생'],
    ['Pause', '일시정지'],
    ['Resume', '이어서 재생'],
    ['Couldn’t play this song', '이 곡을 재생하지 못했어요'],
    ['Once more', '한 번 더'],
    ['Delete saved translation of ${}', '$r1 저장된 번역 삭제'],
    ['Show more of ${}', '$r1 더 보기'],
    ['Hide the list', '목록 접기'],
    [' · ${} song', ' · $1곡'],
    [' · ${} songs', ' · $1곡'],
    ['Show the saved songs list${}', '저장된 곡 목록 보기$1'],
    ['Loading…', '불러오는 중…'],
    ['No songs match “${}”.', '“$r1”에 맞는 곡이 없어요.'],
    ['Most recently translated · ${} song', '최근 번역한 순 · $1곡'],
    ['Most recently translated · ${} songs', '최근 번역한 순 · $1곡'],
    ['Show more (${} more song)', '더 보기 ($1곡 남음)'],
    ['Show more (${} more songs)', '더 보기 ($1곡 남음)'],
    ['Deleted the saved translation', '저장된 번역을 삭제했어요'],
    ['← Back to list', '← 목록으로'],
    ['Copy', '복사'],
    ['Copied', '복사했어요'],
    ['Couldn’t copy', '복사하지 못했어요'],
    ['Google Translate (no key, translation only)', 'Google 번역 (키 없음, 번역 전용)'],
    ['DeepL (key needed, translation only)', 'DeepL (키 필요, 번역 전용)'],
    ['added', '추가됨'],
    ['Free web translation, no key needed. Translation only (no styles or review).', '키 없이 쓰는 무료 웹 번역이에요. 번역 전용이라 스타일과 검수는 적용되지 않아요.'],
    ['Takes this engine out of the list. You can add it back with “Add engine”. Saved translations stay.', '이 엔진을 목록에서 뺍니다. “엔진 추가”로 다시 넣을 수 있어요. 저장된 번역은 그대로 남아요.'],
    ['Gemini, Claude, GPT, DeepL and more. You can add the same AI service more than once.', 'Gemini, Claude, GPT, DeepL 등. 같은 AI 서비스를 여러 번 추가할 수 있어요.'],
    ['Needs a key. Goes through a relay server. Natural everyday translation', '키가 필요해요. 중계 서버를 거쳐요. 자연스러운 일상 번역'],
    ['Not agreed', '동의 안 함'],
    ['Skipped: you haven’t agreed to the relay notice. Open “Edit” and agree first.', '중계 서버 안내에 동의하지 않아서 건너뛰어요. “편집”에서 먼저 동의해 주세요.'],
    ['Relay address', '중계 서버 주소'],
    ['Put {url} where the DeepL address goes. Leave empty to use the Spicetify public relay.', 'DeepL 주소가 들어갈 자리에 {url}을 넣어 주세요. 비워 두면 Spicetify 공용 중계 서버를 써요.'],
    ['Use my own relay server', '직접 만든 중계 서버 쓰기'],
    ['I agree that my lyric lines and DeepL key go through the Spicetify public relay', '가사 줄과 DeepL 키가 Spicetify 공용 중계 서버를 지나가는 것에 동의해요'],
    ['I agree that my lyric lines and DeepL key go through the relay I entered', '가사 줄과 DeepL 키가 입력한 중계 서버를 지나가는 것에 동의해요'],
    ['Your lyric lines and your DeepL key go through the relay address you entered. Song title and artist are not sent.', '가사 줄과 DeepL 키가 입력한 중계 서버 주소를 지나가요. 곡 제목과 가수는 보내지 않아요.'],
    ['Your lyric lines and your DeepL key go through the Spicetify public relay (cors-proxy.spicetify.app), a server run by someone else, not by this extension. Song title and artist are not sent. It cannot be turned on without this.', '가사 줄과 DeepL 키가 Spicetify 공용 중계 서버(cors-proxy.spicetify.app)를 지나가요. 이 확장이 아니라 다른 사람이 운영하는 서버예요. 곡 제목과 가수는 보내지 않아요. 이 내용에 동의해야 켤 수 있어요.'],
    ['A free key (ending in :fx) is available with a DeepL API Free plan. Stored only on this computer.', 'DeepL API Free 요금제에서 무료 키(:fx로 끝남)를 받을 수 있어요. 이 컴퓨터에만 저장돼요.'],
    ['Agree to the notice first', '안내에 먼저 동의해 주세요'],
    ['The relay address must start with https:// and contain {url}', '중계 서버 주소는 https://로 시작하고 {url}이 들어 있어야 해요'],
    ['DeepL is on', 'DeepL을 켰어요'],
    ['DeepL saved', 'DeepL을 저장했어요'],
    ['${} characters', '$1자'],
    ['${} characters sent', '$1자 보냄'],
    ['This translator has no styles', '이 번역기에는 스타일이 없어요'],
    ['DeepL did not answer in time', 'DeepL이 제때 답하지 않았어요'],
    ['Can’t connect to DeepL through your relay address', '입력한 중계 서버 주소로 DeepL에 연결할 수 없어요'],
    ['Can’t connect to DeepL through the Spicetify relay server', 'Spicetify 중계 서버로 DeepL에 연결할 수 없어요'],
    ['This key belongs to the other DeepL address', '이 키는 다른 DeepL 주소용이에요'],
    ['DeepL usage limit used up (456)${}', 'DeepL 사용 한도를 다 썼어요 (456)$1'],
    ['Unexpected DeepL response', 'DeepL 응답 형식이 이상해요'],
    ['DeepL returned a different number of lines', 'DeepL이 줄 수가 다른 결과를 돌려줬어요'],
    ['DeepL request failed', 'DeepL 요청에 실패했어요'],
    ['Rename', '이름 바꾸기'],
    ['Refresh list', '목록 새로고침'],
    ['Separate several keys with commas · stored only on this computer', '여러 개는 쉼표로 구분 · 이 컴퓨터에만 저장'],
    ['How many requests go at once when a long song is split · lower it if your limit is low · doesn’t apply to the Context style', '긴 곡을 나눠 보낼 때 한 번에 보내는 수 · 한도가 낮으면 줄이세요 · 문맥 스타일에는 적용되지 않아요'],
    ['Doesn’t apply to the Context style.', '문맥 스타일에는 적용되지 않아요.'],
    ['Today ${} request', '오늘 $1회'],
    ['Today ${} requests', '오늘 $1회'],
    ['Used in order from the top', '위에서부터 차례로 사용'],
    ['Delete engine', '엔진 삭제'],
    ['Checking the key…', '키 확인 중…'],
    ['Not connected · ${}', '연결 안 됨 · $1'],
    ['Delete this engine?', '이 엔진을 삭제할까요?'],
    ['Saved translations stay.', '저장된 번역은 그대로 남아요.'],
    ['Connected (${})', '연결됨 ($1)'],
    ['Press again · saved translations stay', '한 번 더 누르면 삭제 · 저장된 번역은 그대로'],
    ['Connected', '연결됨'],
    ['Models: ${}', '모델 $1개'],
    ['Refresh', '새로고침'],
    ['Gemini, Claude, GPT, DeepL and more', 'Gemini, Claude, GPT, DeepL 등'],
    ['The top engine translates first. If it fails, the next one takes over.', '위에서부터 쓰고, 안 되면 다음 엔진이 이어서 번역해요.'],
    ['Style and review: AI engines only', '스타일·검수는 AI 엔진에만'],
    ['Playback', '재생'],
    ['Translation quality', '번역 품질'],
    ['Delete this engine', '이 엔진 삭제'],
    ['No key needed', '키 없이 사용'],
    ['Needs a key (relay server)', '키 필요 · 중계 서버'],
    ['No engine is on yet', '켜진 엔진이 없어요'],
    ['Add a free Gemini key, or turn on Google Translate, and translation starts right away.', 'Gemini 무료 키를 넣거나 Google 번역을 켜면 바로 번역돼요.'],
    ['Add a Gemini key', 'Gemini 키 넣기'],
    ['Turn on Google Translate', 'Google 번역 켜기'],
    ['Languages set to match Spotify (${})', '화면·번역 언어를 Spotify 언어($1)로 맞췄어요'],
    ['Interface language', '화면 언어'],
    ['More', '더 보기'],
    ['Export lyrics', '가사 내보내기'],
    ['Import lyrics', '가사 가져오기'],
    ['Import backup', '백업 가져오기'],
    ['Press again to delete all', '한 번 더 누르면 모두 삭제'],
    ['Press again', '한 번 더 누르기'],
    ['Copy lyrics', '가사 복사'],
    ['Copy all', '모두 복사'],
    ['AI sent', 'AI가 보낸 글'],
    ['Shown', '화면 글'],
    ['Lines', '줄'],
    ['Show only changed lines', '다른 줄만 보기'],
    ['Show all lines', '모든 줄 보기'],
    ['Every line is shown exactly as the AI sent it.', '모든 줄이 AI가 보낸 그대로 보여요.'],
    ['Every line is shown exactly as the AI sent it. A typo here came from the AI.', '모든 줄이 AI가 보낸 그대로예요. 여기 보이는 오타는 AI가 낸 거예요.'],
    ['${} line differs from what the AI sent (marked). A typo in “AI sent” came from the AI.', '$1줄이 AI가 보낸 글과 달라요 (노란 표시). “AI가 보낸 글”에 있는 오타는 AI가 낸 거예요.'],
    ['${} lines differ from what the AI sent (marked). A typo in “AI sent” came from the AI.', '$1줄이 AI가 보낸 글과 달라요 (노란 표시). “AI가 보낸 글”에 있는 오타는 AI가 낸 거예요.'],
    ['Full responses (${})', '전체 응답 ($1개)'],
    ['Translation', '번역'],
    ['Delete this song’s translation', '이 곡 번역 삭제'],
    ['Back to list', '목록으로'],
    ['Retranslate this line', '이 줄 다시 번역'],
    ['Change', '바꾸기'],
    ['Translated', '번역됨'],
    ['Review: ${} line ›', '검수 $1줄 ›'],
    ['Review: ${} lines ›', '검수 $1줄 ›'],
    ['Translation failure log', '번역 실패 기록'],
    ['Translation log', '번역 기록'],

    ['Every translation: version, style, model, tokens and failures. Kept after restart (last 50), never in backups. API keys are hidden.', '번역할 때마다 버전·스타일·모델·토큰·실패를 기록해요. 껐다 켜도 남고(최근 50개) 백업에는 들어가지 않아요. API 키는 가려져요.'],
    ['No translations recorded yet', '아직 기록된 번역이 없어요'],
    ['Copy last 5', '최근 5개 복사'],
    ['Copy this one', '이 번역 복사'],
    ['Save lyrics file', '가사 전체를 파일로 저장'],
    ['Copy with all lines', '전체 줄 포함 복사'],
    ['All lyrics and translations', '전체 가사와 번역'],
    ['(no translation)', '(번역 없음)'],
    ['Clear all', '모두 지우기'],
    ['Press again to clear', '한 번 더 누르면 지워요'],
    ['Cleared', '지웠어요'],
    ['Partly failed', '일부 실패'],
    ['Failed', '실패'],
    ['Cancelled', '취소됨'],
    ['Running', '진행 중'],
    ['Done', '완료'],
    ['Translation', '번역'],
    ['One line', '한 줄'],
    ['Version', '버전'],
    ['Style', '스타일'],
    ['Model', '모델'],
    ['Language', '언어'],
    ['Requests', '요청'],
    ['Tokens', '토큰'],
    ['Time', '시간'],
    ['Lines', '줄'],
    ['(estimated)', '(추정)'],
    ['retry ${}', '재시도 $1'],
    ['${} lines', '$1줄'],
    ['${} line', '$1줄'],
    ['Errors', '오류'],
    ['Lines the cleanup changed (AI sent → shown)', '정리 과정에서 바뀐 줄 (AI가 보낸 글 → 화면)'],
    ['Shown:', '화면:'],
    ['Nothing needed translating', '번역할 줄이 없었어요'],
    ['Failure log', '실패 기록'],
    ['${} lines couldn’t be translated', '$1줄을 번역하지 못했어요'],
    ['${} line couldn’t be translated', '$1줄을 번역하지 못했어요'],
    ['Left in English', '영어가 남았어요'],
    ['Same as the original', '원문과 같아요'],
    ['Not in the answer', 'AI 답에서 빠졌어요'],
    ['asked ${} times', '$1번 요청했어요'],
    ['asked ${} time', '$1번 요청했어요'],
    ['AI sent:', 'AI가 보낸 글:'],
    ['and ${} more', '외 $1줄'],
    ['Recent translation failures (up to 30, cleared when Spotify restarts). API keys are hidden.', '최근 번역 실패 기록이에요 (최대 30개, Spotify를 다시 켜면 지워져요). API 키는 가려져요.'],
    ['No failures recorded since Spotify started', 'Spotify를 켠 뒤로 실패한 기록이 없어요'],
    ['Unknown song', '알 수 없는 곡'],
    ['Filter lines', '줄 모아 보기'],
    ['All', '전체'],
    ['Edited by you', '직접 고침'],
    ['Changed by review', '검수로 바뀜'],
    ['${} line', '$1줄'],
    ['${} lines', '$1줄'],
    ['${} line edited by you', '직접 고친 $1줄'],
    ['${} lines edited by you', '직접 고친 $1줄'],
    ['${} line fixed by review', '검수로 고친 $1줄'],
    ['${} lines fixed by review', '검수로 고친 $1줄'],
    ['Click to edit the translation', '눌러서 번역 고치기'],
    ['Edit or retranslate this line', '이 줄 고치기·다시 번역'],
    ['Edit line ${}', '$1번 줄 고치기'],
    ['Restored ${} line to the translation from before the review', '검수 전 번역으로 $1줄 되돌렸어요'],
    ['Restored ${} lines to the translation from before the review', '검수 전 번역으로 $1줄 되돌렸어요'],
    ['Nothing to restore (the translation changed in the meantime)', '되돌릴 줄이 없어요 (그 사이에 번역이 바뀌었어요)'],
    ['Lines fixed by review', '검수가 고친 줄'],
    ['Lines you edited', '내가 고친 줄'],
    ['Restore the pre-review translation: ${}', '검수 전 번역으로 되돌리기: $r1'],
    ['Restore', '되돌리기'],
    ['Before', '이전'],
    [' (edited translation)', ' (고친 번역)'],
    ['Edit translation: ${} (edited translation)', '번역 고치기: $r1 (고친 번역)'],
    ['Edit translation: ${}', '번역 고치기: $r1'],
    ['You can edit a song that is being translated once it finishes', '번역 중인 곡은 끝난 뒤에 고칠 수 있어요'],
    ['Edit translation', '번역 고치기'],
    ['Enter to save · Esc to cancel', 'Enter 저장 · Esc 취소'],
    ['Enter to save · Tab for next line · Esc to cancel', 'Enter 저장 · Tab 다음 줄 · Esc 취소'],
    ['Cancel', '취소'],
    ['Delete all saved translations?', '저장된 번역을 모두 삭제할까요?'],
    ['Delete this song’s translation?', '이 곡의 번역을 삭제할까요?'],
    ['Reset all edited lines to the original?', '고친 줄을 모두 원래대로 할까요?'],
    ['Undo all review fixes?', '검수로 고친 줄을 되돌릴까요?'],
    ['Delete all', '모두 삭제'],
    ['Reset', '원래대로'],
    ['Undo', '되돌리기'],
    ['Saved translations', '저장된 번역'],
    ['Start translating', '번역 시작'],
    ['When to translate', '번역 시작 방식'],
    ['Only when I press the button', '버튼을 누를 때만'],
    ['Keep translating', '계속 번역'],
    ['Show right away', '바로 보여 주기'],
    ['Show when I press the button', '버튼을 눌러야 보기'],
    ['Only the song you press is translated. Press again for the next song.', '버튼을 누른 곡만 번역해요. 다음 곡은 다시 눌러야 해요.'],
    ['Once on, the next songs are translated too.', '한 번 켜면 다음 곡도 자동으로 번역해요.'],
    ['Songs you translated before show without pressing the button.', '번역해 둔 곡은 버튼 없이 바로 보여 줘요.'],
    ['Songs you translated before show when you press the button.', '번역해 둔 곡도 버튼을 눌러야 보여요.'],
    ['With Keep translating, they always show right away.', '계속 번역에서는 항상 바로 보여요.'],
    ['View translation', '번역 보기'],
    ['Shown with the most recently translated first.', '최근에 번역한 순서로 보여요.'],
    ['Settings', '설정'],
    ['API keys are not included', 'API 키는 들어가지 않아요'],
    ['Songs and their translations', '곡과 번역 내용'],
    ['Engines, style and display', '엔진 · 스타일 · 표시'],
    ['Imported settings', '설정을 가져왔어요'],
    ['Go back to the translation from before editing', '고치기 전 번역으로 되돌려요'],
    ['Reset', '원래대로'],
    ['Retranslate just this line with an AI or Google Translate', '이 줄만 AI 나 Google 번역으로 다시 번역해요'],
    ['Retranslate', '다시 번역'],
    ['Engine for retranslation', '다시 번역할 엔진'],
    ['Style for retranslation', '다시 번역할 스타일'],
    ['Google Translate has no styles', 'Google 번역에는 스타일이 없어요'],
    ['Translate', '번역'],
    ['Sends the whole song as context · 1 request', '곡 전체 문맥을 함께 보내요 · 요청 1번'],
    ['Couldn’t translate · ', '번역하지 못했어요 · '],
    ['Apply', '적용'],
    ['Replaced with the retranslation', '다시 번역한 번역으로 바꿨어요'],
    ['Now', '지금'],
    ['New translation', '새 번역'],
    ['Same as the current translation', '지금 번역과 같아요'],
    ['If you apply it, the line is saved as edited by you', '적용하면 직접 고친 줄로 저장돼요'],
    ['Saving…', '저장 중…'],
    ['Couldn’t save. The saved translation was changed or deleted', '저장하지 못했어요. 저장된 번역이 바뀌었거나 지워졌어요'],
    ['It can’t be empty. To hide the translation, type exactly the same text as the original', '비워 둘 수 없어요. 번역이 보이지 않게 하려면 원문과 똑같이 적으세요'],
    ['Restore all', '모두 되돌리기'],
    ['Restored lines count as edited by you, so another review won’t change them.', '되돌린 줄은 직접 고친 줄이 되어서, 다시 검수해도 바뀌지 않아요.'],
    ['Click a line to edit it right away. Yellow text marks lines you edited, blue text marks lines fixed by review. Press a card above to see only those lines and restore them all with the button below. If you type exactly the same text as the original, that line is shown without a translation.', '줄을 누르면 바로 고칠 수 있어요. 노란 글씨는 직접 고친 줄, 파란 글씨는 검수가 고친 줄이에요. 위 카드를 누르면 그 줄만 모아 보고, 아래 버튼으로 한꺼번에 되돌릴 수 있어요. 번역을 원문과 똑같이 적으면 그 줄은 번역 없이 보여요.'],
    ['Delete song', '곡 삭제'],
    ['Applies from now on', '지금부터 적용돼요'],
    ['Deletes all saved translations of this song', '이 곡의 저장된 번역을 모두 지워요'],
    ['Reset all lines you edited', '직접 고친 줄 모두 원래대로'],
    ['Press again to restore', '한 번 더 눌러 되돌리기'],
    ['Restores the lines you edited to their translation from before your edits. The song and other lines stay as they are', '직접 고친 줄을 고치기 전 번역으로 되돌려요. 곡과 다른 줄은 그대로예요'],
    ['Undo all review fixes', '검수 모두 되돌리기'],
    ['Restores the lines fixed by review to their translation from before the review. The song and other lines stay as they are', '검수가 고친 줄을 검수 전 번역으로 되돌려요. 곡과 다른 줄은 그대로예요'],
    ['Reset ${} line you edited', '직접 고친 $1줄을 원래대로 되돌렸어요'],
    ['Reset ${} lines you edited', '직접 고친 $1줄을 원래대로 되돌렸어요'],
    ['Nothing to restore', '되돌릴 줄이 없어요'],
    ['Undo review', '검수 전으로'],
    ['Restores the translation from before the review', '검수 전 번역으로 되돌려요'],
    ['Before your edit', '고치기 전'],
    ['Before review', '검수 전'],
    [' (add the API keys of your AI engines again)', ' (AI 엔진의 API 키는 다시 넣어야 해요)'],
    ['Imported ${} song${}', '번역 $1곡을 불러왔어요$2'],
    ['Imported ${} songs${}', '번역 $1곡을 불러왔어요$2'],
    ['Import failed: ', '불러오기 실패: '],
    ['Export contents', '내보내기 내용'],
    ['Neither the save dialog nor the clipboard was available. Select all of the text below (Ctrl+A / Cmd+A), copy it, paste it into a text editor and save it as a .json file. Later, choose that file with “Import”.', '파일 저장 창도, 클립보드 복사도 쓸 수 없었어요. 아래 내용을 모두 선택(Ctrl+A / Cmd+A)해서 복사한 뒤 메모장에 붙여 넣어 .json 파일로 저장하세요. 나중에 “불러오기”로 그 파일을 고르면 돼요.'],
    ['Couldn’t read the file', '파일을 읽지 못했어요'],
    ['Lyrics file saved', '가사 파일을 저장했어요'],
    ['No saved translations yet', '저장된 번역이 없어요'],
    ['Copied to the clipboard. Paste it into a text editor and save it as a .json file', '클립보드에 복사했어요. 메모장에 붙여 .json 파일로 저장하세요'],
    ['Import', '불러오기'],
    ['Saved lyrics', '저장된 가사'],
    ['Saved per song, so listening again doesn’t send a request.', '곡별로 저장돼서 다시 들을 때는 요청하지 않아요.'],
    ['Delete all saved translations', '저장된 번역 모두 삭제'],
    ['Manage', '관리'],
    ['Backup', '백업'],
    ['Save translations and settings to a file, or load them back. API keys are not included.', '번역과 설정을 파일로 저장하거나 불러와요. API 키는 빠져요.'],
    ['Translations of every song, including your edits, will be erased.', '모든 곡의 번역과 직접 고친 내용이 지워져요.'],
    ['Translate this song again from scratch. Lines you edited stay as they are', '이 곡을 처음부터 다시 번역해요. 직접 고친 줄은 그대로 둬요'],
    ['Retranslating; your ${} edited line stay as they are', '직접 고친 $1줄은 그대로 두고 다시 번역해요'],
    ['Retranslating; your ${} edited lines stay as they are', '직접 고친 $1줄은 그대로 두고 다시 번역해요'],
    ['Only lines you edited are left, so there is nothing to retranslate', '직접 고친 줄만 남아서 다시 번역할 줄이 없어요'],
    ['Your ${} edited line will be lost too · press once more', '직접 고친 $1줄도 사라져요 · 한 번 더'],
    ['Your ${} edited lines will be lost too · press once more', '직접 고친 $1줄도 사라져요 · 한 번 더'],
    ['Delete this song’s saved translation (it won’t be translated again right away)', '이 곡의 저장된 번역을 지워요 (곧바로 다시 번역하지 않아요)'],
    ['You can delete a song that is being translated once it finishes', '번역 중인 곡은 끝난 뒤에 지울 수 있어요'],
    ['Deleted this song’s saved translation', '이 곡의 저장된 번역을 지웠어요'],
    ['Your ${} edited line will be deleted too · press once more', '직접 고친 $1줄도 지워져요 · 한 번 더'],
    ['Your ${} edited lines will be deleted too · press once more', '직접 고친 $1줄도 지워져요 · 한 번 더'],
    [' · ${} line edited by you', ' · 직접 고친 $1줄'],
    [' · ${} lines edited by you', ' · 직접 고친 $1줄'],
    ['Saved translation: ${} line${}${}', '저장된 번역 $1줄$2$3'],
    ['Saved translation: ${} lines${}${}', '저장된 번역 $1줄$2$3'],
    ['View the ${} line fixed by review', '검수로 고친 $1줄 보기'],
    ['View the ${} lines fixed by review', '검수로 고친 $1줄 보기'],
    ['Settings categories', '설정 분류'],
    ['spicy-ko2 settings', 'spicy-ko2 설정'],
    ['Back', '뒤로'],
    ['Other', '기타'],
    ['None', '없음'],
    ['${} on', '$1개 켜짐'],
    ['Version ${}', '버전 $1'],
    ['Not translated', '번역 전'],
    ['Turn on an engine', '엔진 켜기'],
    ['Translation language', '번역 언어'],
    ['Keep translating the next songs', '다음 곡도 계속 번역'],
    ['Show saved translations right away', '저장된 번역 바로 보기'],
    ['Sidebar button at the bottom right', '사이드바 버튼을 오른쪽 아래에'],
    ['Translation language is on this screen, interface language under Other', '번역 언어는 이 화면에서, 화면 언어는 기타에서 바꿀 수 있어요'],
    ['Save', '저장'],
    ['Translating', '번역중'],
    ['Interface language', '화면 언어'],
    ['The language of this window and the lyrics view. The language lyrics are translated into is set by “Translate” at the top right.', '설정창과 가사 화면에 보이는 글자의 언어예요. 가사를 번역하는 언어는 오른쪽 위 “번역”에서 정해요.']
  ];
  // [English, Japanese, Spanish, Brazilian Portuguese]; a text missing here shows in English
  const UI_TR_COLS = ['ja', 'es', 'pt-BR'];
  const UI_TR = [
    ['engine info', 'エンジンの情報', 'datos del motor', 'dados do motor'],
    ['API key', 'API キー', 'Clave de API', 'Chave de API'],
    ['model name', 'モデル名', 'nombre del modelo', 'nome do modelo'],
    ['Google Translate', 'Google 翻訳', 'Google Traductor', 'Google Tradutor'],
    ['No key needed. Fast, but close to a literal translation', 'キー不要。速いですが直訳に近い翻訳です', 'Sin clave. Rápido, pero casi literal', 'Sem chave. Rápido, mas quase literal'],
    ['OpenAI-compatible AI', 'OpenAI 互換 AI', 'IA compatible con OpenAI', 'IA compatível com OpenAI'],
    ['Create the key on that service’s website. Picking the model with “Load list” is the easy way.', 'キーはそのサービスのサイトで作成します。モデルは「リストを読み込む」から選ぶのが簡単です。', 'Crea la clave en el sitio web de ese servicio. Lo más fácil es elegir el modelo con “Cargar lista”.', 'Crie a chave no site desse serviço. O jeito mais fácil é escolher o modelo em “Carregar lista”.'],
    ['This is a server on your computer, so the key can stay empty. Start the server first.', 'このパソコン上のサーバーなので、キーは空のままで構いません。先にサーバーを起動してください。', 'Es un servidor en tu computadora, así que la clave puede quedar vacía. Primero inicia el servidor.', 'É um servidor no seu computador, então a chave pode ficar vazia. Inicie o servidor primeiro.'],
    ['e.g. claude-haiku-4-5', '例: claude-haiku-4-5', 'p. ej., claude-haiku-4-5', 'ex.: claude-haiku-4-5'],
    ['e.g. gemini-2.5-flash', '例: gemini-2.5-flash', 'p. ej., gemini-2.5-flash', 'ex.: gemini-2.5-flash'],
    ['Choose a model', 'モデルを選択', 'Elige un modelo', 'Escolha um modelo'],
    ['Type a model name…', 'モデル名を入力…', 'Escribe un modelo…', 'Digite um modelo…'],
    ['Model list', 'モデル一覧', 'Lista de modelos', 'Lista de modelos'],
    ['Create a key in the Anthropic Console. You pay for what you use.', 'キーは Anthropic Console で作成します。使った分だけ料金がかかります。', 'Crea la clave en Anthropic Console. Pagas por lo que usas.', 'Crie a chave no Anthropic Console. Você paga pelo que usar.'],
    ['e.g. gpt-4.1-mini', '例: gpt-4.1-mini', 'p. ej., gpt-4.1-mini', 'ex.: gpt-4.1-mini'],
    ['e.g. openai/gpt-4.1-mini', '例: openai/gpt-4.1-mini', 'p. ej., openai/gpt-4.1-mini', 'ex.: openai/gpt-4.1-mini'],
    ['e.g. deepseek-chat', '例: deepseek-chat', 'p. ej., deepseek-chat', 'ex.: deepseek-chat'],
    ['Custom API', 'カスタム API', 'API personalizada', 'API personalizada'],
    ['Enter your API server’s address. Any server that uses the OpenAI style (chat/completions) works. Use that service’s own key and model.', 'API サーバーのアドレスを入力してください。OpenAI 形式 (chat/completions) のサーバーならどれでも使えます。キーとモデルはそのサービスのものを入れてください。', 'Escribe la dirección de tu servidor de API. Sirve cualquiera con el formato de OpenAI (chat/completions). Usa la clave y el modelo de ese servicio.', 'Digite o endereço do seu servidor de API. Serve qualquer um no formato da OpenAI (chat/completions). Use a chave e o modelo desse serviço.'],
    ['Context', '文脈', 'Contexto', 'Contexto'],
    ['Free', '意訳', 'Libre', 'Livre'],
    ['Literal', '直訳', 'Literal', 'Literal'],
    ['Reads the whole song and conveys what lines really mean, in plain words.', '曲全体を読んで、各行の本当の意味をわかりやすく伝えます。', 'Lee toda la canción y transmite lo que cada línea quiere decir, con palabras sencillas.', 'Lê a música inteira e transmite o que cada linha quer dizer, com palavras simples.'],
    ['Rewritten naturally, the way a Korean song lyric would read.', '韓国語の歌詞のように自然に書き直します。', 'Reescrita con naturalidad, como se leería la letra de una canción coreana.', 'Reescrita com naturalidade, como se lê a letra de uma música coreana.'],
    ['Keeps the original words and expressions as much as possible.', '原文の単語や表現をできるだけそのまま生かします。', 'Conserva lo más posible las palabras y expresiones originales.', 'Mantém ao máximo as palavras e expressões originais.'],
    ['You were using mode A, so the translation style was switched to “Context”', 'A モードを使っていたため、翻訳スタイルを「文脈」に切り替えました', 'Usabas el modo A, así que el estilo de traducción cambió a “Contexto”', 'Você usava o modo A, então o estilo de tradução mudou para “Contexto”'],
    ['Usage limit exceeded (429). Try again in a moment or add another key', '使用上限を超えました (429)。しばらくしてからもう一度試すか、別のキーを追加してください', 'Límite de uso superado (429). Inténtalo de nuevo en un momento o agrega otra clave', 'Limite de uso excedido (429). Tente de novo daqui a pouco ou adicione outra chave'],
    ['Limit exceeded', '上限超過', 'Límite superado', 'Limite excedido'],
    ['The API key is not valid (400)', 'API キーが正しくありません (400)', 'La clave de API no es válida (400)', 'A chave de API não é válida (400)'],
    ['API key error', 'API キーのエラー', 'Error de clave de API', 'Erro na chave de API'],
    ['Not available in this region (403)${}', 'この地域では利用できません (403)$1', 'No disponible en esta región (403)$1', 'Não disponível nesta região (403)$1'],
    ['Unsupported region', '対象外の地域', 'Región no admitida', 'Região não atendida'],
    ['This API key can’t be used (${})${}', 'この API キーは使えません ($1)$2', 'Esta clave de API no se puede usar ($1)$2', 'Esta chave de API não pode ser usada ($1)$2'],
    ['Model not found (${}). Choose another model in settings', 'モデルが見つかりません ($1)。設定で別のモデルを選んでください', 'No se encontró el modelo ($1). Elige otro en la configuración', 'Modelo não encontrado ($1). Escolha outro nas configurações'],
    ['Model not found', 'モデルが見つかりません', 'Modelo no encontrado', 'Modelo não encontrado'],
    ['Request error (400)${}', 'リクエストエラー (400)$1', 'Error de solicitud (400)$1', 'Erro na solicitação (400)$1'],
    ['Request error', 'リクエストエラー', 'Error de solicitud', 'Erro na solicitação'],
    ['The Gemini server is busy (503). Please try again in a moment', 'Gemini のサーバーが混み合っています (503)。しばらくしてからもう一度お試しください', 'El servidor de Gemini está ocupado (503). Inténtalo de nuevo en un momento', 'O servidor do Gemini está ocupado (503). Tente de novo daqui a pouco'],
    ['Server busy', 'サーバー混雑中', 'Servidor ocupado', 'Servidor ocupado'],
    ['Gemini server error (${})', 'Gemini のサーバーエラー ($1)', 'Error del servidor de Gemini ($1)', 'Erro no servidor do Gemini ($1)'],
    ['Server error', 'サーバーエラー', 'Error del servidor', 'Erro no servidor'],
    ['The response was too long and got cut off (MAX_TOKENS)', '応答が長すぎて途中で切れました (MAX_TOKENS)', 'La respuesta era demasiado larga y se cortó (MAX_TOKENS)', 'A resposta era longa demais e foi cortada (MAX_TOKENS)'],
    ['Response cut off', '応答が途中で切れました', 'Respuesta cortada', 'Resposta cortada'],
    ['Blocked by the safety filter (${})', '安全フィルターでブロックされました ($1)', 'Bloqueado por el filtro de seguridad ($1)', 'Bloqueado pelo filtro de segurança ($1)'],
    ['Safety filter', '安全フィルター', 'Filtro de seguridad', 'Filtro de segurança'],
    ['Blocked by the recitation filter (RECITATION)', '引用フィルターでブロックされました (RECITATION)', 'Bloqueado por el filtro de recitación (RECITATION)', 'Bloqueado pelo filtro de recitação (RECITATION)'],
    ['Recitation filter', '引用フィルター', 'Filtro de recitación', 'Filtro de recitação'],
    ['Response stopped: ', '応答が停止しました: ', 'La respuesta se detuvo: ', 'A resposta parou: '],
    ['Response interrupted', '応答が中断されました', 'Respuesta interrumpida', 'Resposta interrompida'],
    ['No API key', 'API キーがありません', 'Sin clave de API', 'Sem chave de API'],
    ['Connection failed', '接続に失敗しました', 'Falló la conexión', 'Falha na conexão'],
    ['No response', '応答なし', 'Sin respuesta', 'Sem resposta'],
    ['Empty response', '空の応答', 'Respuesta vacía', 'Resposta vazia'],
    ['Authentication failed', '認証に失敗しました', 'Falló la autenticación', 'Falha na autenticação'],
    ['Request blocked (', 'リクエストがブロックされました (', 'Solicitud bloqueada (', 'Solicitação bloqueada ('],
    ['Request blocked', 'リクエストがブロックされました', 'Solicitud bloqueada', 'Solicitação bloqueada'],
    ['No response from Gemini (${} s). Please try again in a moment', 'Gemini から応答がありません ($1秒)。しばらくしてからもう一度お試しください', 'Gemini no respondió ($1 s). Inténtalo de nuevo en un momento', 'O Gemini não respondeu ($1 s). Tente de novo daqui a pouco'],
    ['Can’t connect to Gemini (network)', 'Gemini に接続できません (ネットワーク)', 'No se puede conectar con Gemini (red)', 'Não foi possível conectar ao Gemini (rede)'],
    [' (all ${} keys)', ' (キー$1個すべて)', ' (las $1 claves)', ' (todas as $1 chaves)'],
    ['Couldn’t get the model list', 'モデル一覧を取得できませんでした', 'No se pudo obtener la lista de modelos', 'Não foi possível obter a lista de modelos'],
    ['No model', 'モデルなし', 'Sin modelo', 'Sem modelo'],
    [' · Reviewing…', ' · 校正中…', ' · Revisando…', ' · Revisando…'],
    [' · Review fixed ${} line', ' · 校正で$1行修正', ' · La revisión corrigió $1 línea', ' · A revisão corrigiu $1 linha'],
    [' · Review fixed ${} lines', ' · 校正で$1行修正', ' · La revisión corrigió $1 líneas', ' · A revisão corrigiu $1 linhas'],
    [' · Review: nothing to fix', ' · 校正: 直す行なし', ' · Revisión: nada que corregir', ' · Revisão: nada a corrigir'],
    ['${} · Review failed (${})', '$1 · 校正失敗 ($2)', '$1 · Falló la revisión ($2)', '$1 · Falha na revisão ($2)'],
    ['Reviewing…', '校正中…', 'Revisando…', 'Revisando…'],
    ['Review: nothing to fix', '校正: 直す行なし', 'Revisión: nada que corregir', 'Revisão: nada a corrigir'],
    ['Review fixed ${} line', '校正で$1行修正', 'La revisión corrigió $1 línea', 'A revisão corrigiu $1 linha'],
    ['Review fixed ${} lines', '校正で$1行修正', 'La revisión corrigió $1 líneas', 'A revisão corrigiu $1 linhas'],
    ['Review failed (${})', '校正失敗 ($1)', 'Falló la revisión ($1)', 'Falha na revisão ($1)'],
    ['Couldn’t fix ${} line still left as in the original', '原文のまま残った$1行を直せませんでした', 'No se pudo corregir $1 línea que sigue como en el original', 'Não foi possível corrigir $1 linha que continua como no original'],
    ['Couldn’t fix ${} lines still left as in the original', '原文のまま残った$1行を直せませんでした', 'No se pudieron corregir $1 líneas que siguen como en el original', 'Não foi possível corrigir $1 linhas que continuam como no original'],
    ['Retranslating ${} missing line…', '抜けた$1行を再翻訳中…', 'Retraduciendo $1 línea que faltó…', 'Retraduzindo $1 linha que faltou…'],
    ['Retranslating ${} missing lines…', '抜けた$1行を再翻訳中…', 'Retraduciendo $1 líneas que faltaron…', 'Retraduzindo $1 linhas que faltaram…'],
    ['Retranslating ${} missing chunk…', '抜けた$1か所を再翻訳中…', 'Retraduciendo $1 parte que faltó…', 'Retraduzindo $1 parte que faltou…'],
    ['Retranslating ${} missing chunks…', '抜けた$1か所を再翻訳中…', 'Retraduciendo $1 partes que faltaron…', 'Retraduzindo $1 partes que faltaram…'],
    ['No AI engine available for review', '校正に使える AI エンジンがありません', 'No hay un motor de IA disponible para la revisión', 'Nenhum motor de IA disponível para a revisão'],
    ['No translation came back', '翻訳が返ってきませんでした', 'No llegó ninguna traducción', 'Nenhuma tradução foi recebida'],
    ['This engine no longer exists', 'このエンジンはもうありません', 'Este motor ya no existe', 'Este motor não existe mais'],
    ['No engine', 'エンジンなし', 'Sin motor', 'Sem motor'],
    ['Unexpected Google response format', 'Google の応答形式が想定と違います', 'Formato de respuesta de Google inesperado', 'Formato de resposta do Google inesperado'],
    ['Google request failed', 'Google へのリクエストに失敗しました', 'Falló la solicitud a Google', 'Falha na solicitação ao Google'],
    ['The API key is not valid (401)${}', 'API キーが正しくありません (401)$1', 'La clave de API no es válida (401)$1', 'A chave de API não é válida (401)$1'],
    ['The translation API is turned off for this key’s project (403)${}', 'このキーのプロジェクトで翻訳 API が無効になっています (403)$1', 'La API de traducción está desactivada en el proyecto de esta clave (403)$1', 'A API de tradução está desativada no projeto desta chave (403)$1'],
    ['API needs to be enabled', 'API の有効化が必要', 'Hay que activar la API', 'É preciso ativar a API'],
    ['This API key can’t be used (403)${}', 'この API キーは使えません (403)$1', 'Esta clave de API no se puede usar (403)$1', 'Esta chave de API não pode ser usada (403)$1'],
    ['Usage limit used up, or billing is required (${})${}', '使用上限に達したか、支払い設定が必要です ($1)$2', 'Se agotó el límite de uso o hace falta configurar el pago ($1)$2', 'O limite de uso acabou ou é preciso configurar o pagamento ($1)$2'],
    ['Usage limit exceeded (429). Try again in a moment or add another key${}', '使用上限を超えました (429)。しばらくしてからもう一度試すか、別のキーを追加してください$1', 'Límite de uso superado (429). Inténtalo de nuevo en un momento o agrega otra clave$1', 'Limite de uso excedido (429). Tente de novo daqui a pouco ou adicione outra chave$1'],
    ['Model not found${}. Check the model name${}', 'モデルが見つかりません$1。モデル名を確認してください$2', 'No se encontró el modelo$1. Revisa el nombre$2', 'Modelo não encontrado$1. Confira o nome$2'],
    ['Address not found (404). Check the address again${}', 'アドレスが見つかりません (404)。もう一度確認してください$1', 'No se encontró la dirección (404). Revísala de nuevo$1', 'Endereço não encontrado (404). Confira de novo$1'],
    ['Address not found', 'アドレスが見つかりません', 'Dirección no encontrada', 'Endereço não encontrado'],
    ['The request is too large (413)', 'リクエストが大きすぎます (413)', 'La solicitud es demasiado grande (413)', 'A solicitação é grande demais (413)'],
    ['Request error (${})${}', 'リクエストエラー ($1)$2', 'Error de solicitud ($1)$2', 'Erro na solicitação ($1)$2'],
    ['The server is busy (${}). Please try again in a moment', 'サーバーが混み合っています ($1)。しばらくしてからもう一度お試しください', 'El servidor está ocupado ($1). Inténtalo de nuevo en un momento', 'O servidor está ocupado ($1). Tente de novo daqui a pouco'],
    ['Server error (${})${}', 'サーバーエラー ($1)$2', 'Error del servidor ($1)$2', 'Erro no servidor ($1)$2'],
    ['Can’t connect. Check your internet connection or the address', '接続できません。インターネット接続かアドレスを確認してください', 'No se puede conectar. Revisa tu conexión a internet o la dirección', 'Não foi possível conectar. Verifique sua internet ou o endereço'],
    ['Can’t connect to the server on this computer. Check that the server is running and that browser access (CORS) is allowed', 'このパソコンのサーバーに接続できません。サーバーが動いているか、ブラウザーからのアクセス (CORS) が許可されているか確認してください', 'No se puede conectar con el servidor de esta computadora. Revisa que esté en marcha y que permita el acceso desde el navegador (CORS)', 'Não foi possível conectar ao servidor deste computador. Verifique se ele está rodando e se permite acesso pelo navegador (CORS)'],
    ['The response was too long and got cut off', '応答が長すぎて途中で切れました', 'La respuesta era demasiado larga y se cortó', 'A resposta era longa demais e foi cortada'],
    ['Blocked by the safety filter', '安全フィルターでブロックされました', 'Bloqueado por el filtro de seguridad', 'Bloqueado pelo filtro de segurança'],
    ['No response (${} s). Please try again in a moment', '応答がありません ($1秒)。しばらくしてからもう一度お試しください', 'Sin respuesta ($1 s). Inténtalo de nuevo en un momento', 'Sem resposta ($1 s). Tente de novo daqui a pouco'],
    ['Unexpected server response format', 'サーバーの応答形式が想定と違います', 'Formato de respuesta del servidor inesperado', 'Formato de resposta do servidor inesperado'],
    ['No response (15 s)', '応答がありません (15秒)', 'Sin respuesta (15 s)', 'Sem resposta (15 s)'],
    ['Not an AI engine', 'AI エンジンではありません', 'No es un motor de IA', 'Não é um motor de IA'],
    ['Waiting', '待機中', 'En espera', 'Aguardando'],
    ['spicy-ko2 translate: another lyrics-translation extension is also on. Translations may show twice, or the line spacing may be off.', 'spicy-ko2 translate: ほかの歌詞翻訳拡張も有効です。翻訳が二重に表示されたり、行間が崩れたりすることがあります。', 'spicy-ko2 translate: hay otra extensión de traducción de letras activa. Las traducciones pueden salir dobles o el espaciado puede quedar mal.', 'spicy-ko2 translate: há outra extensão de tradução de letras ligada. As traduções podem aparecer em dobro ou o espaçamento pode ficar errado.'],
    ['Couldn’t translate', '翻訳できませんでした', 'No se pudo traducir', 'Não foi possível traduzir'],
    ['Translating…', '翻訳中…', 'Traduciendo…', 'Traduzindo…'],
    [' · ${} line couldn’t be translated', ' · $1行は翻訳できませんでした', ' · $1 línea no se pudo traducir', ' · $1 linha não pôde ser traduzida'],
    [' · ${} lines couldn’t be translated', ' · $1行は翻訳できませんでした', ' · $1 líneas no se pudieron traducir', ' · $1 linhas não puderam ser traduzidas'],
    ['Done (${})${}', '完了 ($1)$2', 'Listo ($1)$2', 'Pronto ($1)$2'],
    ['Error — ', 'エラー — ', 'Error — ', 'Erro — '],
    ['This song doesn’t need translation', 'この曲は翻訳する必要がありません', 'Esta canción no necesita traducción', 'Esta música não precisa de tradução'],
    ['Playing on another device, so no translation', '別のデバイスで再生中のため翻訳しません', 'Se reproduce en otro dispositivo, así que no se traduce', 'Tocando em outro aparelho, então não traduz'],
    ['Nothing is playing', '再生中の曲がありません', 'No se está reproduciendo nada', 'Nada está tocando'],
    ['Turn on a translation engine first', '先に翻訳エンジンをオンにしてください', 'Primero activa un motor de traducción', 'Primeiro ligue um motor de tradução'],
    ['This is not a song, so there is nothing to translate', '曲ではないため、翻訳するものがありません', 'No es una canción, así que no hay nada que traducir', 'Isto não é uma música, então não há nada para traduzir'],
    ['Already translating', 'すでに翻訳中です', 'Ya se está traduciendo', 'Já está traduzindo'],
    ['Open the lyrics view and press again once the lyrics are showing', '歌詞画面を開き、歌詞が表示されてからもう一度押してください', 'Abre la vista de letras y vuelve a presionar cuando aparezca la letra', 'Abra a tela de letras e aperte de novo quando a letra aparecer'],
    ['Not a JSON file', 'JSON ファイルではありません', 'No es un archivo JSON', 'Não é um arquivo JSON'],
    ['Not a backup file from this extension', 'この拡張機能のファイルではありません', 'No es un archivo de esta extensión', 'Não é um arquivo desta extensão'],
    ['Engines', 'エンジン', 'Motores', 'Motores'],
    ['Display', '表示', 'Visualización', 'Exibição'],
    ['‘${}’ has no ${}. Add it, or turn on another engine.', '「$1」に$2がありません。入力するか、別のエンジンをオンにしてください。', 'A “$1” le falta: $2. Agrégalo o activa otro motor.', 'Falta em “$1”: $2. Adicione ou ligue outro motor.'],
    ['Deleted the saved translation of the current song', 'この曲の保存済み翻訳を削除しました', 'Se eliminó la traducción guardada de la canción actual', 'A tradução salva da música atual foi excluída'],
    ['Deleted all saved translations', '保存した翻訳をすべて削除しました', 'Se eliminaron todas las traducciones guardadas', 'Todas as traduções salvas foram excluídas'],
    ['Drag to reorder', 'ドラッグして並べ替え', 'Arrastra para reordenar', 'Arraste para reordenar'],
    ['Reorder ${} (Up/Down arrow keys)', '$1の順番を変える (上下の矢印キー)', 'Reordenar $1 (flechas arriba/abajo)', 'Reordenar $1 (setas para cima/baixo)'],
    ['Edit ${}', '$1を編集', 'Editar $1', 'Editar $1'],
    ['Edit', '編集', 'Editar', 'Editar'],
    ['Use ${}', '$1を使う', 'Usar $1', 'Usar $1'],
    ['Add engine', 'エンジンを追加', 'Agregar motor', 'Adicionar motor'],
    ['Translate only when playing on this computer', 'このパソコンで再生するときだけ翻訳', 'Traducir solo al reproducir en esta computadora', 'Traduzir só ao tocar neste computador'],
    ['This computer', 'このパソコン', 'Esta computadora', 'Este computador'],
    ['Another device', '別のデバイス', 'Otro dispositivo', 'Outro aparelho'],
    ['Unknown', '不明', 'Desconocido', 'Desconhecido'],
    [' (if unknown, it translates as usual)', ' (不明な場合はいつもどおり翻訳します)', ' (si se desconoce, se traduce como siempre)', ' (se for desconhecido, traduz como sempre)'],
    ['Does not translate when another device, like a phone, is playing. Now: ${}${}', 'スマホなど別のデバイスで再生しているときは翻訳しません。現在: $1$2', 'No traduce cuando suena en otro dispositivo, como un teléfono. Ahora: $1$2', 'Não traduz quando toca em outro aparelho, como um celular. Agora: $1$2'],
    ['OK', '正常', 'Bien', 'OK'],
    ['Key error', 'キーのエラー', 'Error de clave', 'Erro na chave'],
    ['tokens', 'トークン', 'tokens', 'tokens'],
    ['requests', 'リクエスト', 'solicitudes', 'solicitações'],
    ['Remaining ${}: ${} / ${}', '残り$1 $2 / $3', 'Quedan $1: $2 / $3', 'Restam $1: $2 / $3'],
    ['Tokens ${}${}', 'トークン $1$2', 'Tokens $1$2', 'Tokens $1$2'],
    ['Per song ${}${}', '1曲あたり $1$2', 'Por canción $1$2', 'Por música $1$2'],
    ['${} songs · about ${} tokens per song', '$1曲 · 1曲あたり約$2トークン', '$1 canciones · unos $2 tokens por canción', '$1 músicas · cerca de $2 tokens por música'],
    ['${} songs · about ${} characters per song', '$1曲 · 1曲あたり約$2文字', '$1 canciones · unos $2 caracteres por canción', '$1 músicas · cerca de $2 caracteres por música'],
    ['${} songs · about ≈ ${} tokens per song', '$1曲 · 1曲あたり約$2トークン (推定)', '$1 canciones · unos $2 tokens por canción (estimado)', '$1 músicas · cerca de $2 tokens por música (estimado)'],
    ['${} key has problems', 'キー$1個に問題あり', '$1 clave con problemas', '$1 chave com problema'],
    ['${} keys have problems', 'キー$1個に問題あり', '$1 claves con problemas', '$1 chaves com problema'],
    ['${} key', 'キー$1個', '$1 clave', '$1 chave'],
    ['${} keys', 'キー$1個', '$1 claves', '$1 chaves'],
    ['${}% used (${})', '$1%使用 ($2)', '$1% usado ($2)', '$1% usado ($2)'],
    ['Off', 'オフ', 'Apagado', 'Desligado'],
    ['No key', 'キーなし', 'Sin clave', 'Sem chave'],
    ['No info', '情報なし', 'Sin datos', 'Sem dados'],
    ['Model changed', 'モデル変更', 'Modelo cambiado', 'Modelo alterado'],
    ['That model has been retired, so it was switched: ${} → ${}', '提供が終わったモデルのため切り替えました: $1 → $2', 'Ese modelo se retiró, así que se cambió: $1 → $2', 'Esse modelo foi descontinuado, então foi trocado: $1 → $2'],
    ['Error', 'エラー', 'Error', 'Erro'],
    ['${} key was rejected. Check the keys under “Edit”.', 'キー$1個が拒否されました。「編集」でキーを確認してください。', 'Se rechazó $1 clave. Revisa las claves en “Editar”.', '$1 chave foi recusada. Confira as chaves em “Editar”.'],
    ['${} keys were rejected. Check the keys under “Edit”.', 'キー$1個が拒否されました。「編集」でキーを確認してください。', 'Se rechazaron $1 claves. Revisa las claves en “Editar”.', '$1 chaves foram recusadas. Confira as chaves em “Editar”.'],
    ['Cooling down', '休止中', 'En pausa', 'Em pausa'],
    ['Retries in ${} s${}', '$1秒後に再開$2', 'Reintenta en $1 s$2', 'Tenta de novo em $1 s$2'],
    ['Some keys have problems', '一部のキーに問題があります', 'Algunas claves tienen problemas', 'Algumas chaves têm problemas'],
    ['Near limit', '上限間近', 'Cerca del límite', 'Perto do limite'],
    ['Ready', '準備完了', 'Preparado', 'Preparado'],
    [' · ${} failed', ' · 失敗$1回', ' · $1 fallidas', ' · $1 com falha'],
    ['${} request${}', 'リクエスト$1回$2', '$1 solicitud$2', '$1 solicitação$2'],
    ['${} requests${}', 'リクエスト$1回$2', '$1 solicitudes$2', '$1 solicitações$2'],
    ['Tokens ${}${} (in ${} · out ${})', 'トークン $1$2 (入力 $3 · 出力 $4)', 'Tokens $1$2 (entrada $3 · salida $4)', 'Tokens $1$2 (entrada $3 · saída $4)'],
    ['Remaining ${}: ${} / ${} · as of ${}', '残り$1 $2 / $3 · $4時点', 'Quedan $1: $2 / $3 · a las $4', 'Restam $1: $2 / $3 · às $4'],
    ['Not used yet', 'まだ使っていません', 'Aún sin usar', 'Ainda não usado'],
    ['Key ${} ${}', 'キー$1 $2', 'Clave $1 $2', 'Chave $1 $2'],
    ['No requests yet today.', '今日はまだリクエストがありません。', 'Hoy aún no hay solicitudes.', 'Ainda não há solicitações hoje.'],
    ['Cooling down · retries in ${} s${}', '休止中 · $1秒後に再開$2', 'En pausa · reintenta en $1 s$2', 'Em pausa · tenta de novo em $1 s$2'],
    ['Close', '閉じる', 'Cerrar', 'Fechar'],
    ['This is the built-in engine that needs no key, so there is nothing to set.', 'キー不要の内蔵エンジンなので、設定するものはありません。', 'Es el motor integrado que no necesita clave, así que no hay nada que configurar.', 'Este é o motor integrado que não precisa de chave, então não há nada para configurar.'],
    ['The address isn’t valid. It must start with https:// (a server on this computer can also use http://localhost)', 'アドレスが正しくありません。https:// で始めてください (このパソコンのサーバーは http://localhost も使えます)', 'La dirección no es válida. Debe empezar con https:// (un servidor en esta computadora también puede usar http://localhost)', 'O endereço não é válido. Deve começar com https:// (um servidor neste computador também pode usar http://localhost)'],
    ['Enter the server address', 'サーバーのアドレスを入力してください', 'Escribe la dirección del servidor', 'Digite o endereço do servidor'],
    ['AI service', 'AI サービス', 'Servicio de IA', 'Serviço de IA'],
    ['Name', '名前', 'Nombre', 'Nome'],
    ['Engine name', 'エンジン名', 'Nombre del motor', 'Nome do motor'],
    ['The server must allow this app to connect. For example, for Ollama add ${} to OLLAMA_ORIGINS and restart it.', 'サーバーがこのアプリからの接続を許可している必要があります。例: Ollama は OLLAMA_ORIGINS に $1 を加えて再起動します。', 'El servidor debe permitir que esta app se conecte. Por ejemplo, en Ollama agrega $1 a OLLAMA_ORIGINS y reinícialo.', 'O servidor precisa permitir a conexão deste app. Por exemplo, no Ollama adicione $1 a OLLAMA_ORIGINS e reinicie.'],
    ['e.g. https://example.com/v1', '例: https://example.com/v1', 'p. ej., https://example.com/v1', 'ex.: https://example.com/v1'],
    ['Server address', 'サーバーのアドレス', 'Dirección del servidor', 'Endereço do servidor'],
    [' (can be empty)', ' (空でも可)', ' (puede quedar vacío)', ' (pode ficar vazio)'],
    [' · ${} key', ' · キー$1個', ' · $1 clave', ' · $1 chave'],
    [' · ${} keys', ' · キー$1個', ' · $1 claves', ' · $1 chaves'],
    ['Show', '表示する', 'Mostrar', 'Mostrar'],
    ['Hide', '隠す', 'Ocultar', 'Ocultar'],
    ['Get a key ↗', 'キーを取得 ↗', 'Obtener una clave ↗', 'Obter uma chave ↗'],
    ['Get a key', 'キーを取得', 'Obtener una clave', 'Obter uma chave'],
    ['Load list', 'リストを読み込む', 'Cargar lista', 'Carregar lista'],
    ['Gemini model', 'Gemini モデル', 'Modelo de Gemini', 'Modelo do Gemini'],
    ['Enter the API key first', '先に API キーを入力してください', 'Primero escribe la clave de API', 'Primeiro digite a chave de API'],
    ['Loading the model list…', 'モデル一覧を読み込み中…', 'Cargando la lista de modelos…', 'Carregando a lista de modelos…'],
    ['No models available', '使えるモデルがありません', 'No hay modelos disponibles', 'Nenhum modelo disponível'],
    ['Loaded ${} model', 'モデル$1個を読み込みました', 'Se cargó $1 modelo', '$1 modelo carregado'],
    ['Loaded ${} models', 'モデル$1個を読み込みました', 'Se cargaron $1 modelos', '$1 modelos carregados'],
    ['Couldn’t load the model list: ', 'モデル一覧を読み込めませんでした: ', 'No se pudo cargar la lista de modelos: ', 'Não foi possível carregar a lista de modelos: '],
    ['Model', 'モデル', 'Modelo', 'Modelo'],
    ['Model name', 'モデル名', 'Nombre del modelo', 'Nome do modelo'],
    ['Loaded ${} model.', 'モデル$1個を読み込みました。', 'Se cargó $1 modelo.', '$1 modelo carregado.'],
    ['Loaded ${} models.', 'モデル$1個を読み込みました。', 'Se cargaron $1 modelos.', '$1 modelos carregados.'],
    ['The model list is empty. Type a name instead.', 'モデル一覧が空です。名前を直接入力してください。', 'La lista de modelos está vacía. Escribe el nombre.', 'A lista de modelos está vazia. Digite o nome.'],
    ['Slow · safe for limits', '遅い · 上限に余裕', 'Lento · seguro para los límites', 'Lento · seguro para os limites'],
    ['Normal', '標準', 'Normal', 'Normal'],
    ['Fast · may hit limits', '速い · 上限に達しやすい', 'Rápido · puede llegar al límite', 'Rápido · pode atingir o limite'],
    ['Concurrent requests', '同時リクエスト数', 'Solicitudes simultáneas', 'Solicitações simultâneas'],
    [' · default', ' · 既定', ' · predeterminado', ' · padrão'],
    ['1 (${})', '1 ($1)', '1 ($1)', '1 ($1)'],
    ['2 (${})', '2 ($1)', '2 ($1)', '2 ($1)'],
    ['3 (${})', '3 ($1)', '3 ($1)', '3 ($1)'],
    ['1 · default (${})', '1 · 既定 ($1)', '1 · predeterminado ($1)', '1 · padrão ($1)'],
    ['2 · default (${})', '2 · 既定 ($1)', '2 · predeterminado ($1)', '2 · padrão ($1)'],
    ['3 · default (${})', '3 · 既定 ($1)', '3 · predeterminado ($1)', '3 · padrão ($1)'],
    ['Test connection', '接続テスト', 'Probar conexión', 'Testar conexão'],
    ['Enter the model name', 'モデル名を入力してください', 'Escribe el nombre del modelo', 'Digite o nome do modelo'],
    ['Testing…', 'テスト中…', 'Probando…', 'Testando…'],
    ['Failed', '失敗', 'Falló', 'Falhou'],
    [' · all ${} keys', ' · キー$1個すべて', ' · las $1 claves', ' · todas as $1 chaves'],
    ['✓ Connected${} (${})', '✓ 接続しました$1 ($2)', '✓ Conectado$1 ($2)', '✓ Conectado$1 ($2)'],
    ['Only ${} of ${} keys connect — ${}', 'キー$2個のうち$1個だけ接続できます — $3', 'Solo se conectan $1 de $2 claves — $3', 'Só $1 de $2 chaves conectam — $3'],
    ['Add', '追加', 'Agregar', 'Adicionar'],
    ['Engine saved', 'エンジンを保存しました', 'Motor guardado', 'Motor salvo'],
    ['Engine added (at the bottom of the list; drag to reorder)', 'エンジンを追加しました (リストの一番下。ドラッグで並べ替え)', 'Motor agregado (al final de la lista; arrastra para reordenar)', 'Motor adicionado (no fim da lista; arraste para reordenar)'],
    ['Delete', '削除', 'Eliminar', 'Excluir'],
    ['Press again to delete', 'もう一度押すと削除', 'Presiona otra vez para eliminar', 'Aperte de novo para excluir'],
    ['Engine deleted', 'エンジンを削除しました', 'Motor eliminado', 'Motor excluído'],
    ['Name (auto if empty)', '名前 (空なら自動)', 'Nombre (automático si está vacío)', 'Nome (automático se vazio)'],
    ['Service', 'サービス', 'Servicio', 'Serviço'],
    ['Rewritten naturally, the way an English song lyric would read.', '英語の歌詞のように自然に書き直します。', 'Reescrita con naturalidad, como se leería la letra de una canción en inglés.', 'Reescrita com naturalidade, como se lê a letra de uma música em inglês.'],
    ['Translation style', '翻訳スタイル', 'Estilo de traducción', 'Estilo de tradução'],
    ['Translate to', '翻訳先', 'Traducir al', 'Traduzir para'],
    ['Review', '校正', 'Revisión', 'Revisão'],
    ['UI', '画面', 'Interfaz', 'Interface'],
    ['Don’t translate ad-lib lines', '合いの手はそのままにする', 'No traducir los ad-libs', 'Não traduzir os ad-libs'],
    ['Look up Korean spellings of names', '名前のハングル表記を調べる', 'Buscar cómo se escriben los nombres en coreano', 'Buscar como os nomes são escritos em coreano'],
    ['Looks up how this song’s artists and producers are written in Korean on Wikidata.', 'この曲のアーティストと制作者の名前の韓国語表記をウィキデータで調べます。', 'Busca en Wikidata cómo se escriben en coreano los artistas y productores de esta canción.', 'Busca no Wikidata como os artistas e produtores desta música são escritos em coreano.'],
    ['Test', 'テスト', 'Prueba', 'Teste'],
    ['Lines like “Yeah”, “Oh” or “Ha ha” are left as they are.', '「Yeah」「Oh」「Ha ha」のような行は翻訳しません。', 'Las líneas como “Yeah”, “Oh” o “Ha ha” se dejan como están.', 'Linhas como “Yeah”, “Oh” ou “Ha ha” ficam como estão.'],
    ['Fixes awkward lines in one more pass after translating (1 extra request)', '翻訳後に不自然な行をもう一度直します (リクエストが1回増えます)', 'Corrige las líneas poco naturales en una pasada más tras traducir (1 solicitud adicional)', 'Corrige as linhas pouco naturais em mais uma passada após traduzir (1 solicitação a mais)'],
    ['Translate into', '翻訳する言語', 'Traducir a', 'Traduzir para'],
    ['Language', '言語', 'Idioma', 'Idioma'],
    ['Today', '今日', 'Hoy', 'Hoje'],
    ['Yesterday', '昨日', 'Ayer', 'Ontem'],
    ['Choose your languages', '言語を選んでください', 'Elige tus idiomas', 'Escolha seus idiomas'],
    ['Translates into English (non-English songs only)', '英語に翻訳します (英語以外の曲のみ)', 'Traduce al inglés (solo canciones que no están en inglés)', 'Traduz para o inglês (só músicas que não estão em inglês)'],
    ['Translates into Korean', '韓国語に翻訳します', 'Traduce al coreano', 'Traduz para o coreano'],
    ['Translates into Japanese (non-Japanese lines only)', '日本語に翻訳します (日本語以外の行のみ)', 'Traduce al japonés (solo líneas que no están en japonés)', 'Traduz para o japonês (só linhas que não estão em japonês)'],
    ['Translates into Spanish (non-Spanish lines only)', 'スペイン語に翻訳します (スペイン語以外の行のみ)', 'Traduce al español (solo líneas que no están en español)', 'Traduz para o espanhol (só linhas que não estão em espanhol)'],
    ['Translates into Brazilian Portuguese (non-Portuguese lines only)', 'ポルトガル語 (ブラジル) に翻訳します (ポルトガル語以外の行のみ)', 'Traduce al portugués de Brasil (solo líneas que no están en portugués)', 'Traduz para o português do Brasil (só linhas que não estão em português)'],
    ['With 日本語, only non-Japanese lines are translated; Japanese lines stay as they are. Each language keeps its own saved translations.', '日本語では、日本語以外の行だけを翻訳し、日本語の行はそのまま残します。保存した翻訳は言語ごとに分かれています。', 'Con 日本語 solo se traducen las líneas que no están en japonés; las que ya lo están se dejan igual. Cada idioma guarda sus propias traducciones.', 'Com 日本語, só as linhas que não estão em japonês são traduzidas; as que já estão ficam como estão. Cada idioma guarda suas próprias traduções.'],
    ['With Español, only non-Spanish lines are translated; Spanish lines stay as they are. Each language keeps its own saved translations.', 'Español では、スペイン語以外の行だけを翻訳し、スペイン語の行はそのまま残します。保存した翻訳は言語ごとに分かれています。', 'Con Español solo se traducen las líneas que no están en español; las que ya lo están se dejan igual. Cada idioma guarda sus propias traducciones.', 'Com Español, só as linhas que não estão em espanhol são traduzidas; as que já estão ficam como estão. Cada idioma guarda suas próprias traduções.'],
    ['With Português (Brasil), only non-Portuguese lines are translated; Portuguese lines stay as they are. Each language keeps its own saved translations.', 'Português (Brasil) では、ポルトガル語以外の行だけを翻訳し、ポルトガル語の行はそのまま残します。保存した翻訳は言語ごとに分かれています。', 'Con Português (Brasil) solo se traducen las líneas que no están en portugués; las que ya lo están se dejan igual. Cada idioma guarda sus propias traducciones.', 'Com Português (Brasil), só as linhas que não estão em português são traduzidas; as que já estão ficam como estão. Cada idioma guarda suas próprias traduções.'],
    ['Rewritten naturally, the way a Japanese song lyric would read.', '日本語の歌詞のように自然に書き直します。', 'Reescrita con naturalidad, como se leería la letra de una canción japonesa.', 'Reescrita com naturalidade, como se lê a letra de uma música japonesa.'],
    ['Rewritten naturally, the way a Spanish-language song lyric would read.', 'スペイン語の歌詞のように自然に書き直します。', 'Reescrita con naturalidad, como se leería la letra de una canción en español.', 'Reescrita com naturalidade, como se lê a letra de uma música em espanhol.'],
    ['Rewritten naturally, the way a Brazilian song lyric would read.', 'ブラジルの歌詞のように自然に書き直します。', 'Reescrita con naturalidad, como se leería la letra de una canción brasileña.', 'Reescrita com naturalidade, como se lê a letra de uma música brasileira.'],
    ['Each language keeps its own saved translations.', '保存した翻訳は言語ごとに分かれています。', 'Cada idioma guarda sus propias traducciones.', 'Cada idioma guarda suas próprias traduções.'],
    ['With English, only non-English lines are translated; English lines stay as they are. Each language keeps its own saved translations.', 'English では、英語以外の行だけを翻訳し、英語の行はそのまま残します。保存した翻訳は言語ごとに分かれています。', 'Con English solo se traducen las líneas que no están en inglés; las que ya lo están se dejan igual. Cada idioma guarda sus propias traducciones.', 'Com English, só as linhas que não estão em inglês são traduzidas; as que já estão ficam como estão. Cada idioma guarda suas próprias traduções.'],
    ['Options', 'オプション', 'Opciones', 'Opções'],
    ['Line spacing', '行間', 'Espaciado', 'Espaço'],
    ['Default', '標準', 'Normal', 'Padrão'],
    ['Wide', '広い', 'Amplio', 'Amplo'],
    ['Wider', 'とても広い', 'Más amplio', 'Mais amplo'],
    ['Slightly wide', '少し広い', 'Algo amplio', 'Um pouco amplo'],
    ['Shift + click: settings', 'Shift + クリック: 設定', 'Shift + clic: configuración', 'Shift + clique: configurações'],
    ['Always', '常に', 'Siempre', 'Sempre'],
    ['Hidden', '非表示', 'Oculto', 'Oculto'],
    ['Shown', '表示中', 'Visible', 'Visível'],
    ['Text size', '文字サイズ', 'Tamaño', 'Tamanho'],
    ['Large', '大きい', 'Grande', 'Grande'],
    ['Larger', 'とても大きい', 'Más grande', 'Maior'],
    ['Brightness', '明るさ', 'Brillo', 'Brilho'],
    ['Bright', '明るい', 'Brillante', 'Claro'],
    ['Brighter', 'とても明るい', 'Más brillante', 'Mais claro'],
    ['Nearby blur', '前後のぼかし', 'Desenfoque', 'Desfoque'],
    ['Strong', '強い', 'Fuerte', 'Forte'],
    ['Stronger', 'とても強い', 'Más fuerte', 'Mais forte'],
    ['Saved songs', '保存した曲', 'Canciones', 'Músicas'],
    ['Saved size (approx.)', '保存サイズ (約)', 'Tamaño (aprox.)', 'Tamanho (aprox.)'],
    ['Search by song title or artist', '曲名またはアーティストで検索', 'Buscar por canción o artista', 'Buscar por música ou artista'],
    ['Search saved lyrics', '保存した歌詞を検索', 'Buscar en las letras guardadas', 'Buscar nas letras salvas'],
    ['Show more', 'もっと見る', 'Mostrar más', 'Mostrar mais'],
    ['No saved translations yet.\nTranslate a song with the translation button in the lyrics view and it will show up here.', '保存した翻訳はまだありません。\n歌詞画面の翻訳ボタンで曲を翻訳すると、ここに表示されます。', 'Aún no hay traducciones guardadas.\nTraduce una canción con el botón de traducción en la vista de letras y aparecerá aquí.', 'Ainda não há traduções salvas.\nTraduza uma música com o botão de tradução na tela de letras e ela aparecerá aqui.'],
    ['lines', '行', 'líneas', 'linhas'],
    ['Edited ${} line', '$1行編集済み', '$1 línea editada', '$1 linha editada'],
    ['Edited ${} lines', '$1行編集済み', '$1 líneas editadas', '$1 linhas editadas'],
    ['Untitled', '無題', 'Sin título', 'Sem título'],
    ['View lyrics of ${}', '$1の歌詞を見る', 'Ver la letra de $1', 'Ver a letra de $1'],
    ['Playing', '再生中', 'Reproduciendo', 'Tocando'],
    ['Play this song', 'この曲を再生', 'Reproducir esta canción', 'Tocar esta música'],
    ['Pause', '一時停止', 'Pausar', 'Pausar'],
    ['Resume', '再開', 'Reanudar', 'Retomar'],
    ['Couldn’t play this song', 'この曲を再生できませんでした', 'No se pudo reproducir esta canción', 'Não foi possível tocar esta música'],
    [' · ${} song', ' · $1曲', ' · $1 canción', ' · $1 música'],
    [' · ${} songs', ' · $1曲', ' · $1 canciones', ' · $1 músicas'],
    ['Loading…', '読み込み中…', 'Cargando…', 'Carregando…'],
    ['No songs match “${}”.', '「$r1」に一致する曲はありません。', 'Ninguna canción coincide con “$r1”.', 'Nenhuma música corresponde a “$r1”.'],
    ['Most recently translated · ${} song', '翻訳が新しい順 · $1曲', 'Traducidas más recientes · $1 canción', 'Traduzidas mais recentes · $1 música'],
    ['Most recently translated · ${} songs', '翻訳が新しい順 · $1曲', 'Traducidas más recientes · $1 canciones', 'Traduzidas mais recentes · $1 músicas'],
    ['Show more (${} more song)', 'もっと見る (残り$1曲)', 'Mostrar más ($1 canción más)', 'Mostrar mais (mais $1 música)'],
    ['Show more (${} more songs)', 'もっと見る (残り$1曲)', 'Mostrar más ($1 canciones más)', 'Mostrar mais (mais $1 músicas)'],
    ['Deleted the saved translation', '保存済みの翻訳を削除しました', 'Se eliminó la traducción guardada', 'A tradução salva foi excluída'],
    ['Copy', 'コピー', 'Copiar', 'Copiar'],
    ['Copied', 'コピーしました', 'Copiado', 'Copiado'],
    ['Couldn’t copy', 'コピーできませんでした', 'No se pudo copiar', 'Não foi possível copiar'],
    ['added', '追加済み', 'agregado', 'adicionado'],
    ['Free web translation, no key needed. Translation only (no styles or review).', 'キー不要の無料ウェブ翻訳です。翻訳のみ (スタイルと校正はありません)。', 'Traducción web gratuita, sin clave. Solo traduce (sin estilos ni revisión).', 'Tradução web gratuita, sem chave. Só traduz (sem estilos nem revisão).'],
    ['Needs a key. Goes through a relay server. Natural everyday translation', 'キーが必要です。中継サーバーを通ります。自然な日常の翻訳', 'Necesita una clave. Pasa por un servidor intermedio. Traducción cotidiana natural', 'Precisa de chave. Passa por um servidor intermediário. Tradução natural do dia a dia'],
    ['Not agreed', '未同意', 'Sin aceptar', 'Não aceito'],
    ['Skipped: you haven’t agreed to the relay notice. Open “Edit” and agree first.', 'スキップ中: 中継の案内にまだ同意していません。「編集」を開いて同意してください。', 'Omitido: no has aceptado el aviso del servidor intermedio. Abre “Editar” y acéptalo.', 'Pulado: você ainda não aceitou o aviso do servidor intermediário. Abra “Editar” e aceite.'],
    ['Relay address', '中継アドレス', 'Dirección del servidor intermedio', 'Endereço do servidor intermediário'],
    ['Put {url} where the DeepL address goes. Leave empty to use the Spicetify public relay.', 'DeepL のアドレスが入る場所に {url} と書いてください。空にすると Spicetify の公開中継を使います。', 'Pon {url} donde va la dirección de DeepL. Déjalo vacío para usar el servidor público de Spicetify.', 'Coloque {url} onde vai o endereço do DeepL. Deixe vazio para usar o servidor público do Spicetify.'],
    ['Use my own relay server', '自分の中継サーバーを使う', 'Usar mi propio servidor intermedio', 'Usar meu próprio servidor intermediário'],
    ['I agree that my lyric lines and DeepL key go through the Spicetify public relay', '歌詞の行と DeepL キーが Spicetify の公開中継を通ることに同意します', 'Acepto que mis líneas de letra y mi clave de DeepL pasen por el servidor público de Spicetify', 'Aceito que minhas linhas de letra e minha chave do DeepL passem pelo servidor público do Spicetify'],
    ['I agree that my lyric lines and DeepL key go through the relay I entered', '歌詞の行と DeepL キーが入力した中継を通ることに同意します', 'Acepto que mis líneas de letra y mi clave de DeepL pasen por el servidor que escribí', 'Aceito que minhas linhas de letra e minha chave do DeepL passem pelo servidor que digitei'],
    ['Your lyric lines and your DeepL key go through the relay address you entered. Song title and artist are not sent.', '歌詞の行と DeepL キーは、入力した中継アドレスを通ります。曲名とアーティスト名は送りません。', 'Las líneas de letra y tu clave de DeepL pasan por la dirección que escribiste. No se envían el título ni el artista.', 'As linhas de letra e sua chave do DeepL passam pelo endereço que você digitou. O título e o artista não são enviados.'],
    ['Your lyric lines and your DeepL key go through the Spicetify public relay (cors-proxy.spicetify.app), a server run by someone else, not by this extension. Song title and artist are not sent. It cannot be turned on without this.', '歌詞の行と DeepL キーは Spicetify の公開中継 (cors-proxy.spicetify.app) を通ります。この拡張ではなく、別の人が運営するサーバーです。曲名とアーティスト名は送りません。同意しないとオンにできません。', 'Las líneas de letra y tu clave de DeepL pasan por el servidor público de Spicetify (cors-proxy.spicetify.app), que administra otra persona, no esta extensión. No se envían el título ni el artista. Sin aceptarlo no se puede activar.', 'As linhas de letra e sua chave do DeepL passam pelo servidor público do Spicetify (cors-proxy.spicetify.app), mantido por outra pessoa, não por esta extensão. O título e o artista não são enviados. Sem aceitar, não dá para ligar.'],
    ['A free key (ending in :fx) is available with a DeepL API Free plan. Stored only on this computer.', 'DeepL API Free プランで無料キー (末尾が :fx) を取得できます。キーはこのパソコンにだけ保存されます。', 'Con el plan DeepL API Free hay una clave gratuita (termina en :fx). Se guarda solo en esta computadora.', 'Com o plano DeepL API Free há uma chave gratuita (termina em :fx). Ela fica salva só neste computador.'],
    ['Agree to the notice first', '先に案内に同意してください', 'Primero acepta el aviso', 'Primeiro aceite o aviso'],
    ['The relay address must start with https:// and contain {url}', '中継アドレスは https:// で始まり、{url} を含む必要があります', 'La dirección debe empezar con https:// y contener {url}', 'O endereço deve começar com https:// e conter {url}'],
    ['DeepL is on', 'DeepL をオンにしました', 'DeepL está activado', 'O DeepL está ligado'],
    ['DeepL saved', 'DeepL を保存しました', 'DeepL guardado', 'DeepL salvo'],
    ['${} characters', '$1文字', '$1 caracteres', '$1 caracteres'],
    ['${} characters sent', '$1文字を送信', '$1 caracteres enviados', '$1 caracteres enviados'],
    ['This translator has no styles', 'この翻訳機にはスタイルがありません', 'Este traductor no tiene estilos', 'Este tradutor não tem estilos'],
    ['DeepL did not answer in time', 'DeepL が時間内に応答しませんでした', 'DeepL no respondió a tiempo', 'O DeepL não respondeu a tempo'],
    ['Can’t connect to DeepL through your relay address', '入力した中継アドレスから DeepL に接続できません', 'No se puede conectar con DeepL a través de tu servidor intermedio', 'Não foi possível conectar ao DeepL pelo seu servidor intermediário'],
    ['Can’t connect to DeepL through the Spicetify relay server', 'Spicetify の中継サーバーから DeepL に接続できません', 'No se puede conectar con DeepL a través del servidor de Spicetify', 'Não foi possível conectar ao DeepL pelo servidor do Spicetify'],
    ['This key belongs to the other DeepL address', 'このキーはもう一方の DeepL アドレス用です', 'Esta clave es de la otra dirección de DeepL', 'Esta chave é do outro endereço do DeepL'],
    ['DeepL usage limit used up (456)${}', 'DeepL の使用上限に達しました (456)$1', 'Se agotó el límite de uso de DeepL (456)$1', 'O limite de uso do DeepL acabou (456)$1'],
    ['Unexpected DeepL response', 'DeepL の応答が想定と違います', 'Respuesta de DeepL inesperada', 'Resposta do DeepL inesperada'],
    ['DeepL returned a different number of lines', 'DeepL から返ってきた行数が違います', 'DeepL devolvió un número distinto de líneas', 'O DeepL devolveu um número diferente de linhas'],
    ['DeepL request failed', 'DeepL へのリクエストに失敗しました', 'Falló la solicitud a DeepL', 'Falha na solicitação ao DeepL'],
    ['Rename', '名前を変更', 'Cambiar nombre', 'Renomear'],
    ['Refresh list', 'リストを更新', 'Actualizar lista', 'Atualizar lista'],
    ['Today ${} request', '今日 リクエスト$1回', 'Hoy $1 solicitud', 'Hoje $1 solicitação'],
    ['Today ${} requests', '今日 リクエスト$1回', 'Hoy $1 solicitudes', 'Hoje $1 solicitações'],
    ['Delete engine', 'エンジンを削除', 'Eliminar motor', 'Excluir motor'],
    ['Checking the key…', 'キーを確認中…', 'Comprobando la clave…', 'Verificando a chave…'],
    ['Not connected · ${}', '未接続 · $1', 'Sin conexión · $1', 'Sem conexão · $1'],
    ['Delete this engine?', 'このエンジンを削除しますか？', '¿Eliminar este motor?', 'Excluir este motor?'],
    ['Connected (${})', '接続済み ($1)', 'Conectado ($1)', 'Conectado ($1)'],
    ['Connected', '接続済み', 'Conectado', 'Conectado'],
    ['Models: ${}', 'モデル: $1', 'Modelos: $1', 'Modelos: $1'],
    ['Refresh', '更新', 'Actualizar', 'Atualizar'],
    ['The top engine translates first. If it fails, the next one takes over.', '上のエンジンから順に翻訳し、失敗したら次のエンジンが引き継ぎます。', 'Traduce primero el motor de arriba. Si falla, sigue el siguiente.', 'O motor de cima traduz primeiro. Se falhar, o próximo assume.'],
    ['Translation quality', '翻訳の品質', 'Calidad de traducción', 'Qualidade da tradução'],
    ['Delete this engine', 'このエンジンを削除', 'Eliminar este motor', 'Excluir este motor'],
    ['No key needed', 'キー不要', 'No necesita clave', 'Não precisa de chave'],
    ['Needs a key (relay server)', 'キーが必要 (中継サーバー)', 'Necesita clave (servidor intermedio)', 'Precisa de chave (servidor intermediário)'],
    ['No engine is on yet', 'オンのエンジンがありません', 'Ningún motor activado', 'Nenhum motor ligado'],
    ['Add a free Gemini key, or turn on Google Translate, and translation starts right away.', '無料の Gemini キーを追加するか、Google 翻訳をオンにすると、すぐに翻訳が始まります。', 'Agrega una clave gratuita de Gemini o activa Google Traductor y la traducción empieza enseguida.', 'Adicione uma chave gratuita do Gemini ou ligue o Google Tradutor e a tradução começa na hora.'],
    ['Add a Gemini key', 'Gemini キーを追加', 'Agregar una clave de Gemini', 'Adicionar uma chave do Gemini'],
    ['Turn on Google Translate', 'Google 翻訳をオンにする', 'Activar Google Traductor', 'Ligar o Google Tradutor'],
    ['Languages set to match Spotify (${})', '言語を Spotify に合わせました ($1)', 'Idiomas ajustados según Spotify ($1)', 'Idiomas ajustados conforme o Spotify ($1)'],
    ['Interface language', '表示言語', 'Idioma de la interfaz', 'Idioma da interface'],
    ['More', 'その他のメニュー', 'Más', 'Mais'],
    ['Export lyrics', '歌詞を書き出す', 'Exportar letras', 'Exportar letras'],
    ['Import lyrics', '歌詞を読み込む', 'Importar letras', 'Importar letras'],
    ['Import backup', 'バックアップを読み込む', 'Importar copia de seguridad', 'Importar backup'],
    ['Press again', 'もう一度押す', 'Presiona otra vez', 'Aperte de novo'],
    ['Copy lyrics', '歌詞をコピー', 'Copiar la letra', 'Copiar a letra'],
    ['AI sent', 'AI の回答', 'La IA envió', 'A IA enviou'],
    ['Lines', '行ごと', 'Líneas', 'Linhas'],
    ['Translation', '翻訳', 'Traducción', 'Tradução'],
    ['Delete this song’s translation', 'この曲の翻訳を削除', 'Eliminar la traducción de esta canción', 'Excluir a tradução desta música'],
    ['Retranslate this line', 'この行を再翻訳', 'Retraducir esta línea', 'Retraduzir esta linha'],
    ['Change', '変更', 'Cambiar', 'Alterar'],
    ['Translated', '翻訳済み', 'Traducido', 'Traduzido'],
    ['Review: ${} line ›', '校正: $1行 ›', 'Revisión: $1 línea ›', 'Revisão: $1 linha ›'],
    ['Review: ${} lines ›', '校正: $1行 ›', 'Revisión: $1 líneas ›', 'Revisão: $1 linhas ›'],
    ['Translation log', '翻訳の記録', 'Registro de traducciones', 'Registro de traduções'],
    ['Every translation: version, style, model, tokens and failures. Kept after restart (last 50), never in backups. API keys are hidden.', 'すべての翻訳のバージョン、スタイル、モデル、トークン、失敗を表示します。再起動後も残り (最新50件)、バックアップには入りません。API キーは隠されます。', 'Cada traducción: versión, estilo, modelo, tokens y fallos. Se conserva al reiniciar (las últimas 50) y nunca entra en las copias. Las claves de API se ocultan.', 'Cada tradução: versão, estilo, modelo, tokens e falhas. Fica após reiniciar (as últimas 50) e nunca entra nos backups. As chaves de API ficam ocultas.'],
    ['No translations recorded yet', '翻訳の記録はまだありません', 'Aún no hay traducciones registradas', 'Ainda não há traduções registradas'],
    ['Copy last 5', '最新5件をコピー', 'Copiar las últimas 5', 'Copiar as últimas 5'],
    ['Copy this one', 'この記録をコピー', 'Copiar esta', 'Copiar esta'],
    ['Save lyrics file', '歌詞をファイルに保存', 'Guardar archivo de letras', 'Salvar arquivo de letras'],
    ['Copy with all lines', '全行を含めてコピー', 'Copiar con todas las líneas', 'Copiar com todas as linhas'],
    ['All lyrics and translations', 'すべての歌詞と翻訳', 'Todas las letras y traducciones', 'Todas as letras e traduções'],
    ['(no translation)', '(翻訳なし)', '(sin traducción)', '(sem tradução)'],
    ['Clear all', 'すべて消去', 'Borrar todo', 'Limpar tudo'],
    ['Press again to clear', 'もう一度押すと消去', 'Presiona otra vez para borrar', 'Aperte de novo para limpar'],
    ['Cleared', '消去しました', 'Borrado', 'Limpo'],
    ['Partly failed', '一部失敗', 'Fallo parcial', 'Falha parcial'],
    ['Cancelled', 'キャンセル済み', 'Cancelado', 'Cancelado'],
    ['Running', '実行中', 'En curso', 'Em andamento'],
    ['Done', '完了', 'Listo', 'Pronto'],
    ['One line', '1行', 'Una línea', 'Uma linha'],
    ['Version', 'バージョン', 'Versión', 'Versão'],
    ['Style', 'スタイル', 'Estilo', 'Estilo'],
    ['Requests', 'リクエスト', 'Solicitudes', 'Solicitações'],
    ['Tokens', 'トークン', 'Tokens', 'Tokens'],
    ['Time', '時間', 'Tiempo', 'Tempo'],
    ['(estimated)', '(推定)', '(estimado)', '(estimado)'],
    ['retry ${}', '再試行$1回目', 'reintento $1', 'nova tentativa $1'],
    ['${} lines', '$1行', '$1 líneas', '$1 linhas'],
    ['${} line', '$1行', '$1 línea', '$1 linha'],
    ['Errors', 'エラー', 'Errores', 'Erros'],
    ['Lines the cleanup changed (AI sent → shown)', '整形で変わった行 (AI の回答 → 表示)', 'Líneas que cambió la limpieza (enviado por la IA → mostrado)', 'Linhas alteradas pela limpeza (enviado pela IA → exibido)'],
    ['Shown:', '表示:', 'Se muestra:', 'Exibido:'],
    ['Nothing needed translating', '翻訳が必要な行はありませんでした', 'No había nada que traducir', 'Não havia nada para traduzir'],
    ['Failure log', '失敗の記録', 'Registro de fallos', 'Registro de falhas'],
    ['${} lines couldn’t be translated', '$1行を翻訳できませんでした', '$1 líneas no se pudieron traducir', '$1 linhas não puderam ser traduzidas'],
    ['${} line couldn’t be translated', '$1行を翻訳できませんでした', '$1 línea no se pudo traducir', '$1 linha não pôde ser traduzida'],
    ['Left in English', '英語のまま残りました', 'Quedó en inglés', 'Ficou em inglês'],
    ['Same as the original', '原文と同じです', 'Igual que el original', 'Igual ao original'],
    ['Not in the answer', '回答に含まれていませんでした', 'No estaba en la respuesta', 'Não estava na resposta'],
    ['asked ${} times', '$1回リクエスト', 'se pidió $1 veces', 'pedido $1 vezes'],
    ['asked ${} time', '$1回リクエスト', 'se pidió $1 vez', 'pedido $1 vez'],
    ['AI sent:', 'AI の回答:', 'La IA envió:', 'A IA enviou:'],
    ['and ${} more', 'ほか$1行', 'y $1 más', 'e mais $1'],
    ['Unknown song', '不明な曲', 'Canción desconocida', 'Música desconhecida'],
    ['Filter lines', '行を絞り込む', 'Filtrar líneas', 'Filtrar linhas'],
    ['All', 'すべて', 'Todas', 'Todas'],
    ['Edited by you', '自分で編集', 'Editadas por ti', 'Editadas por você'],
    ['Changed by review', '校正で変更', 'Cambiadas por la revisión', 'Alteradas pela revisão'],
    ['${} line edited by you', '自分で編集した行 $1', '$1 línea editada por ti', '$1 linha editada por você'],
    ['${} lines edited by you', '自分で編集した行 $1', '$1 líneas editadas por ti', '$1 linhas editadas por você'],
    ['${} line fixed by review', '校正で直した行 $1', '$1 línea corregida por la revisión', '$1 linha corrigida pela revisão'],
    ['${} lines fixed by review', '校正で直した行 $1', '$1 líneas corregidas por la revisión', '$1 linhas corrigidas pela revisão'],
    ['Click to edit the translation', 'クリックして翻訳を編集', 'Haz clic para editar la traducción', 'Clique para editar a tradução'],
    ['Edit line ${}', '$1行目を編集', 'Editar la línea $1', 'Editar a linha $1'],
    ['Restored ${} line to the translation from before the review', '$1行を校正前の翻訳に戻しました', 'Se restauró $1 línea a la traducción anterior a la revisión', '$1 linha voltou à tradução anterior à revisão'],
    ['Restored ${} lines to the translation from before the review', '$1行を校正前の翻訳に戻しました', 'Se restauraron $1 líneas a la traducción anterior a la revisión', '$1 linhas voltaram à tradução anterior à revisão'],
    ['Nothing to restore (the translation changed in the meantime)', '戻すものがありません (その間に翻訳が変わりました)', 'No hay nada que restaurar (la traducción cambió mientras tanto)', 'Nada para restaurar (a tradução mudou nesse meio-tempo)'],
    ['Lines fixed by review', '校正で直した行', 'Líneas corregidas por la revisión', 'Linhas corrigidas pela revisão'],
    ['Lines you edited', '自分で編集した行', 'Líneas que editaste', 'Linhas que você editou'],
    ['Restore the pre-review translation: ${}', '校正前の翻訳に戻す: $r1', 'Restaurar la traducción anterior a la revisión: $r1', 'Restaurar a tradução anterior à revisão: $r1'],
    ['Restore', '元に戻す', 'Restaurar', 'Restaurar'],
    ['Before', '変更前', 'Antes', 'Antes'],
    [' (edited translation)', ' (編集した翻訳)', ' (traducción editada)', ' (tradução editada)'],
    ['Edit translation: ${} (edited translation)', '翻訳を編集: $r1 (編集した翻訳)', 'Editar traducción: $r1 (traducción editada)', 'Editar tradução: $r1 (tradução editada)'],
    ['Edit translation: ${}', '翻訳を編集: $r1', 'Editar traducción: $r1', 'Editar tradução: $r1'],
    ['You can edit a song that is being translated once it finishes', '翻訳中の曲は、終わってから編集できます', 'Podrás editar la canción cuando termine de traducirse', 'Você poderá editar a música quando a tradução terminar'],
    ['Edit translation', '翻訳を編集', 'Editar traducción', 'Editar tradução'],
    ['Enter to save · Tab for next line · Esc to cancel', 'Enter で保存 · Tab で次の行 · Esc でキャンセル', 'Enter para guardar · Tab para la siguiente línea · Esc para cancelar', 'Enter para salvar · Tab para a próxima linha · Esc para cancelar'],
    ['Cancel', 'キャンセル', 'Cancelar', 'Cancelar'],
    ['Delete all saved translations?', '保存した翻訳をすべて削除しますか？', '¿Eliminar todas las traducciones guardadas?', 'Excluir todas as traduções salvas?'],
    ['Delete this song’s translation?', 'この曲の翻訳を削除しますか？', '¿Eliminar la traducción de esta canción?', 'Excluir a tradução desta música?'],
    ['Reset all edited lines to the original?', '編集した行をすべて元に戻しますか？', '¿Restablecer todas las líneas editadas?', 'Redefinir todas as linhas editadas?'],
    ['Undo all review fixes?', '校正での修正をすべて取り消しますか？', '¿Deshacer todas las correcciones de la revisión?', 'Desfazer todas as correções da revisão?'],
    ['Delete all', 'すべて削除', 'Eliminar todo', 'Excluir tudo'],
    ['Reset', 'リセット', 'Restablecer', 'Redefinir'],
    ['Undo', '取り消す', 'Deshacer', 'Desfazer'],
    ['Saved translations', '保存した翻訳', 'Traducciones guardadas', 'Traduções salvas'],
    ['Start translating', '翻訳を始める', 'Empezar a traducir', 'Começar a traduzir'],
    ['When to translate', '翻訳のタイミング', 'Cuándo traducir', 'Quando traduzir'],
    ['Keep translating', '続けて翻訳', 'Seguir traduciendo', 'Continuar traduzindo'],
    ['Show right away', 'すぐに表示', 'Mostrar enseguida', 'Mostrar na hora'],
    ['View translation', '翻訳を見る', 'Ver traducción', 'Ver tradução'],
    ['Settings', '設定', 'Configuración', 'Configurações'],
    ['API keys are not included', 'API キーは含まれません', 'Las claves de API no se incluyen', 'As chaves de API não são incluídas'],
    ['Songs and their translations', '曲とその翻訳', 'Canciones y sus traducciones', 'Músicas e suas traduções'],
    ['Engines, style and display', 'エンジン、スタイル、表示', 'Motores, estilo y visualización', 'Motores, estilo e exibição'],
    ['Imported settings', '設定を読み込みました', 'Configuración importada', 'Configurações importadas'],
    ['Go back to the translation from before editing', '編集前の翻訳に戻します', 'Volver a la traducción anterior a la edición', 'Voltar à tradução anterior à edição'],
    ['Retranslate', '再翻訳', 'Retraducir', 'Retraduzir'],
    ['Engine for retranslation', '再翻訳に使うエンジン', 'Motor para retraducir', 'Motor para retraduzir'],
    ['Style for retranslation', '再翻訳のスタイル', 'Estilo para retraducir', 'Estilo para retraduzir'],
    ['Google Translate has no styles', 'Google 翻訳にはスタイルがありません', 'Google Traductor no tiene estilos', 'O Google Tradutor não tem estilos'],
    ['Translate', '翻訳する', 'Traducir', 'Traduzir'],
    ['Sends the whole song as context · 1 request', '曲全体を文脈として送ります · リクエスト1回', 'Envía toda la canción como contexto · 1 solicitud', 'Envia a música inteira como contexto · 1 solicitação'],
    ['Couldn’t translate · ', '翻訳できませんでした · ', 'No se pudo traducir · ', 'Não foi possível traduzir · '],
    ['Apply', '適用', 'Aplicar', 'Aplicar'],
    ['Replaced with the retranslation', '再翻訳した内容に置き換えました', 'Reemplazada por la retraducción', 'Substituída pela retradução'],
    ['Now', '現在', 'Ahora', 'Agora'],
    ['New translation', '新しい翻訳', 'Traducción nueva', 'Nova tradução'],
    ['Same as the current translation', '今の翻訳と同じです', 'Igual que la traducción actual', 'Igual à tradução atual'],
    ['If you apply it, the line is saved as edited by you', '適用すると、自分で編集した行として保存されます', 'Si la aplicas, la línea se guarda como editada por ti', 'Se aplicar, a linha é salva como editada por você'],
    ['Saving…', '保存中…', 'Guardando…', 'Salvando…'],
    ['Couldn’t save. The saved translation was changed or deleted', '保存できませんでした。保存済みの翻訳が変更または削除されています', 'No se pudo guardar. La traducción guardada cambió o se eliminó', 'Não foi possível salvar. A tradução salva mudou ou foi excluída'],
    ['It can’t be empty. To hide the translation, type exactly the same text as the original', '空にはできません。翻訳を隠すには、原文とまったく同じ文を入力してください', 'No puede quedar vacía. Para ocultar la traducción, escribe exactamente el mismo texto que el original', 'Não pode ficar vazia. Para ocultar a tradução, digite exatamente o mesmo texto do original'],
    ['Restore all', 'すべて元に戻す', 'Restaurar todo', 'Restaurar tudo'],
    ['Delete song', '曲を削除', 'Eliminar canción', 'Excluir música'],
    ['Reset all lines you edited', '編集した行をすべてリセット', 'Restablecer todas las líneas que editaste', 'Redefinir todas as linhas que você editou'],
    ['Restores the lines you edited to their translation from before your edits. The song and other lines stay as they are', '編集した行を編集前の翻訳に戻します。曲とほかの行はそのままです', 'Devuelve las líneas que editaste a su traducción anterior. La canción y las demás líneas quedan igual', 'Devolve as linhas que você editou à tradução anterior. A música e as outras linhas ficam como estão'],
    ['Undo all review fixes', '校正での修正をすべて取り消す', 'Deshacer todas las correcciones de la revisión', 'Desfazer todas as correções da revisão'],
    ['Restores the lines fixed by review to their translation from before the review. The song and other lines stay as they are', '校正で直した行を校正前の翻訳に戻します。曲とほかの行はそのままです', 'Devuelve las líneas corregidas por la revisión a su traducción anterior. La canción y las demás líneas quedan igual', 'Devolve as linhas corrigidas pela revisão à tradução anterior. A música e as outras linhas ficam como estão'],
    ['Reset ${} line you edited', '編集した$1行をリセットしました', 'Se restableció $1 línea que editaste', '$1 linha que você editou foi redefinida'],
    ['Reset ${} lines you edited', '編集した$1行をリセットしました', 'Se restablecieron $1 líneas que editaste', '$1 linhas que você editou foram redefinidas'],
    ['Nothing to restore', '戻すものがありません', 'No hay nada que restaurar', 'Nada para restaurar'],
    ['Undo review', '校正を取り消す', 'Deshacer la revisión', 'Desfazer a revisão'],
    ['Restores the translation from before the review', '校正前の翻訳に戻します', 'Restaura la traducción anterior a la revisión', 'Restaura a tradução anterior à revisão'],
    ['Before your edit', '編集前', 'Antes de tu edición', 'Antes da sua edição'],
    ['Before review', '校正前', 'Antes de la revisión', 'Antes da revisão'],
    [' (add the API keys of your AI engines again)', ' (AI エンジンの API キーをもう一度入力してください)', ' (agrega de nuevo las claves de API de tus motores de IA)', ' (adicione de novo as chaves de API dos seus motores de IA)'],
    ['Imported ${} song${}', '$1曲の翻訳を読み込みました$2', 'Se importó $1 canción$2', '$1 música importada$2'],
    ['Imported ${} songs${}', '$1曲の翻訳を読み込みました$2', 'Se importaron $1 canciones$2', '$1 músicas importadas$2'],
    ['Import failed: ', '読み込みに失敗しました: ', 'Falló la importación: ', 'Falha ao importar: '],
    ['Export contents', '書き出した内容', 'Contenido exportado', 'Conteúdo exportado'],
    ['Neither the save dialog nor the clipboard was available. Select all of the text below (Ctrl+A / Cmd+A), copy it, paste it into a text editor and save it as a .json file. Later, choose that file with “Import”.', '保存画面もクリップボードも使えませんでした。下のテキストをすべて選択 (Ctrl+A / Cmd+A) してコピーし、テキストエディターに貼り付けて .json ファイルとして保存してください。あとで「読み込む」からそのファイルを選べます。', 'No se pudo usar ni la ventana de guardado ni el portapapeles. Selecciona todo el texto de abajo (Ctrl+A / Cmd+A), cópialo, pégalo en un editor de texto y guárdalo como archivo .json. Después elige ese archivo con “Importar”.', 'Não foi possível usar a janela de salvar nem a área de transferência. Selecione todo o texto abaixo (Ctrl+A / Cmd+A), copie, cole em um editor de texto e salve como arquivo .json. Depois escolha esse arquivo em “Importar”.'],
    ['Couldn’t read the file', 'ファイルを読めませんでした', 'No se pudo leer el archivo', 'Não foi possível ler o arquivo'],
    ['Lyrics file saved', '歌詞ファイルを保存しました', 'Archivo de letras guardado', 'Arquivo de letras salvo'],
    ['No saved translations yet', '保存した翻訳はまだありません', 'Aún no hay traducciones guardadas', 'Ainda não há traduções salvas'],
    ['Copied to the clipboard. Paste it into a text editor and save it as a .json file', 'クリップボードにコピーしました。テキストエディターに貼り付けて .json ファイルとして保存してください', 'Copiado al portapapeles. Pégalo en un editor de texto y guárdalo como archivo .json', 'Copiado para a área de transferência. Cole em um editor de texto e salve como arquivo .json'],
    ['Import', '読み込む', 'Importar', 'Importar'],
    ['Saved lyrics', '保存した歌詞', 'Letras guardadas', 'Letras salvas'],
    ['Delete all saved translations', '保存した翻訳をすべて削除', 'Eliminar todas las traducciones guardadas', 'Excluir todas as traduções salvas'],
    ['Manage', '管理', 'Administrar', 'Gerenciar'],
    ['Backup', 'バックアップ', 'Copia de seguridad', 'Backup'],
    ['Translate this song again from scratch. Lines you edited stay as they are', 'この曲を最初から翻訳し直します。編集した行はそのままです', 'Traduce esta canción de nuevo desde cero. Las líneas que editaste quedan igual', 'Traduz esta música de novo do zero. As linhas que você editou ficam como estão'],
    ['Retranslating; your ${} edited line stay as they are', '編集した$1行はそのままにして再翻訳します', 'Retraduciendo; $1 línea que editaste queda igual', 'Retraduzindo; $1 linha que você editou fica como está'],
    ['Retranslating; your ${} edited lines stay as they are', '編集した$1行はそのままにして再翻訳します', 'Retraduciendo; $1 líneas que editaste quedan igual', 'Retraduzindo; $1 linhas que você editou ficam como estão'],
    ['Only lines you edited are left, so there is nothing to retranslate', '残っているのは編集した行だけなので、再翻訳するものがありません', 'Solo quedan líneas que editaste, así que no hay nada que retraducir', 'Só restam linhas que você editou, então não há nada para retraduzir'],
    ['Delete this song’s saved translation (it won’t be translated again right away)', 'この曲の保存済み翻訳を削除します (すぐに再翻訳はされません)', 'Elimina la traducción guardada de esta canción (no se volverá a traducir enseguida)', 'Exclui a tradução salva desta música (ela não será traduzida de novo na hora)'],
    ['You can delete a song that is being translated once it finishes', '翻訳中の曲は、終わってから削除できます', 'Podrás eliminar la canción cuando termine de traducirse', 'Você poderá excluir a música quando a tradução terminar'],
    ['Deleted this song’s saved translation', 'この曲の保存済み翻訳を削除しました', 'Se eliminó la traducción guardada de esta canción', 'A tradução salva desta música foi excluída'],
    ['Your ${} edited line will be deleted too · press once more', '編集した$1行も削除されます · もう一度押してください', 'También se eliminará $1 línea que editaste · presiona otra vez', '$1 linha que você editou também será excluída · aperte de novo'],
    ['Your ${} edited lines will be deleted too · press once more', '編集した$1行も削除されます · もう一度押してください', 'También se eliminarán $1 líneas que editaste · presiona otra vez', '$1 linhas que você editou também serão excluídas · aperte de novo'],
    [' · ${} line edited by you', ' · 自分で編集した行 $1', ' · $1 línea editada por ti', ' · $1 linha editada por você'],
    [' · ${} lines edited by you', ' · 自分で編集した行 $1', ' · $1 líneas editadas por ti', ' · $1 linhas editadas por você'],
    ['Saved translation: ${} line${}${}', '保存した翻訳: $1行$2$3', 'Traducción guardada: $1 línea$2$3', 'Tradução salva: $1 linha$2$3'],
    ['Saved translation: ${} lines${}${}', '保存した翻訳: $1行$2$3', 'Traducción guardada: $1 líneas$2$3', 'Tradução salva: $1 linhas$2$3'],
    ['spicy-ko2 settings', 'spicy-ko2 の設定', 'Configuración de spicy-ko2', 'Configurações do spicy-ko2'],
    ['Back', '戻る', 'Atrás', 'Voltar'],
    ['Other', 'その他', 'Otros', 'Outros'],
    ['None', 'なし', 'Ninguno', 'Nenhum'],
    ['${} on', '$1個オン', 'Activas: $1', 'Ligadas: $1'],
    ['Version ${}', 'バージョン $1', 'Versión $1', 'Versão $1'],
    ['Not translated', '未翻訳', 'Sin traducir', 'Sem tradução'],
    ['Turn on an engine', 'エンジンをオンにする', 'Activar un motor', 'Ligar um motor'],
    ['Translation language', '翻訳の言語', 'Idioma de traducción', 'Idioma da tradução'],
    ['Keep translating the next songs', '次の曲も続けて翻訳', 'Seguir traduciendo las próximas', 'Continuar traduzindo as próximas'],
    ['Show saved translations right away', '保存した翻訳をすぐ表示', 'Mostrar enseguida las guardadas', 'Mostrar as salvas na hora'],
    ['Sidebar button at the bottom right', 'サイドバーのボタンを右下に', 'Botón lateral abajo a la derecha', 'Botão lateral no canto inferior'],
    ['Translation language is on this screen, interface language under Other', '翻訳の言語はこの画面、表示言語は「その他」で変えられます', 'El idioma de traducción está en esta pantalla; el de la interfaz, en “Otros”', 'O idioma da tradução fica nesta tela; o da interface, em “Outros”'],
    ['Save', '保存', 'Guardar', 'Salvar'],
    ['Translating', '翻訳中', 'Traduciendo', 'Traduzindo'],
    ['No model name', 'モデル名がありません', 'Falta el nombre del modelo', 'Falta o nome do modelo'],
    ['No engine info', 'エンジンの情報がありません', 'Faltan los datos del motor', 'Faltam os dados do motor'],
    ['Skipped: no API key. Add it under “Edit”.', 'API キーがないためスキップしています。「編集」で入力してください。', 'Omitido: falta la clave de API. Agrégala en “Editar”.', 'Pulado: falta a chave de API. Adicione em “Editar”.'],
    ['Skipped: no model name. Add it under “Edit”.', 'モデル名がないためスキップしています。「編集」で入力してください。', 'Omitido: falta el nombre del modelo. Agrégalo en “Editar”.', 'Pulado: falta o nome do modelo. Adicione em “Editar”.'],
    ['Skipped: no engine info. Add it under “Edit”.', 'エンジンの情報がないためスキップしています。「編集」で入力してください。', 'Omitido: faltan los datos del motor. Agrégalos en “Editar”.', 'Pulado: faltam os dados do motor. Adicione em “Editar”.'],
    ['DeepL doesn’t support this.', 'DeepL では使えません。', 'DeepL no admite esto.', 'O DeepL não oferece isso.'],
    ['Google Translate doesn’t support this.', 'Google 翻訳では使えません。', 'Google Traductor no admite esto.', 'O Google Tradutor não oferece isso.'],
    ['No lyrics saved yet (only the newest 20 translations keep them)', '保存された歌詞がありません (最新20件の翻訳だけが歌詞を残します)', 'Aún no hay letras guardadas (solo las 20 traducciones más recientes las conservan)', 'Ainda não há letras salvas (só as 20 traduções mais recentes as mantêm)'],
    ['Saved', '保存しました', 'Guardado', 'Salvo'],
    ['Copied to the clipboard', 'クリップボードにコピーしました', 'Copiado al portapapeles', 'Copiado para a área de transferência'],
    ['Couldn’t save', '保存できませんでした', 'No se pudo guardar', 'Não foi possível salvar'],
    ['Retranslate as ${}', '$1で再翻訳', 'Retraducir en $1', 'Retraduzir em $1']
  ];
  const LAT = /[A-Za-z≈]/;
  // Still English prose after conversion (names, model ids, numbers are not)
  const PLAIN_EN = /(^|\s)[a-z]{3,}(?=[\s.,!?)]|$)/;
  // Lookup table of one display language, built on first use. out: texts we already converted, so an own Spanish or Portuguese text is never converted again as if it were English
  function buildUi(list) {
    const T = { exact: new Map(), pats: [], patsB: [], head: [], tail: [], out: new Set() };
    const rows = list.slice();
    // A row starting with " · " also applies to the piece after it when converting piece by piece
    list.forEach(([k, v]) => { if (k.startsWith(' · ') && v.startsWith(' · ')) rows.push([k.slice(3), v.slice(3)]); });
    rows.forEach(([k, v]) => {
      if (k.includes('${}')) {
        const parts = k.split('${}');
        const re = new RegExp('^' + parts.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)') + '$', 's');
        // Rows with fixed leading text are tried on the whole text first, the rest after the " · " split.
        // A row opening with a bare value ("${} keys") takes only a number, so it cannot swallow a longer sentence
        (/^[^$ ]/.test(k) ? T.pats : T.patsB).push({ re, to: v, len: parts.join('').length, num: (k.startsWith('${}') && !k.includes(' · ')) || k.startsWith(' · ${}') });
      } else {
        T.exact.set(k, v);
        if (/[ (]$/.test(k) && k.trim()) T.head.push([k, v]); // Leading part only ("Error — " + content)
        else if (/^ /.test(k)) T.tail.push([k, v]); // Trailing part only (name + " included")
      }
    });
    T.pats.sort((a, b) => b.len - a.len);
    T.patsB.sort((a, b) => b.len - a.len);
    return T;
  }
  const uiTabs = {};
  const uiTab = () => { const l = S.ui; return uiTabs[l] || (uiTabs[l] = buildUi(l === 'ko' ? UI_KO : l === 'en' ? [] : UI_TR.map(r => [r[0], r[UI_TR_COLS.indexOf(l) + 1]]))); };
  // Converts one whole text and remembers the result (Korean needs no memory: its texts are told apart by script)
  function uiConv(s) {
    const r = utx(s, 0);
    if (r !== s && S.ui !== 'ko') { const o = uiTab().out; if (o.size > 4000) o.clear(); o.add(r); }
    return r;
  }
  // $1 = converted capture, $r1 = capture as is (user text)
  const fillKo = (ko, m, dep) => ko.replace(/\$(r?)(\d)/g, (_, r, d) => (r ? m[d] || '' : utx(m[d] || '', dep + 1)));
  function utx(s, dep) {
    if (!LAT.test(s) || dep > 6) return s;
    const T = uiTab();
    if (T.out.has(s)) return s;
    const hit = T.exact.get(s);
    if (hit !== undefined) return hit;
    for (const p of T.pats) {
      const m = p.re.exec(s);
      if (m && (!p.num || /^[\d,.]+$/.test(m[1]))) return fillKo(p.to, m, dep);
    }
    // Text joined with " · " is tried piece by piece; used if every piece changes, else matched whole
    if (s.includes(' · ')) { const parts = s.split(' · '), segs = parts.map(x => utx(x, dep + 1)); if (segs.every((x, i) => x !== parts[i] || T.out.has(x) || !LAT.test(x) || !PLAIN_EN.test(x))) return segs.join(' · '); }
    for (const p of T.patsB) {
      const m = p.re.exec(s);
      if (m && (!p.num || /^[\d,.]+$/.test(m[1]))) return fillKo(p.to, m, dep);
    }
    for (const [k, v] of T.head) if (s.length > k.length && s.startsWith(k)) return v + utx(s.slice(k.length), dep + 1);
    for (const [k, v] of T.tail) if (s.length > k.length && s.endsWith(k)) return utx(s.slice(0, s.length - k.length), dep + 1) + v;
    if (s.includes(' · ')) { const r = s.split(' · ').map(x => utx(x, dep + 1)).join(' · '); if (r !== s) return r; }
    const pm = /^(.*\S) \(([^()]*)\)$/.exec(s);
    if (pm) { const a = utx(pm[1], dep + 1), b = utx(pm[2], dep + 1); if (a !== pm[1] || b !== pm[2]) return a + ' (' + b + ')'; }
    const cm = /^([^:\n]{1,40}): ([\s\S]+)$/.exec(s); // "Gemini: usage limit…": only the trailing part is converted
    if (cm) { const b = utx(cm[2], dep + 1); if (b !== cm[2]) return utx(cm[1], dep + 1) + ': ' + b; }
    const core = s.trim();
    if (core && core !== s) { const i = s.indexOf(core); return s.slice(0, i) + utx(core, dep + 1) + s.slice(i + core.length); }
    return s;
  }
  // Converts notices, titles and labels to the display language (unchanged for Korean).
  // Korean wording that differs from another use of the same English text (the table holds one Korean per English)
  // tr: the wording in the other languages where the English text can't be looked up (it opens with a name)
  const kx = (en, ko, tr) => { if (!S || S.ui === 'en') return en; if (S.ui === 'ko') return ko; const r = tr && tr[S.ui]; if (r) { uiTab().out.add(r); return r; } return ut(en); };
  const ISSUE_KO = { 'engine info': '엔진 정보가', 'API key': 'API 키가', 'model name': '모델 이름이', consent: '동의가' };
  const ut = s => (S && S.ui !== 'en' && typeof s === 'string' && LAT.test(s) ? uiConv(s) : s);
  // Settings window text is converted by an observer so redraws follow too
  const UI_ATTRS = ['title', 'aria-label', 'placeholder'];
  const uiRaw = n => { const el = n.nodeType === 1 ? n : n.parentElement; return !!(el && el.closest && el.closest('[data-sko-raw]')); };
  const uiDone = new WeakMap(); // node → text/attributes we wrote last (converting our own output again would change user text inside it)
  function uiText(n) {
    const s = n.data;
    if (!LAT.test(s) || uiRaw(n) || uiDone.get(n) === s) return;
    const tc = n.parentElement && n.parentElement.closest('[data-tc]'); // Tells apart the same text in different places (tab "Save" / button "Save")
    let r = tc ? uiTab().exact.get(tc.getAttribute('data-tc') + ':' + s.trim()) : undefined;
    if (r === undefined) r = uiConv(s);
    if (r !== s) { n.data = r; uiDone.set(n, r); }
  }
  function uiAttrs(el) {
    if (uiRaw(el)) return;
    for (const a of UI_ATTRS) {
      const v = el.getAttribute(a);
      const done = uiDone.get(el) || {};
      if (v && LAT.test(v) && done[a] !== v) { const r = uiConv(v); if (r !== v) { el.setAttribute(a, r); done[a] = r; uiDone.set(el, done); } }
    }
  }
  function uiTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { uiText(root); return; }
    if (root.nodeType !== 1 || uiRaw(root)) return;
    uiAttrs(root);
    const tw = root.ownerDocument.createTreeWalker(root, 5, { acceptNode: n => (n.nodeType === 1 && n.hasAttribute('data-sko-raw') ? 2 : 1) });
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeType === 3) uiText(n); else uiAttrs(n); }
  }
  function uiWatch(root) {
    if (typeof MutationObserver !== 'function') return;
    new MutationObserver(recs => {
      if (S.ui === 'en') return;
      for (const r of recs) {
        if (r.type === 'childList') r.addedNodes.forEach(uiTree);
        else if (r.type === 'characterData') uiText(r.target);
        else if (r.type === 'attributes') uiAttrs(r.target);
      }
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: UI_ATTRS });
  }

  // Settings; former "advanced" values are now fixed
  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const MAX_OUT = 16384; // Receivable response length (a translation is far shorter)
  function defaults() {
    return {
      ver: 4, // Settings format: 3 = Gemini in the engine list (custom; built in before 2.10); 4 = review mode and missing-line retry instead of A·B
      order: ['gemini', 'google'],
      on: { gemini: false, google: false },
      deepl: { ok: false, proxy: '' }, // ok: relay notice agreed; proxy: own relay address (empty = Spicetify public relay)
      gone: ['deepl'], // Built-in engines not in the list (DeepL isn't added on a fresh install; needs a relay agreement); added via "Add engine"
      // AI engine definitions [{id, type, name, base, model}]; keys are stored separately. Gemini only at first
      custom: [{ id: 'gemini', type: 'gemini', name: '', base: '', model: '' }], // No model until the user picks one
      models: [], // Model list fetched from Gemini (shared by all Gemini engines)
      ui: detectUi(), // Display language (UI_LANGS). Follows the Spotify language at first
      uiSeen: '', // Spotify language when the language notice was dismissed; empty on a fresh install (the notice shows only then)
      lang: detectUi(), // Translation language (LANG_INFO). Follows the display language at first; records are stored per language
      style: 'context', // Context on a fresh install
      sizeLv: 0, // Translation size level (0 default / 1 large / 2 larger)
      gapOn: false, // Widen the gap between lyrics (off = Spicy's gap, the default since 1.29.1)
      gapLv: 0, // Gap level when widened (0 slightly wide / 1 wide / 2 wider)
      gapV: 2, // Gap format: 2 = Spicy's gap is the default; missing means widening was the default, converted below
      blurLv: 0, // Blur of past / upcoming lines (0 default / 1 strong / 2 stronger), growing from the line next to the active one
      brightLv: 0, // Translation brightness of the line being sung (0 default / 1 bright / 2 brighter); other lines stay default
      brightV: 2, // Brightness format: 2 = three levels; missing means the old four-level value, converted below
      review: false, // Review mode: after translating, reviews the whole song once and fixes awkward lines (formerly B)
      skipFill: false, // Skip ad-lib-only lines ("Yeah, yeah", "Ha, ha, ha", single words). Off (default) translates every line. The old fillTr is not read
      start: 'press', // When translation runs: 'press' = only the song the button was pressed on (default); 'always' = every next song too
      savedShow: 'auto', // Press-only mode: songs with a saved translation show it at once ('auto') or only when pressed ('press')
      cardBR: false, // Sidebar lyrics: the translate button at the bottom right instead of in the card's button row
      nameSearch: true // Look up on Wikidata how the song's artists and producers are written in Korean (only those names are sent; words from the lyrics never are, since 1.33.0)
    };
  }
  // Address cleanup: https (http allowed for this computer); no account info, "?" or "#" so no secrets reach exports. null if invalid, '' if empty
  function cleanBase(raw) {
    let t = String(raw == null ? '' : raw).trim();
    if (!t) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
    let u;
    try { u = new URL(t); } catch (e) { return null; }
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    if (u.username || u.password || u.search || u.hash) return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  }
  const ENGINE_ID = /^(gemini|c[a-z0-9]{3,10})$/;
  // Engines whose retired model was replaced: id → original model (shown in the engine list and edit field)
  const retired = new Map();
  // Keeps only safe values from saved settings or a backup (removed DeepL and Google Cloud engines drop out here)
  function sanitizeCustom(list) {
    const out = [], seen = new Set();
    (Array.isArray(list) ? list : []).forEach(c => {
      if (!c || typeof c !== 'object' || out.length >= MAX_AI) return;
      const type = typeof c.type === 'string' && AI_TYPES[c.type] ? c.type : '';
      const id = typeof c.id === 'string' && ENGINE_ID.test(c.id) ? c.id : '';
      const base = type === 'gemini' ? '' : cleanBase(c.base);
      if (!type || !id || seen.has(id) || base === null) return;
      seen.add(id);
      let model = String(c.model == null ? '' : c.model).trim().slice(0, 100);
      if (type === 'gemini') {
        const m = model.replace(/^models\//, '');
        if (m) { model = liveModel(m); if (model !== m) retired.set(id, m); } else model = '';
      }
      const o = { id, type, name: String(c.name == null ? '' : c.name).trim().slice(0, 40), base, model };
      const par = Number(c.par);
      if (par === 1 || par === 2 || par === 3) o.par = par; // Concurrent requests (default if missing)
      out.push(o);
    });
    return out;
  }
  // What changed in the settings-format migration (notified once at startup)
  const migNote = [];
  // Own DeepL relay: must be https:// and contain {url} where the DeepL address goes; anything else is dropped (it would receive the key)
  function cleanRelay(u) {
    u = String(u == null ? '' : u).trim();
    if (!u || u.length > 300 || !/^https:\/\/[^\s{}]+\{url\}[^\s{}]*$/.test(u)) return '';
    try { const x = new URL(u.replace('{url}', 'https://api.deepl.com/v2/translate')); return x.protocol === 'https:' ? u : ''; } catch (e) { return ''; }
  }
  const cleanDeepl = v => { const o = v && typeof v === 'object' ? v : {}; return { ok: o.ok === true && o.removed !== true, proxy: cleanRelay(o.proxy) }; };
  function normalize(j) {
    const d = defaults();
    j = j && typeof j === 'object' ? j : {};
    const fresh = !Object.keys(j).length;
    const custom = fresh ? d.custom.map(c => ({ ...c })) : sanitizeCustom(j.custom);
    // 2.9 and earlier: Gemini was built in; moved to an AI engine with id 'gemini' (order, on state and model unchanged)
    if (!fresh && !(Number(j.ver) >= 3) && !custom.some(c => c.id === 'gemini') && custom.length < MAX_AI) {
      const m = typeof j.model === 'string' && j.model.trim() ? j.model.trim().replace(/^models\//, '').slice(0, 100) : DEFAULT_GEMINI;
      if (liveModel(m) !== m) retired.set('gemini', m);
      custom.unshift({ id: 'gemini', type: 'gemini', name: '', base: '', model: liveModel(m) });
    }
    // Deleted built-in engines stay out (1.4.1 kept a deleted DeepL in deepl.removed)
    const gone = BUILTIN.filter(k => (fresh && d.gone.includes(k)) || (Array.isArray(j.gone) && j.gone.includes(k)) || (k === 'deepl' && j.deepl && j.deepl.removed === true));
    const ids = BUILTIN.filter(k => !gone.includes(k)).concat(custom.map(c => c.id)); // Filters out ids of engines that no longer exist (Bing etc.)
    const order = [];
    (Array.isArray(j.order) ? j.order : fresh ? d.order : []).forEach(k => { if (ids.includes(k) && !order.includes(k)) order.push(k); });
    ids.forEach(k => { if (!order.includes(k)) order.push(k); });
    const on = {};
    ids.forEach(k => { on[k] = !!(j.on && typeof j.on === 'object' && j.on[k] === true); });
    const int = (v, lo, hi, def) => { v = parseInt(v, 10); return isNaN(v) ? def : Math.min(hi, Math.max(lo, v)); };
    const models = (Array.isArray(j.models) ? j.models : [])
      .map(m => (typeof m === 'string' ? { id: m, name: m } : m && typeof m.id === 'string' ? { id: m.id, name: String(m.name || m.id) } : null))
      .filter(m => m && !RETIRED[m.id]).slice(0, 100); // Removes retired models from a previously fetched list
    // 3 and earlier: A (whole-song context) maps to the context style and B (polish) to review mode; old style ids go through normStyle
    const old4 = !fresh && !(Number(j.ver) >= 4);
    let style = normStyle(j.style) || (fresh ? d.style : 'free'); // Old settings without a style use the old default (free)
    let review = j.review === true;
    if (old4) {
      if (typeof j.refine === 'boolean') review = j.refine;
      if (j.better === true && style !== 'context') { style = 'context'; migNote.push('You were using mode A, so the translation style was switched to “Context”'); }
    }
    return {
      ver: 4,
      order,
      on,
      custom,
      models,
      lang: langOk(j.lang) ? j.lang : d.lang,
      ui: uiOk(j.ui) ? j.ui : detectUi(),
      uiSeen: uiOk(j.uiSeen) ? j.uiSeen : (fresh ? '' : detectUi()),
      style,
      sizeLv: int(j.sizeLv, 0, 2, d.sizeLv),
      // Before 1.29.1 the first widened level was the default, so a stored one is not a choice: it becomes Spicy's gap once. Wide / wider were chosen and stay
      gapOn: Number(j.gapV) >= 2 ? j.gapOn === true : j.gapOn !== false && int(j.gapLv, 0, 2, 0) > 0,
      gapV: 2,
      gapLv: int(j.gapLv, 0, 2, d.gapLv),
      blurLv: int(j.blurLv, 0, 2, d.blurLv),
      // Old four levels → three: default·bright → default, brighter → bright, brightest → brighter
      brightLv: Number(j.brightV) >= 2 ? int(j.brightLv, 0, 2, d.brightLv) : [0, 0, 1, 2][int(j.brightLv, 0, 3, 0)],
      brightV: 2,
      review,
      skipFill: j.skipFill === true,
      nameSearch: j.nameSearch !== false,
      start: j.start === 'always' ? 'always' : 'press',
      savedShow: j.savedShow === 'press' ? 'press' : 'auto',
      cardBR: j.cardBR === true,
      deepl: cleanDeepl(j.deepl),
      gone
    };
  }
  // Levels: translation size = % of the line's lyric size; space below = % of the translation font size
  const SIZE_LV = [58, 70, 82];
  const GAP_LV = [70, 115, 160];
  // Blur: raises every non-active line to at least this many px. Spicy gives 1.25px one step away, 2.5px two, 3.75px three, so 'strong' blurs the neighbour like a line two steps away and 'stronger' like three
  const BLUR_LV = [0, 2.5, 3.75];
  // Brightness multiplier for the translation of the line being sung (others stay default).
  // Word-synced: default = brightness of the line's unsung original (100%), bright 115%, brighter 173% (measured in Spotify).
  // Line-synced: old four levels shifted down one step. BRIGHT_CAP caps the glyph alpha: 0.6 for the first two levels, 0.9 for 'brighter'
  const BRIGHT_LV = [1, 1.15, 1.73];
  const BRIGHT_LV_LS = [1.3, 1.6, 2.4];
  const BRIGHT_CAP = [0.6, 0.66, 0.98]; // 1.28.4: the default is now the romanization row's 0.5525, so the caps leave room for 1.15x and 1.73x of it
  // Alpha Spicy uses for unsung original glyphs (measured in Spotify); fallback when it can't be measured
  const UNSUNG_A = 0.3;
  const ROMAN_A = 0.65 * 0.85; // The brightness of Spicy's romanization row on the line being sung (opacity 0.65 x --gradient-alpha 0.85): the translation's default (1.28.4)
  // Seen brightness is one value based on word-synced lyrics (line-synced and Static use the same).
  // Not-yet-sung line: exactly Spicy's unsung brightness; line being sung: TONE_ACT × that line's unsung brightness; past line: TONE_SUNG × sung brightness (darker than the original)
  const TONE_ACT = 1, TONE_SUNG = 0.71;
  // Gap between original and translation = GAP_IN × the gap below the translation (--sko-gap) − GAP_LEAD (em).
  // Line height already adds margin, so subtracting GAP_LEAD keeps the visible ratio at every level (measured on screen)
  const GAP_IN = 0.25, GAP_LEAD = -0.2;
  // Time for translation glyphs to move after a size/gap change; same time and curve as Spicy's line slide (0.5s cubic-bezier(0.22, 1, 0.36, 1))
  const PREF_ANIM_MS = 500, PREF_ANIM_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  // Gap widening off: below the translation only enough to separate it from the next line (0.2 × font size)
  const GAP_OFF = 0.2;
  // A background (small) lyric after a main lyric sticks to it: gap = SUB_R × the usual gap.
  // Spicy's list puts 11px between lines and 2.2px before a background lyric, so add (11 × SUB_R − 2.2)px
  const SUB_R = 0.45, SUB_ADD = +(11 * SUB_R - 2.2).toFixed(2);
  // Gap before the main lyric after a background lyric = SUB_AFTER × usual gap (so a set reads apart from the next line)
  const SUB_AFTER = 1.3;
  // Gap values for the current settings (translation font size units). gb: below the set; gt: original↔translation; gs: next line is a background lyric
  function gapVals() {
    const gb = S.gapOn ? GAP_LV[S.gapLv] / 100 : GAP_OFF;
    const gt = (S.gapOn ? gb : GAP_LV[0] / 100) * GAP_IN - GAP_LEAD; // With widening off, the original↔translation gap equals the default level
    return { gb, gt, gs: gb * SUB_R };
  }
  let S;
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
    S = normalize(raw);
    // Old-format values (2.9 and earlier), retired models and removed engines are saved in the new format straight away
    const oldIds = [].concat(Array.isArray(raw.order) ? raw.order : [], raw.on && typeof raw.on === 'object' ? Object.keys(raw.on) : []);
    if (Object.keys(raw).length && (!(Number(raw.ver) >= 4) || retired.size || (raw.style !== undefined && raw.style !== S.style) || oldIds.some(k => !S.order.includes(k)) || (Array.isArray(raw.custom) && raw.custom.length !== S.custom.length))) {
      try { localStorage.setItem(LS_SETTINGS, JSON.stringify(S)); } catch (e) {}
    }
  } catch (e) { S = defaults(); }
  // Migration changes are notified once (saved right away, so not again)
  if (migNote.length) {
    const msg = 'spicy-ko2 translate: ' + migNote.join(' · ');
    migNote.length = 0;
    setTimeout(() => { try { Spicetify.showNotification(ut(msg)); } catch (e) {} }, 4000);
  }

  function saveSettings() { try { localStorage.setItem(LS_SETTINGS, JSON.stringify(S)); } catch (e) {} }

  // API keys: one or more per engine (comma or newline separated); when one hits its limit or is blocked, the next is used
  const splitKeys = v => Array.from(new Set(String(v == null ? '' : v).split(/[\s,;"'\[\]]+/).map(x => x.trim()).filter(x => x.length >= 4)));
  const normKeys = v => splitKeys(v).join(', ');
  let engKeys = {};
  try {
    const o = JSON.parse(localStorage.getItem(LS_ENGKEYS) || '{}');
    if (o && typeof o === 'object') Object.keys(o).forEach(k => { if (typeof o[k] === 'string') engKeys[k] = o[k]; });
  } catch (e) {}
  const saveEngKeys = () => { try { localStorage.setItem(LS_ENGKEYS, JSON.stringify(engKeys)); } catch (e) {} };
  const customDef = id => S.custom.find(c => c.id === id) || null;
  const keysOf = id => splitKeys(engKeys[id]);
  const engKey = id => keysOf(id).join(', ');
  function setEngKey(id, v) {
    v = normKeys(v);
    if (v) engKeys[id] = v; else delete engKeys[id];
    saveEngKeys();
  }
  try {
    let dirty = false;
    // 2.9 and earlier: separate Gemini key moved to the 'gemini' engine's key; old place deleted
    const oldKey = localStorage.getItem(LS_KEY);
    if (oldKey != null) {
      if (normKeys(oldKey) && customDef('gemini') && !engKeys.gemini) { engKeys.gemini = normKeys(oldKey); dirty = true; }
      localStorage.removeItem(LS_KEY);
    }
    // Keys of removed engines (incl. DeepL and Google Cloud) are not kept
    Object.keys(engKeys).forEach(k => { if (!customDef(k) && k !== 'deepl') { delete engKeys[k]; dirty = true; } });
    if (dirty) saveEngKeys();
  } catch (e) {}

  // Today's usage: per engine requests, failures, tokens (server-reported, else estimated from characters) and per-key status; reset at local midnight.
  // Keys appear only by sequence number and are stored as a short hash
  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const keyTag = k => { let x = 2166136261; for (let i = 0; i < k.length; i++) { x ^= k.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); };
  // Token estimate: ~1 token per 4 chars for English etc., 1 per 1.5 for Hangul, Hanja etc.
  const estTok = t => { t = String(t || ''); let a = 0; for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) < 128) a++; return Math.ceil(a / 4 + (t.length - a) / 1.5); };
  let usage = { day: '', e: {} };
  try {
    const u = JSON.parse(localStorage.getItem(LS_USAGE) || 'null');
    if (u && typeof u === 'object' && typeof u.day === 'string' && u.e && typeof u.e === 'object') usage = u;
  } catch (e) {}
  const usageListeners = new Set();
  let usageSave = 0;
  function usageToday() {
    if (usage.day !== dayKey()) usage = { day: dayKey(), e: {} };
    return usage;
  }
  // o: { req, fail, tin, tout, est, key, st }; st: 'ok' | 'limit' | 'bad'
  function noteUse(id, o) {
    const u = usageToday();
    const e = u.e[id] || (u.e[id] = { req: 0, fail: 0, tin: 0, tout: 0, est: 0, keys: {} });
    e.req += o.req || 0; e.fail += o.fail || 0;
    e.tin += o.tin || 0; e.tout += o.tout || 0;
    if (o.est) e.est += o.est;
    if (o.rl) e.rl = o.rl; // Remaining quota reported by the service (only some report it)
    if (o.key && o.st) e.keys[keyTag(o.key)] = { st: o.st, at: Date.now() };
    clearTimeout(usageSave);
    usageSave = setTimeout(() => { try { localStorage.setItem(LS_USAGE, JSON.stringify(usage)); } catch (x) {} }, 400);
    usageListeners.forEach(f => { try { f(); } catch (x) {} });
  }
  // Songs saved per engine today (for "per song" averages in the usage line)
  function noteSong(id) {
    if (!id || id === 'google') return;
    const u = usageToday();
    const e = u.e[id] || (u.e[id] = { req: 0, fail: 0, tin: 0, tout: 0, est: 0, keys: {} });
    e.songs = (e.songs || 0) + 1;
    clearTimeout(usageSave);
    usageSave = setTimeout(() => { try { localStorage.setItem(LS_USAGE, JSON.stringify(usage)); } catch (x) {} }, 400);
    usageListeners.forEach(f => { try { f(); } catch (x) {} });
  }
  const usageOf = id => usageToday().e[id] || null;
  // A deleted engine takes its usage with it
  function dropUsage(id) {
    const u = usageToday();
    if (!u.e[id]) return;
    delete u.e[id];
    try { localStorage.setItem(LS_USAGE, JSON.stringify(usage)); } catch (x) {}
    usageListeners.forEach(f => { try { f(); } catch (x) {} });
  }

  const isLocalBase = u => /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(String(u || ''));
  const defBase = d => d.base || AI_TYPES[d.type].base;
  const needsKey = d => !(d.type === 'openai' && isLocalBase(defBase(d)));
  const hostOf = d => { try { return d.base ? new URL(d.base).host : ''; } catch (e) { return ''; } };
  // Which service an engine is (settings picker); OpenAI-compatible is told apart by address
  function svcOf(d) {
    if (!d) return SVC.custom;
    if (d.type === 'gemini') return SVC.gemini;
    if (d.type === 'anthropic') return SVC.claude;
    const b = defBase(d).replace(/\/+$/, '');
    return SERVICES.find(v => v.type === 'openai' && !v.custom && v.base === b) || SVC.custom;
  }
  // Engine list description: service · model (Gemini: model name only)
  function typeSummary(d) {
    const v = svcOf(d);
    if (d.type === 'gemini') return d.model ? modelLabel(d.model) : 'Gemini';
    return [v.custom ? hostOf(d) || 'Custom API' : v.name, d.model].filter(Boolean).join(' · ');
  }
  // Engine info: label, desc, ai (translates by prompt), builtin (default; cannot be deleted)
  function engInfo(id) {
    if (ENGINES[id]) return { label: ENGINES[id].label, desc: ENGINES[id].desc, short: ENGINES[id].short, ai: false, builtin: true };
    const d = customDef(id);
    if (!d) return { label: String(id), desc: '', ai: false, builtin: false };
    const v = svcOf(d);
    return { label: d.name || v.full || v.name || hostOf(d) || AI_TYPES[d.type].label, desc: typeSummary(d), ai: true, builtin: false };
  }
  const engLabel = id => engInfo(id).label;
  const isAiEngine = id => !!customDef(id);
  // Why an enabled engine can't be used now; '' if usable. Read with "is missing" appended ('API key' / 'model name')
  function engineIssue(k) {
    if (k === 'deepl') return !S.deepl.ok ? 'consent' : !keysOf('deepl').length ? 'API key' : ''; // Unusable until the relay notice is agreed and a key is entered
    if (ENGINES[k]) return '';
    const d = customDef(k);
    if (!d) return 'engine info';
    if (!keysOf(k).length && needsKey(d)) return 'API key'; // Local AI servers need no key
    if (!d.model) return 'model name';
    return '';
  }
  const engineReady = k => !engineIssue(k);
  function usableEngines() {
    return S.order.filter(k => S.on[k] && engineReady(k));
  }

  // Model label: the API's display name (e.g. "Gemini 3.5 Flash") if given, else the model id made readable
  function prettyModel(id) {
    return String(id).replace(/^models\//, '').split('-').filter(Boolean)
      .map(w => (/^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
  }
  function modelLabel(id) {
    const key = String(id || '').replace(/^models\//, '');
    if (!key) return '';
    const m = S.models.find(x => x.id === key);
    return m && m.name && m.name !== m.id ? m.name : prettyModel(key);
  }
  // Engine label in a saved record: the model name replaces "Gemini" so it isn't shown twice
  function engineText(engine, model) {
    const parts = String(engine || '').split(' + ').filter(Boolean);
    if (!parts.length) return model ? modelLabel(model) : '';
    // Records from earlier versions hold the Korean label of the built-in engine
    return parts.map(p => ((p === SVC.gemini.name || p === SVC.gemini.full || p === 'Gemini AI') && model ? modelLabel(model) : p === 'Google 번역' ? ENGINES.google.label : p)).join(' + ');
  }

  // Translation store (IndexedDB), one per translation language: Korean 'spicy_ko2', others 'spicy_ko2_<code>' (en, ja, pt-br)
  const mems = {};
  Object.keys(LANG_INFO).forEach(k => { mems[k] = new Map(); });
  let mem = mems[langOk(S.lang) ? S.lang : 'ko'];
  const dbps = {};
  const dbName = l => DB_NAME + (l && l !== 'ko' ? '_' + l.toLowerCase() : '');
  function openDB(l) {
    l = l || S.lang;
    if (dbps[l]) return dbps[l];
    const dbp = dbps[l] = new Promise(res => {
      try {
        const r = indexedDB.open(dbName(l), 1);
        r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'uri' }); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
        r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  function tx(mode, fn, l) {
    return openDB(l).then(db => new Promise(res => {
      if (!db) return res({ nodb: true });
      try {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => res({ value: req && req.result });
        t.onerror = t.onabort = () => res({ error: true });
      } catch (e) { res({ error: true }); }
    }));
  }
  async function dbGet(uri, l) {
    const r = await tx('readonly', s => s.get(uri), l);
    return r.value || (l ? mems[l] : mem).get(uri) || null;
  }
  // Bumped on every store change so the saved-lyrics list knows to re-read
  let dbRev = 0;
  async function dbPut(rec, quiet, l) { (l ? mems[l] : mem).set(rec.uri, rec); if (!quiet) dbRev++; await tx('readwrite', s => s.put(rec), l); }
  async function dbDel(uri) { mem.delete(uri); dbRev++; await tx('readwrite', s => s.delete(uri)); }
  async function dbClear() { mem.clear(); dbRev++; await tx('readwrite', s => s.clear()); }
  async function dbAll() {
    const r = await tx('readonly', s => s.getAll());
    const arr = Array.isArray(r.value) ? r.value.slice() : [];
    mem.forEach(v => { if (!arr.some(a => a.uri === v.uri)) arr.push(v); });
    return arr;
  }
  // Counts saved songs only (called on every settings state change, so it doesn't read translations)
  async function dbCount() {
    const r = await tx('readonly', s => s.count());
    if (typeof r.value === 'number') return r.value;
    return mem.size;
  }

  // Text helpers
  const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
  const LETTER = /\p{L}/u;
  // Lines left untranslated: music-note-only lines and single-bracket section markers like [Chorus].
  // A parentheses-only line is a background vocal and is translated, unless it holds a section marker or only ad-libs
  const NOTES_ONLY = /^[♪♫♬\s]+$/;
  function markerLine(t) {
    const x = String(t).trim();
    if (!x) return false;
    if (NOTES_ONLY.test(x)) return true;
    return x.length > 2 && x[0] === '[' && x.indexOf(']') === x.length - 1 && !/[\r\n]/.test(x);
  }
  const PAREN_ONLY = /^\s*\(([^()\r\n]+)\)\s*$/u;
  const SECTION_WORD = /^(?:chorus|verse|intro|outro|bridge|hook|refrain|interlude|instrumental|pre-?chorus|post-?chorus|breakdown|drop|skit|repeat|x\s?\d+|\d+\s?x|×\s?\d+)\b/i;
  const SOUND_WORDS = new Set(('oh ohh ooh oo ah ahh aah aa uh uhh um mm hmm hm mhm huh ha hah haha hahaha yeah yeahh yea yeh ya yah yo hey heyy ' +
    'ay ayy aye eh woo wooh whoo whooo woah whoa wo la na da doo dum ba bop sha shoo skrrt skrt brr grr').split(' '));
  function soundOnly(t) {
    const toks = String(t).toLowerCase().split(/[^a-z']+/).map(w => w.replace(/'/g, '').replace(/(.)\1{2,}/g, '$1$1')).filter(Boolean);
    return toks.length > 0 && toks.every(w => SOUND_WORDS.has(w));
  }
  // Number of sound words (a stretched "Yeahhh" counts as one)
  const soundCount = t => String(t).toLowerCase().split(/[^a-z']+/).filter(Boolean).length;
  function protectedLine(t) {
    if (markerLine(t)) return true;
    const m = PAREN_ONLY.exec(t);
    // Parentheses holding a section marker or two or more sound words stay as is; a lone "(Yeah)" is translated
    return !!(m && (SECTION_WORD.test(m[1].trim()) || (soundOnly(m[1]) && soundCount(m[1]) > 1)));
  }
  const TOKSPLIT = /[\s\-–—/~…]+/;
  // Whether a foreign chunk is attached to Hangul ("Baby야", "party해"): two or more foreign letters in a row once Hangul is removed. Single attached letters ("K팝", "A형") don't count
  const HANGUL_RUN = /[가-힣ㄱ-ㅎㅏ-ㅣ]+/;
  const foreignRun = t => String(t).split(HANGUL_RUN).some(x => (x.match(/\p{L}/gu) || []).length >= 2);
  // Any non-Hangul foreign word at all, including ones attached to Hangul
  function hasForeignWord(t) {
    const toks = String(t).split(/\s+/).filter(Boolean);
    return toks.some(tok => tok.split(TOKSPLIT).some(p => LETTER.test(p) && (!HANGUL.test(p) || foreignRun(p))));
  }
  // The same line is re-judged many times every few seconds, so the result is cached (computed once per song)
  const needMemo = new Map();
  function needsTranslate(t) {
    if (!t) return false;
    let r = needMemo.get(t);
    if (r === undefined) {
      r = t !== '•••' && !protectedLine(t) && (KO() ? hasForeignWord(t) : EN() ? needsEnglish(t) : needsTarget(t));
      if (needMemo.size > 4000) needMemo.clear();
      needMemo.set(t, r);
    }
    return r && !skipFiller(t);
  }
  // Repeated ad-lib lines ("Yeah, yeah", "(Oh, oh)", "Ooh-ooh-ooh"). With "Skip ad-lib lines" on, these and single-word ad-libs are not translated (adlibLine).
  // An ad-lib attached after other words ("...텐데, yeah, yeah") makes the line translatable
  const FILLER = new Set(['yeah', 'yea', 'yah', 'yuh', 'oh', 'ah', 'uh', 'huh', 'hey', 'hm', 'm', 'mh', 'la', 'na', 'da', 'woah', 'whoa', 'wo', 'ay', 'aye', 'eh', 'ha', 'haha', 'hahaha', 'yo', 'skrt', 'br', 'brr', 'ooh', 'woo', 'whoo', 'uhuh', 'ohoh', 'yeahyeah', 'nana', 'lala', 'mm', 'go', 'ho']);
  // Sound words: the lists above plus a few more; stretched spellings (yeahhh, ooooh) match after shortening
  const VOCAL = new Set();
  const squash = w => w.replace(/(.)\1+/g, '$1');
  [...FILLER, ...SOUND_WORDS, 'ya', 'ey', 'hee', 'hoo', 'aw', 'ow', 'ho', 'heh', 'ooo', 'oi', 'ahah', 'hoho', 'doo', 'dum', 'ba', 'bop', 'sha'].forEach(w => { VOCAL.add(w); VOCAL.add(squash(w)); });
  const vocalWord = w => VOCAL.has(w) || VOCAL.has(squash(w));
  // Joined repeats: nanana, lalala, dadada, ohoh, yeahyeah, hahaha
  const vocalRepeat = w => { for (let n = 1; n <= 5 && n * 2 <= w.length; n++) { if (w.length % n) continue; const u = w.slice(0, n); if (u.repeat(w.length / n) === w && vocalWord(u)) return true; } return false; };
  const fillMemo = new Map();
  function isFiller(t) {
    let r = fillMemo.get(t);
    if (r !== undefined) return r;
    const toks = String(t).toLowerCase().replace(/[()\[\]{}"“”‘’'.,!?;:~…*]/g, ' ').split(/[\s\-–—]+/).filter(Boolean);
    // A line of only sound words. A single "Yeah" is translated; a joined single word like "nanana" counts as an ad-lib
    r = toks.length > 0 && toks.every(w => vocalWord(w) || vocalRepeat(w)) && (toks.length > 1 || vocalRepeat(toks[0]));
    // The same short phrase three or more times counts as an ad-lib ("Go, go, go, go", "Hey hey hey")
    if (!r && toks.length >= 3 && toks.every(w => w === toks[0]) && toks[0].length <= 6) r = true;
    if (fillMemo.size > 4000) fillMemo.clear();
    fillMemo.set(t, r);
    return r;
  }
  // Ad-lib-only line: a repeat (isFiller) or only sound words, including single "Yeah", "Huh?"; sounds missing from the table go through isFiller
  const adlibMemo = new Map();
  const adlibLine = t => {
    let r = adlibMemo.get(t);
    if (r === undefined) { r = isFiller(t) || !!soundKo(t); if (adlibMemo.size > 4000) adlibMemo.clear(); adlibMemo.set(t, r); }
    return r;
  };
  // Style-independent. Not applied to Latin-script target languages, where ad-libs are already in that script
  const skipFiller = t => !LATIN_T() && S.skipFill && adlibLine(t);
  // Hangul spelling of meaningless sound words. A safety net: a Hangul answer from the AI is kept as is (cleanKorean);
  // only an English-spelled answer (no Hangul or English left) is corrected with this table.
  // schyeah → 쉬예 was chosen by the user (no single right spelling). Words that are also real English (do, go, ho, ow, wow, yay, oi, bop, sha) are left to the AI
  const SOUND_KO = {
    yeah: '예', yea: '예', yeh: '예', yuh: '예', yah: '야', ya: '야', schyeah: '쉬예', shyeah: '쉬예', sheyeah: '쉬예', yo: '요',
    oh: '오', ohh: '오', ooh: '우', oo: '우', ooo: '우', woo: '우', whoo: '우', ah: '아', ahh: '아', aah: '아', aa: '아', uh: '어', uhh: '어', um: '음', huh: '허',
    hey: '헤이', heyy: '헤이', whoa: '워', woah: '워', wo: '워', na: '나', la: '라', da: '다', ba: '바', doo: '두', ha: '하', hah: '하', hoo: '후', hee: '히', heh: '헤',
    mm: '음', mmm: '음', hm: '음', hmm: '음', mhm: '음', aye: '에', ay: '에이', ey: '에이', eh: '에', hoho: '호호', haha: '하하', hahaha: '하하하', ohoh: '오오', ahah: '아아'
  };
  // For a sound-only line returns it in Hangul spelling, else ''; commas, hyphens and parentheses stay
  function soundKo(src) {
    if (!KO()) return '';
    let str = String(src == null ? '' : src);
    if (!/[A-Za-z]/.test(str) || /[\u3131-\u318E\uAC00-\uD7A3]/.test(str)) return '';
    let bad = false;
    // Answering sounds uh-huh(어허) and mm-hmm(음흠) are one sound, hyphen included
    const str0 = str;
    str = str.replace(/\buh[-\s]?huh\b/gi, '어허').replace(/\bm+[-\s]?hm+\b/gi, '음흠');
    if (!/[A-Za-z]/.test(str)) return str !== str0 ? str : '';
    // "Go, go, go, go" may be a cheer (고) or mean go (가), so the table doesn't decide and the AI uses the neighbouring lines
    const out = str.replace(/[A-Za-z']+/g, w => {
      const lw = w.toLowerCase().replace(/'/g, '');
      let k = SOUND_KO[lw];
      let lengthen = false;
      if (!k) { const sq = squash(lw); if (SOUND_KO[sq]) { k = SOUND_KO[sq]; lengthen = /(.)\1\1/.test(lw); } }
      if (!k) {
        for (let n = 1; n <= 5 && n * 2 <= lw.length && !k; n++) { if (lw.length % n) continue; const u = lw.slice(0, n); if (u.repeat(lw.length / n) === lw && SOUND_KO[u]) k = SOUND_KO[u].repeat(lw.length / n); }
      }
      if (!k) { bad = true; return w; }
      if (lengthen) { // Stretched sound: repeat the last vowel (예 → 예에, 오 → 오오)
        const c = k.charCodeAt(k.length - 1) - 0xAC00;
        if (c >= 0 && c < 11172) { let v = Math.floor((c % 588) / 28); if (v === 7) v = 5; k += String.fromCharCode(0xAC00 + 11 * 588 + v * 28); }
      }
      return k;
    });
    if (bad) return '';
    // "Huh?" with a question mark is a question back, so 응?
    return out.replace(/허(\s*\?)/g, '응$1');
  }
  // Splits a Hangul-mixed line into the part to keep (Hangul) and the part to translate (foreign chunk); null if there is none (whole line is translated)
  function splitSegs(line) {
    if (!KO()) return null;
    const toks = String(line).trim().split(/\s+/).filter(Boolean);
    if (!toks.length) return null;
    // Foreign words attached to Hangul ("Baby야") split into a foreign piece and a Hangul piece; the space before a piece (sp) is kept for joining
    const parts = [];
    toks.forEach(t => {
      const pieces = HANGUL.test(t) && foreignRun(t) ? t.split(/([가-힣ㄱ-ㅎㅏ-ㅣ]+)/).filter(Boolean) : [t];
      pieces.forEach((x, j) => parts.push({ t: x, sp: j === 0 }));
    });
    const cls = parts.map(p => HANGUL.test(p.t) ? 'K' : p.t.split(TOKSPLIT).some(q => LETTER.test(q)) ? 'F' : 'N');
    if (!cls.includes('K')) return null;
    // Tokens without letters (&, digits) attach to the neighbouring foreign word
    const fin = cls.map((c, i) => (c !== 'N' ? c : (cls[i - 1] === 'F' || cls[i + 1] === 'F') ? 'F' : 'K'));
    const segs = [];
    parts.forEach((p, i) => {
      const f = fin[i] === 'F';
      const last = segs[segs.length - 1];
      if (last && last.f === f) last.t += (p.sp ? ' ' : '') + p.t; else segs.push({ f, t: p.t, gap: segs.length && p.sp ? ' ' : '' });
    });
    return segs.some(s => s.f) ? segs : null;
  }
  // Whether a received translation is effectively the original: (1) equal by letters only (punctuation differs), or (2) two or more English words and no Hangul at all.
  // Sound words and capitalised names (except the line's first word) are not counted as English
  const lettersOf = x => String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  function untranslated(ko, src) {
    if (EN()) return untranslatedEn(ko, src);
    if (GEN()) return untranslatedG(ko, src);
    if (!ko) return true;
    if (lettersOf(ko) === lettersOf(src)) return true;
    if (KANA.test(ko)) return true;
    if (HANGUL.test(ko)) return false;
    // No Hangul at all: not a translation if the source had two or more English words or English remains (Japanese or Chinese lyrics returned as English are caught here too)
    return plainCount(src) >= 2 || plainCount(ko) >= 1;
  }
  // English words, excluding sound words, all-caps and capitalised names (the line's first word still counts)
  function plainWords(src) {
    const words = (String(src).match(/[A-Za-z][A-Za-z']*/g) || []);
    return words.filter((w, i) => w.length > 1 && !SOUND_WORDS.has(w.toLowerCase().replace(/'/g, '')) && !(w === w.toUpperCase()) && (i === 0 || w !== w[0].toUpperCase() + w.slice(1).toLowerCase()));
  }
  function plainCount(src) {
    if (EN()) return needsEnglish(src) ? 2 : 0;
    if (GEN()) return needsTarget(src) ? 2 : 0;
    return plainWords(src).length;
  }
  // Whether the answer is effectively the original and worth asking again: the source had English words, or it came back as a different English sentence.
  // In Korean even one English word triggers another ask, so every English word gets translated (1.17.3). Other languages: a name-only line returned as is isn't asked again
  const reAsk = (ko, src) => plainCount(src) >= (KO() ? 1 : 2) || (KO() && (KANA.test(ko) || (plainCount(ko) >= 1 && lettersOf(ko) !== lettersOf(src))));
  // Whether English (a non-target language) remains in the translation spot; review mode always re-translates these.
  // Untranslated (same as the source or English only), or a Korean translation that keeps even one English word (names, abbreviations and sound words excepted)
  function leftover(ko, src) {
    if (!ko || !src) return false;
    if (untranslated(ko, src)) return true;
    if (EN()) return needsEnglish(ko) && needsEnglish(src);
    if (GEN()) return leftoverG(ko, src);
    const orig = new Set(plainWords(src).map(w => w.toLowerCase()));
    return plainWords(ko).some(w => orig.has(w.toLowerCase()));
  }
  // English words commonly transliterated by sound instead of translated (헬로우, 왓츠업…); words used as is in Korean (오케이, 파티) are excluded
  const SOUND_COPY = /헬로우?|왓츠\s?업|와츠\s?업|와썹|왓\s?업|땡큐|쎙큐|쏘리|아임\s?쏘리|플리즈|굿\s?바이|굿\s?모닝|굿\s?나잇|아이\s?러브|아이\s?원트|아이\s?니드|컴\s?온|렛츠\s?고|렛\s?미|유\s?노우|아이\s?노우|오\s?마이\s?[갓가]|하우\s?아\s?유|웨어\s?아\s?유|왓\s?아\s?유/;
  // With src, words that were already Hangul in the source (e.g. "베이비") are not counted
  const soundCopy = (ko, src) => KO() && Array.from(String(ko || '').matchAll(new RegExp(SOUND_COPY.source, 'g'))).some(m => !(src && String(src).includes(m[0])));
  // Finding lines to translate into English: non-English lines only.
  // Lines with non-English letters (Hangul, kana, Hanja, Cyrillic, Arabic, Indic…) or that look like non-English Latin-script text (Spanish, French, Portuguese, Italian, German)
  const NONLATIN = /[Ͱ-ԯ֐-ۿݐ-ݿऀ-෿฀-໿Ⴀ-ჿᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿ꥠ-꥿가-퟿ｦ-ﾟ]/;
  const EN_WORDS = new Set(('the and you i to a of my in is it that me be but for on with this all so we your not just like when what up out can know dont im ive ill youre cause oh baby love got get go gonna wanna now never ever one no yes yeah hey if are was were do did have has had will would could should they them he she his her him our us there here how why who where way back down over again still too very more some any only than then from by at as an or am been being its let say said tell make take come see feel think want need give away night day time heart life world man girl boy tonight tomorrow today every nothing everything something nobody everybody anybody maybe please thank thanks hello goodbye sorry okay ok wait stay leave run fall look see hold keep lose miss kiss dance sing call cry lie die live dream fire rain sun moon sky star eyes face hands hand body mind soul money cash fuck shit bitch damn ass nigga bro bruh dude yo uh huh').split(' '));
  const FOREIGN_WORDS = new Set(('el los las una unos unas del al que es está estoy eres soy somos tu tú te se lo mi su por con para como pero más él ella ellos nos muy esto eso esta este aquí ahora cuando porque siempre nunca todo todos nada amor corazón vida quiero quieres tengo tienes voy vas vamos dime dame mira ven sobre hay fue ser tiene hacer noche cuerpo mundo cielo contigo conmigo sin mis tus sus mujer hombre bebé dile dale hola adiós gracias oye bonjour merci salut ciao allez ' +
    'le les des du un une et est je il elle nous vous ils elles ne pas qui dans avec sur mais ou où comme si tout très moi toi mon ma mes tes sa ses ce cette ça cœur coeur toujours jamais encore jour nuit vie amour aime suis sont être avoir faire ' +
    'il lo gli di che è non ti ci per sei sono amore cuore vita sempre mai anche questo quella ' +
    'não eu você uma os as com mas é meu minha seu sua coração vida amor ' +
    'ich du wir ihr der das und ist nicht ein eine mit für aber ' +
    'aku cinta kamu dan yang di ini itu tidak ' +
    'sen bir ve bu çok değil seni').split(' ').filter(w => w && !EN_WORDS.has(w)));
  const ACCENTED = /[àáâãäåæçèéêëìíîïñòóôõöøùúûüýÿœßÀ-ÖØ-Þ¿¡]/;
  const enMemo = new Map();
  function needsEnglish(t) {
    t = String(t == null ? '' : t);
    let r = enMemo.get(t);
    if (r !== undefined) return r;
    r = (() => {
      if (NONLATIN.test(t)) return true;
      const toks = (t.toLowerCase().match(/[\p{L}]+(?:['’][\p{L}]+)*/gu) || []);
      if (!toks.length) return false;
      if (toks.every(w => vocalWord(w) || vocalRepeat(w))) return false;
      let en = 0, fo = 0;
      for (const w0 of toks) {
        const w = w0.replace(/’/g, "'");
        const plain = w.replace(/'/g, '');
        if (EN_WORDS.has(plain) || EN_WORDS.has(w)) { en++; continue; }
        if (/^(l|d|qu|j|jusqu)'[\p{L}]/u.test(w) || ACCENTED.test(w) || FOREIGN_WORDS.has(w) || FOREIGN_WORDS.has(plain)) fo++;
        else if (/'(s|t|m|d|ll|re|ve)$/.test(w) || /in'$/.test(w)) en++;
      }
      if (fo > 0 && (en === 0 || fo * 2 > en)) return true;
      return en === 0 && toks.length >= 4 && !toks.every(w => w.length <= 2); // A long line with no English word is treated as another language
    })();
    if (enMemo.size > 4000) enMemo.clear();
    enMemo.set(t, r);
    return r;
  }
  // Finding lines to skip for Japanese, Spanish, Portuguese: those already in the language.
  // Latin-script languages count words common in that language; short words that exist in English (no, me, a) aren't counted
  const TARGET_WORDS = {
    es: new Set(('el los las un una unos unas del al que es está estoy estás están eres soy somos tú te se lo le les mi mis su sus tus por con para como pero más muy esto eso esta este aquí ahora cuando porque siempre nunca todo todos nada amor corazón vida quiero quieres tengo tienes voy vas vamos dime dame mira ven sobre hay fue ser tiene hacer noche cuerpo mundo cielo contigo conmigo sin mujer hombre bebé hola adiós gracias oye yo y ya sí qué cómo dónde quién mí ti nos estar ella él ellos nosotros también tan bien mal hoy mañana tiempo día solo sola puedo puedes sé sabes amo beso besos otra otro vez sola mismo nadie algo así eres déjame quédate').split(' ')),
    'pt-BR': new Set(('o os as um uma uns umas do da dos das na nas ao à que é está estou sou somos você vocês eu tu te se minha meu seu sua teu tua por com para pra pro como mas mais muito isso isto esse essa aqui agora quando porque sempre nunca tudo todos nada amor coração vida quero tenho tem vou vamos olha vem sobre foi ser fazer noite corpo mundo céu contigo comigo sem mulher homem bebê olá oi obrigado obrigada não sim também tão bem mal hoje amanhã tempo dia só sei sabe amo beijo beijos tá gente ela ele eles nós outra outro vez mesmo ninguém algo assim deixa fica').split(' '))
  };
  const TARGET_MARK = { es: /[ñ¿¡]/, 'pt-BR': /[ãõç]/ };
  // Spanish and Portuguese share many words (te, amor, que), so shared words aren't counted, and words/letters found only in the other language mean another language
  const RIVAL = { es: 'pt-BR', 'pt-BR': 'es' };
  const tgtMemo = new Map();
  function needsLatin(t, code) {
    if (NONLATIN.test(t)) return true;
    const toks = (t.toLowerCase().match(/[\p{L}]+(?:['’][\p{L}]+)*/gu) || []);
    if (!toks.length) return false;
    if (toks.every(w => vocalWord(w) || vocalRepeat(w))) return false;
    const tw = TARGET_WORDS[code] || new Set(), rw = TARGET_WORDS[RIVAL[code]] || new Set();
    const rmark = TARGET_MARK[RIVAL[code]];
    let tg = TARGET_MARK[code] && TARGET_MARK[code].test(t) ? 1 : 0, ot = rmark && rmark.test(t) ? 2 : 0;
    for (const w0 of toks) {
      const w = w0.replace(/’/g, "'"), plain = w.replace(/'/g, '');
      const en = EN_WORDS.has(plain) || EN_WORDS.has(w);
      if (tw.has(w) && !en) { if (!rw.has(w)) tg++; continue; }
      if (en || rw.has(w) || FOREIGN_WORDS.has(w) || FOREIGN_WORDS.has(plain) || /'(s|t|m|d|ll|re|ve)$/.test(w)) ot++;
    }
    if (!tg && !ot) return toks.length >= 4 && !toks.every(w => w.length <= 2); // A long line with no known word is treated as another language
    return ot > tg;
  }
  // Japanese: only lines with kana and no Latin-script words or other scripts count as already Japanese; Kanji-only lines may be Chinese, so they are translated
  const OTHER_SCRIPT = /[Ͱ-ԯ֐-ۿݐ-ݿऀ-෿฀-໿Ⴀ-ჿᄀ-ᇿ㄰-㆏ꥠ-꥿가-퟿]/;
  function needsJa(t) {
    if (!LETTER.test(t)) return false;
    if (OTHER_SCRIPT.test(t) || /[A-Za-zÀ-ÿ]{2,}/.test(t)) return true;
    return !KANA.test(t);
  }
  function needsTarget(t) {
    t = String(t == null ? '' : t);
    const key = S.lang + '\u0001' + t;
    let r = tgtMemo.get(key);
    if (r !== undefined) return r;
    r = LI().script === 'ja' ? needsJa(t) : needsLatin(t, S.lang);
    if (tgtMemo.size > 4000) tgtMemo.clear();
    tgtMemo.set(key, r);
    return r;
  }
  // Whether a received translation is effectively the original or still another language (Japanese, Spanish, Portuguese)
  function untranslatedG(tr, src) {
    if (!tr) return true;
    if (lettersOf(tr) === lettersOf(src)) return true;
    if (LI().script === 'ja') return !KANA.test(tr) && !IDEO.test(tr) && LETTER.test(tr);
    return NONLATIN.test(tr);
  }
  // Whether the source language remains in the translation spot (review mode re-translates it)
  function leftoverG(tr, src) {
    if (LI().script === 'ja') {
      const orig = new Set(plainWords(src).map(w => w.toLowerCase()));
      return plainWords(tr).some(w => orig.has(w.toLowerCase()));
    }
    return needsLatin(tr, S.lang) && needsLatin(src, S.lang);
  }
  // Japanese result cleanup: strip 。、. at line end (keep ？ ！), ellipsis as a single …, collapse whitespace
  function cleanJa(text, src) {
    text = stripExtras(text, src);
    if (!text) return '';
    let t = String(text).trim().replace(/\s+/g, ' ').replace(/\.{3,}/g, '…');
    const srcQ = src ? (String(src).match(/["“”「」『』]/g) || []).length : 0;
    if (!srcQ && /^[「『"“]/.test(t) && /[」』"”]$/.test(t)) t = t.slice(1, -1).trim(); // The model wrapped the whole line in quotes
    if (src && loneQuotes(src).length) t = dropLoneQuotes(t, src);
    return t.replace(/[。、.,，]+$/, '').trim();
  }
  // Removes what the model added besides the translation: "old → new" doubles, parenthesised explanations (English, Japanese, Hanja glosses) and trailing English explanations.
  // Applies to all AI responses and saved translations in any language
  const ARROWS = /(?:-{1,2}>|=>|⇒|➜|➡|→)/;
  const ARROW_SPLIT = /\s*(?:-{1,2}>|=>|⇒|➜|➡|→)\s*/;
  const KANA = /[\u3040-\u30ff]/;
  const IDEO = /[\u3400-\u4dbf\u4e00-\u9fff]/;
  const NOTE_WORD = /\b(?:usually|literally|lit\.|means?|meaning|notes?:?|translation|translated|romaji|pronounced|refers?|i\.e\.|archaic)\b/i;
  const PAREN_NOTE = /\s*[(（]([^()（）]*)[)）]/g;
  // Whether a Korean line ends in polite speech: ~요, ~ㅂ니다/~습니다, ~ㅂ니까/~습니까 (not casual ~니까 as in "보고 싶으니까", nor the noun "필요")
  const jongOf = ch => { const c = (ch || '').charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? c % 28 : -1; };
  function politeKo(t) {
    const x = String(t || '').replace(/[\s?!…~.,"'”’)\]]+$/, '');
    if (/요$/.test(x)) return !/(?:필요|중요|요요|[월화수목금토일]요|동요|소요)$/.test(x);
    if (/(?:니다|니까)$/.test(x)) { const p = x.charAt(x.length - 3); return p === '습' || jongOf(p) === 17; } // 17 = final consonant ㅂ
    return false;
  }
  function stripExtras(text, src) {
    const orig = String(text == null ? '' : text).trim();
    if (!orig) return '';
    let t = orig;
    const s = String(src || '').replace(/（/g, '(').replace(/）/g, ')');
    // 1) "old → new": keep only what follows the last arrow (left alone if the source has an arrow)
    if (!ARROWS.test(s)) {
      const parts = t.split(ARROW_SPLIT);
      if (parts.length > 1) t = (parts[parts.length - 1].trim() || parts.filter(x => x.trim()).join(' ').trim() || t);
    }
    // 2) Parenthesised explanation. Parentheses in the source (sounds, backing vocals) stay; if the source has none, English explanations go too
    const srcParen = s.includes('(');
    t = t.replace(PAREN_NOTE, (m, inner) => {
      const body = inner.trim();
      if (!body || s.includes('(' + body + ')')) return m;
      if (LI().script !== 'ja' && (KANA.test(body) || IDEO.test(body))) return ''; // In a Japanese translation, Japanese in parentheses is the background vocal
      if (srcParen) return m;
      return (NOTE_WORD.test(body) || ((KO() || LI().script === 'ja') && plainWords(body).length >= 2)) ? '' : m;
    });
    // 3) Trailing English explanation in a Korean translation (three or more English words although the source has none)
    if (KO() && HANGUL.test(t) && !plainWords(s).length) {
      const m = /\s+(?:[A-Za-z][A-Za-z'’]*[,.;:]?\s+){2,}[A-Za-z][A-Za-z'’\/]*[.!?]?$/.exec(t);
      if (m && HANGUL.test(t.slice(0, m.index))) t = t.slice(0, m.index);
    }
    // 4) Candidate list ("돌아섭니다 / 돌아봐 / 외면해"): if the source has no "/" but the translation does, keep one candidate.
    // Korean: the first non-polite one (songs are usually casual); English: the first. Judged after arrows and parentheses are removed; "/" inside parentheses is left alone
    if (!s.includes('/') && t.includes('/') && !/\([^)]*\/[^)]*\)/.test(t)) {
      const alt = t.split(/\s*\/\s*/).map(x => x.trim()).filter(Boolean);
      if (alt.length > 1) t = (KO() && alt.find(a => !politeKo(a))) || alt[0];
    }
    t = t.replace(/\s{2,}/g, ' ').trim();
    return t || orig;
  }
  // English result cleanup: strip line-end periods and commas, straight quotes and apostrophes (keep ? !).
  // Quote pairing: “ « 「 『 open, ” » 」 』 close; a straight " opens after line start, a space or an opening bracket when not followed by a space, else closes.
  // Returns positions of unpaired quotes (those opening or closing on a neighbouring line)
  const Q_OPEN = '“«「『', Q_CLOSE = '”»」』';
  function loneQuotes(str) {
    const x = String(str || '');
    const stack = [], lone = [];
    for (let i = 0; i < x.length; i++) {
      const c = x[i];
      if (c !== '"' && !Q_OPEN.includes(c) && !Q_CLOSE.includes(c)) continue;
      const prev = i ? x[i - 1] : '', next = x[i + 1] || '';
      const open = Q_OPEN.includes(c) || (c === '"' && (!prev || /[\s(\[{]/.test(prev)) && next !== '' && !/\s/.test(next));
      if (open) stack.push(i);
      else if (stack.length) stack.pop();
      else lone.push(i);
    }
    return lone.concat(stack).sort((m, n) => m - n);
  }
  // Quotes spanning lines: if the source line has an unpaired quote, unpaired quotes are removed from the translation too (paired ones stay). e.g. "lyrics / lyrics" → 가사 / 가사
  function dropLoneQuotes(t, src) {
    if (!src || !loneQuotes(src).length) return t;
    const lone = loneQuotes(t);
    if (!lone.length) return t;
    for (let k = lone.length - 1; k >= 0; k--) t = t.slice(0, lone[k]) + t.slice(lone[k] + 1);
    return t.replace(/\s{2,}/g, ' ').replace(/\s+([,.!?…])/g, '$1').replace(/^[\s,]+/, '').trim();
  }
  function cleanEnglish(text, src) {
    text = stripExtras(text, src);
    if (!text) return '';
    let t = String(text).trim().replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1');
    t = t.replace(/[‘’]/g, "'").replace(/[“”«»「」『』]/g, '"');
    const srcQ = src ? (String(src).match(/["“”«»「」『』]/g) || []).length : 0;
    const q = x => (x.match(/"/g) || []).length;
    if (!srcQ && t.length > 1 && t[0] === '"' && t[t.length - 1] === '"' && q(t) <= 2) t = t.slice(1, -1).trim();
    t = t.replace(/(?:\.{2,}|…)+$/, '').replace(/[.,;:]+$/, '');
    if (src && loneQuotes(src).length) t = dropLoneQuotes(t, src);
    else if (srcQ % 2 === 0 && q(t) % 2 === 1) {
      if (srcQ === 0) t = t.replace(/"/g, '').trim();
      else if (t.lastIndexOf('"') === t.length - 1) t = t.slice(0, -1).trim();
      else t += '"';
    }
    return t.trim().replace(/[.,;:]+$/, '');
  }
  // Whether a received translation is effectively the original or still another language (English)
  function untranslatedEn(tr, src) {
    if (!tr) return true;
    if (lettersOf(tr) === lettersOf(src)) return true;
    if (NONLATIN.test(tr)) return true;
    return false;
  }
  // Result cleanup; src is the source (for quote pairing)
  const QUOTE = /["“”]/g;
  // Cleans the result for the translation language (same for every style and engine); Latin-script languages share one cleanup (line-end periods/commas, quote pairs)
  const cleanOut = (text, src) => (KO() ? cleanKorean(text, src) : LI().script === 'ja' ? cleanJa(text, src) : cleanEnglish(text, src));
  function cleanKorean(text, src) {
    text = stripExtras(text, src);
    // Sound-only lines get the table's Hangul spelling only when the answer has no Hangul or has English mixed in ("Uh-huh" → "어huh"); a Hangul answer from the AI is kept (checked 2026-10-23)
    const sk = src && String(text || '').trim() ? soundKo(src) : '';
    if (sk) {
      const tx = String(text);
      if (!HANGUL.test(tx) || /[A-Za-z]/.test(tx)) return sk;
    }
    if (!text) return '';
    let t = String(text).trim();
    // Sound words left in English inside a Korean line ("어huh, 끝이라고", "예yeah") are converted with the same table.
    // Only table sound words; names, real words and all-caps abbreviations (LA, OH) stay. A copy glued after the same Hangul sound is dropped ("예yeah" → 예, "어huh" → 어허)
    if (HANGUL.test(t)) {
      t = t.replace(/[A-Za-z']+(?:-[A-Za-z']+)*/g, (w, at, all) => {
        if (w.length > 1 && w === w.toUpperCase()) return w;
        const k = soundKo(w);
        return !k ? w : at > 0 && all[at - 1] === k ? '' : k;
      });
    }
    t = t.replace(/\s+/g, ' ');
    t = t.replace(/\s+([,.!?])/g, '$1');
    const srcQ = src ? (String(src).match(QUOTE) || []).length : 0;
    const q = x => (x.match(QUOTE) || []).length;
    // Strip quotes only when the model wrapped the whole line and the source had none
    if (!srcQ && t.length > 1 && /^["“”‘’']/.test(t) && /["“”‘’']$/.test(t) && q(t) <= 2) t = t.replace(/^["“”‘’']+|["“”‘’']+$/g, '').trim();
    // Line end, like the Netflix Korean subtitle guide: keep only ? ! and drop periods and commas; ellipsis as a single ….
    // Same for all styles, re-translation, review and Google Translate (free and literal used to drop question marks, which mixed within a song)
    t = t.replace(/\.{3,}/g, '…').replace(/[.,。]+$/, '');
    // Quotes spanning lines: if the source line has an unpaired quote, drop unpaired quotes from the translation too
    if (src && loneQuotes(src).length) t = dropLoneQuotes(t, src).replace(/[.,。]+$/, '');
    // Quote pairing: make an odd count pair up when the source count is even
    else if (srcQ % 2 === 0 && q(t) % 2 === 1) {
      if (srcQ === 0) t = t.replace(QUOTE, '').trim(); // One quote remains that the source didn't have
      else {
        const last = Math.max(t.lastIndexOf('"'), t.lastIndexOf('“'), t.lastIndexOf('”'));
        if (last >= 0 && last === t.length - 1) t = t.slice(0, -1).trim(); // Closing quote without an opening one
        else t += '"'; // Opening quote only: close it at the end
      }
    }
    return t.trim();
  }

  // One more space after a comma, as a resting spot in lyric subtitles (shown with white-space: pre-wrap)
  function fmtKo(t) {
    if (!KO()) return String(t).trim();
    return String(t).replace(/,(?!\d)\s*/g, ',  ').replace(/\s+$/, '');
  }
  // Invisible characters Spicy removes when drawing (zero-width spaces, direction marks)
  const ZW = new RegExp('[' + [0x200B, 0x200E, 0x200F, 0x2060, 0xFEFF].map(c => String.fromCharCode(c)).join('') + ']', 'g');
  const norm = t => String(t == null ? '' : t).replace(ZW, '').replace(/\s+/g, ' ').trim();
  // Elements other extensions put into the lyrics view (translation boxes in a line, translation lines between lines); skipped when reading the source or finding neighbours
  const FOREIGN_CLS = /^(?:spicy-tr-|slt-|spicy-translate-)/;
  function foreignEl(n) {
    if (!n || n.nodeType !== 1 || !n.classList) return false;
    for (const c of n.classList) if (FOREIGN_CLS.test(c)) return true;
    return false;
  }
  // Our elements (translation boxes etc.)
  function ownEl(n) {
    if (!n || n.nodeType !== 1 || !n.classList) return false;
    for (const c of n.classList) if (c.startsWith('sko-')) return true;
    return false;
  }
  // Glyph pieces Spicy makes inside a line: word, word group, per-letter word, background word, interlude dots
  const SPICY_PART = ['word', 'word-group', 'letterGroup', 'bg-word', 'dotGroup'];
  const spicyPart = n => !!n.classList && SPICY_PART.some(c => n.classList.contains(c));
  // Spicy's own rows that aren't source text: the romanization row under a line (Spicy 6.5+)
  const SPICY_EXTRA = ['RomanizedRow'];
  const spicyExtra = n => !!n.classList && SPICY_EXTRA.some(c => n.classList.contains(c));
  // Reads the source from the on-screen .line.
  // Word-synced: Spicy's glyph pieces joined with spaces (other extensions' boxes in the line are ignored); line-synced / Static: the line's own text; any other shape: everything except our elements and known elements of other extensions
  function lineText(el) {
    const words = [], texts = [], rest = [];
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (n.data.trim()) texts.push(n.data); continue; }
      if (n.nodeType !== 1) continue;
      if (spicyPart(n)) words.push(n.textContent);
      else if (!ownEl(n) && !foreignEl(n) && !spicyExtra(n)) rest.push(n.textContent);
    }
    const spaced = arr => arr.map(x => x.trim()).filter(Boolean).join(' ');
    if (words.length) return norm(spaced(words));
    if (texts.length) return norm(texts.join(''));
    return norm(spaced(rest));
  }

  // AI requests and responses.
  // Collects "[number] translation" lines from an AI response (number → translation); tolerates "3." "3)" "3:", list markers, **bold** and code fences. A repeated number keeps the later one
  const ANS_HEAD = /^(?:\[\s*(\d{1,4})\s*\]|(\d{1,4})\s*[.:)])/;
  function parseAi(raw) {
    const map = new Map();
    for (const row of String(raw || '').split('\n')) {
      let s = row.trim();
      if (!s || s.startsWith('```')) continue;
      s = s.replace(/^[-*•]\s+/, '').replace(/^\*\*(?=[[\d])/, '');
      const head = ANS_HEAD.exec(s);
      if (!head) continue;
      let text = s.slice(head[0].length).replace(/^\*\*/, '').trim();
      while (/^\[\s*\d{1,4}\s*\]/.test(text)) text = text.replace(/^\[\s*\d{1,4}\s*\]\s*/, '').replace(/^\*\*/, '').trim(); // A model that repeats the number ("[9] [9] text")
      if (text.length > 4 && text.startsWith('**') && text.endsWith('**')) text = text.slice(2, -2).trim();
      if (text) map.set(parseInt(head[1] || head[2], 10), text);
    }
    return map;
  }

  // Title and artist of the playing song (head of the prompt). names: credit names (artist, featuring, producer)
  function songMeta() {
    const it = (Spicetify.Player && Spicetify.Player.data && Spicetify.Player.data.item) || {};
    const names = (Array.isArray(it.artists) ? it.artists : []).map(a => a && a.name).filter(Boolean);
    return { title: it.name || '', artist: names.join(', '), names: creditNames(trackUri(), names) };
  }
  // Credits, name spelling
  const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(() => r(null), ms))]);
  const credits = new Map(); // Song address → { names: performers/producers }
  const creditJobs = new Map();
  const cleanNames = list => {
    const out = [], seen = new Set();
    (list || []).forEach(n => { n = String(n || '').trim(); const k = n.toLowerCase(); if (n.length >= 2 && n.length <= 60 && !seen.has(k)) { seen.add(k); out.push(n); } });
    return out.slice(0, 16);
  };
  function creditNames(uri, base) {
    const got = credits.get(uri);
    return cleanNames([].concat(base || [], got ? got.names : []));
  }
  async function fetchCredits(uri) {
    const id = trackIdOf(uri);
    if (!id) return { names: [] };
    if (credits.has(uri)) return credits.get(uri);
    if (creditJobs.has(uri)) return creditJobs.get(uri);
    const job = (async () => {
      const names = [];
      try {
        const tok = Spicetify.Platform?.AuthorizationAPI?.getState?.()?.token?.accessToken;
        if (tok) {
          const ctl = typeof AbortController === 'function' ? new AbortController() : null;
          const timer = ctl ? setTimeout(() => ctl.abort(), 4000) : 0;
          try {
            const r = await fetch('https://spclient.wg.spotify.com/track-credits-view/v0/experimental/' + id + '/credits', { headers: { Authorization: 'Bearer ' + tok }, signal: ctl ? ctl.signal : undefined });
            if (r.ok) {
              const j = await r.json();
              (Array.isArray(j && j.roleCredits) ? j.roleCredits : []).forEach(rc => {
                const role = String(rc && rc.roleTitle || '').trim();
                if (/^(performers?|producers?)$/i.test(role)) (Array.isArray(rc.artists) ? rc.artists : []).forEach(a => a && a.name && names.push(a.name));
              });
            }
          } finally { if (timer) clearTimeout(timer); }
        }
      } catch (e) { names.length = 0; }
      credits.set(uri, { names: cleanNames(names) }); // Recorded even when the fetch fails, so the same song isn't hit again and again
      creditJobs.delete(uri);
      return credits.get(uri);
    })();
    creditJobs.set(uri, job);
    return job;
  }
  // Hangul spelling of names, in order: my chosen spelling → previously found → Wikidata search
  const NAMES_KEY = 'spicy_ko2_names';
  let nameMem = null;
  const nameStore = () => {
    if (nameMem) return nameMem;
    try { nameMem = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch (e) { nameMem = {}; }
    if (!nameMem || typeof nameMem !== 'object' || Array.isArray(nameMem)) nameMem = {};
    return nameMem;
  };
  const nameSave = () => {
    try {
      const o = nameStore(), ks = Object.keys(o);
      if (ks.length > 3000) ks.sort((a, b) => ((o[a] && o[a][1]) || 0) - ((o[b] && o[b][1]) || 0)).slice(0, ks.length - 2500).forEach(k => { delete o[k]; });
      localStorage.setItem(NAMES_KEY, JSON.stringify(o));
    } catch (e) {}
  };
  const nameKey = n => String(n == null ? '' : n).toLowerCase().replace(/\s+/g, ' ').trim();
  const MISS_TTL = 14 * 864e5; // A name not found is searched again after 2 weeks
  // Entry: [Hangul spelling, time found, Hangul spelling of the real name if it is a nickname]
  function cachedEntry(n) {
    const e = nameStore()[nameKey(n)];
    if (!Array.isArray(e)) return undefined;
    if (!e[0] && !e[2] && Date.now() - (e[1] || 0) > MISS_TTL) return undefined;
    return e;
  }
  const cachedName = n => { const e = cachedEntry(n); return e === undefined ? undefined : String(e[0] || ''); };
  const MUSIC_DESC = /singer|rapper|musician|producer|songwriter|composer|band|group|duo|\bDJ\b|artist|vocalist|actor|actress|footballer|athlete|player|boxer|model|comedian|character|city|capital|brand|company|record label/i;
  // Picks the most common spelling among Wikidata's Korean labels: strips parenthesised explanations; a one-word name uses the short nickname if it matches the beginning (투팍 샤커 → 투팍)
  function pickKo(label, aliases, q) {
    const clean = x => String(x || '').replace(/\s*[(（][^)）]*[)）]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const l = clean(label);
    const al = (aliases || []).map(clean).filter(a => a && /[가-힣]/.test(a));
    if (!/\s/.test(String(q).trim())) { const pre = al.find(a => a.length >= 2 && a.length < l.length && l.startsWith(a)); if (pre) return pre; }
    return l;
  }
  // Normalised for comparison with lyrics: $ → s ("Dolla $ign" = "Dolla Sign"), symbols dropped, lowercase
  const normQ = x => String(x == null ? '' : x).toLowerCase().replace(/\$/g, 's').replace(/[^a-z0-9À-ɏ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanKoName = x => String(x || '').replace(/\s*[(（][^)）]*[)）]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  // Looks up a name on Wikidata. Returns:
  // { ko } same name as in the lyrics (or a stage name that is part of the real name: "Dolla $ign" → "달라 사인" in 타이 달라 사인);
  // { nick } the lyrics name is another person's nickname, so only the real name's Hangul is given (Yeezy → 카니예 웨스트); {} not found
  async function wikiKo(name) {
    const q = String(name).trim();
    const qn = normQ(q);
    if (!qn) return {};
    const j = async u => { const r = await fetch(u); if (!r.ok) throw new Error('http'); return r.json(); };
    const W = 'https://www.wikidata.org/w/api.php?format=json&origin=*&';
    const s1 = await j(W + 'action=wbsearchentities&language=en&limit=6&search=' + encodeURIComponent(q));
    let ids = (Array.isArray(s1 && s1.search) ? s1.search : []).filter(x => x && /^Q\d+$/.test(x.id)).map(x => x.id);
    const entities = {};
    const load = async list => {
      const need = list.filter(id => !entities[id]);
      if (!need.length) return;
      const e = await j(W + 'action=wbgetentities&props=labels|aliases|descriptions&languages=ko|en&ids=' + need.join('|'));
      Object.assign(entities, (e && e.entities) || {});
    };
    const judge = () => {
      for (const id of ids) {
        const en = entities[id];
        if (!en) continue;
        const desc = (en.descriptions && en.descriptions.en && en.descriptions.en.value) || '';
        const koL = en.labels && en.labels.ko && en.labels.ko.value;
        if (!koL || !/[가-힣]/.test(koL) || !MUSIC_DESC.test(desc)) continue;
        const enL = (en.labels && en.labels.en && en.labels.en.value) || '';
        const ln = normQ(enL);
        const koAl = ((en.aliases && en.aliases.ko) || []).map(a => a && a.value);
        if (ln === qn) { const out = pickKo(koL, koAl, q); if (out && out.length <= 40) return { ko: out }; continue; }
        // Stage name that is part of the real name: the word at the same position is used only when the English and Hangul names have the same word count
        const qt = qn.split(' '), lt = ln.split(' '), kt = cleanKoName(koL).split(' ');
        if (qt.length < lt.length && kt.length === lt.length) {
          for (let i = 0; i + qt.length <= lt.length; i++) if (qt.every((w, k) => lt[i + k] === w)) return { ko: kt.slice(i, i + qt.length).join(' ') };
        }
        // Another person's nickname (in the English nickname list)
        const enAl = ((en.aliases && en.aliases.en) || []).map(a => normQ(a && a.value));
        if (enAl.includes(qn)) { const real = cleanKoName(koL); if (real && real.length <= 40) return { nick: real }; }
      }
      return null;
    };
    await load(ids);
    let r = judge();
    if (r) return r;
    // If not found, once more with full-text search (stage name in the middle or end of the real name): "Dolla $ign" → Ty Dolla Sign
    const s2 = await j(W + 'action=query&list=search&srlimit=5&srsearch=' + encodeURIComponent(qn));
    const more = (Array.isArray(s2 && s2.query && s2.query.search) ? s2.query.search : []).map(x => x && x.title).filter(t => /^Q\d+$/.test(String(t)));
    ids = more.filter(id => !ids.includes(id));
    if (!ids.length) return {};
    await load(ids);
    r = judge();
    return r || {};
  }
  async function nameLookup(names) {
    const todo = names.filter(n => cachedName(n) === undefined);
    if (!todo.length) return;
    await withTimeout(Promise.all(todo.map(async n => {
      let r;
      try { r = await wikiKo(n); } catch (e) { return; } // Connection errors are not recorded (retried next time)
      nameStore()[nameKey(n)] = [(r && r.ko) || '', Date.now(), (r && r.nick) || ''];
      nameSave();
    })), 5000);
  }
  // Common words that are never taken for a part of a name (withPartNames)
  const NOT_NAME = new Set('god lord jesus christmas mama mommy daddy baby babe girl boy man lady sir dear honey love monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december yeah mmm the and but now then when what why how who where never always tonight today yesterday tomorrow everybody everyone nobody somebody nothing something everything maybe please just still even only every someone anyone cause because like just wish said say tell take give make let see know think feel want need come keep hold stay look find help call turn run stand walk fall dance sing ooh ahh whoa hey'.split(' '));
  // [name, Hangul spelling, 'nick' if a nickname]; for a nickname the real name's Hangul goes in the spelling spot
  function glossaryFor(names) {
    const out = [], seen = new Set();
    (names || []).forEach(n => {
      const k = nameKey(n);
      if (!k || seen.has(k) || !S.nameSearch) return;
      const e = cachedEntry(n);
      if (!e) return;
      if (e[0]) { seen.add(k); out.push([n, String(e[0])]); }
      else if (e[2]) { seen.add(k); out.push([n, String(e[2]), 'nick']); }
    });
    return out;
  }
  // When only part of a name appears ("Bieber" in a Justin Bieber song) and the English and Hangul names have the same word count, the same-position word's spelling is added separately, so the AI writes "비버" instead of expanding to "저스틴 비버"
  function withPartNames(gloss, texts) {
    const out = (gloss || []).slice();
    const has = new Set(out.map(g => nameKey(g[0])));
    const lines = (texts || []).map(x => String(x || ''));
    (gloss || []).forEach(g => {
      if (!Array.isArray(g) || g[2] === 'nick') return;
      const en = String(g[0]).trim().split(/\s+/), ko = cleanKoName(g[1]).split(' ');
      if (en.length < 2 || en.length !== ko.length) return;
      en.forEach((w, i) => {
        if (w.length < 3 || NOT_NAME.has(w.toLowerCase()) || has.has(nameKey(w))) return;
        const re = new RegExp('(^|[^\\p{L}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}])', 'u');
        const full = String(g[0]).toLowerCase();
        if (!lines.some(l => re.test(l) && !l.toLowerCase().includes(full))) return; // Only when a line holds just this word rather than the whole name
        has.add(nameKey(w));
        out.push([w, ko[i]]);
      });
    });
    return out;
  }
  // Collects what goes at the head of the request: credits, then the name search (all with time limits; translation continues if a fetch fails)
  async function prepMeta(uri, texts) {
    await withTimeout(fetchCredits(uri), 5000);
    const m = songMeta();
    if (S.nameSearch && KO()) await nameLookup(m.names); // Names aren't looked up for non-Korean target languages
    m.glossary = KO() ? withPartNames(glossaryFor(m.names), texts) : [];
    return m;
  }
  // Prompt head: title and artist, credit names, name spellings (unknown ones left out)
  function songHead(meta) {
    const m = meta || songMeta();
    const rows = [];
    if (m.title) rows.push('Title: ' + m.title);
    if (m.artist) rows.push('Artist: ' + m.artist);
    const nm = cleanNames(m.names);
    if (!KO()) songHeadEn(m, rows);
    else if (nm.length) rows.push('Credit names (artists and producers of this song): ' + nm.join(', ') + '\nWhere the lyrics use one of these as a name, write it in Korean letters as it sounds, the same way every time; if they use only part of a name, write only that part. The same word used as an ordinary word is translated as usual.');
    const gl = KO() ? (m.glossary || []).filter(g => Array.isArray(g) && g[0] && g[1]) : [];
    const exact = gl.filter(g => g[2] !== 'nick'), nicks = gl.filter(g => g[2] === 'nick');
    if (exact.length) rows.push('Korean spellings of names (looked up online): ' + exact.map(g => g[0] + ' → ' + g[1]).join(', ') + '\nUse exactly these spellings. When a line has only part of a longer name, write only that part.');
    if (nicks.length) rows.push('Nicknames (looked up online): ' + nicks.map(g => g[0] + ' = nickname of ' + g[1]).join(', ') + '\nWrite a nickname as it sounds in Korean letters and never replace it with the real name.');
    return rows.length ? rows.join('\n') : 'Title: (unknown)';
  }
  // Prompt pieces.
  const ruleList = (rules, mark) => rules.map(r => mark + r).join('\n');
  const songBlock = lines => lines.map((t, i) => `${i + 1} | ${t}`).join('\n');
  // Style of the current settings (free if unknown)
  const curStyle = () => (STYLE_INSTR[S.style] ? S.style : 'free');
  // Tells review to keep the chosen style: don't polish literal into free or pull free toward the source
  const REVIEW_KEEP = {
    ko: {
      context: '',
      free: 'The translation is meant to be free (의역): do not pull lines back toward the original\'s wording or word order. ',
      literal: 'The translation is meant to stay close to the original (직역): do not smooth lines into freer Korean or reorder them for flow. Stiffness that comes from following the original is fine; broken grammar is not. '
    },
    other: L => ({
      context: '',
      free: 'The translation is meant to be free: do not pull lines back toward the original\'s wording or word order. ',
      literal: `The translation is meant to stay close to the original: do not smooth lines into freer ${L} or reorder them for flow. Stiffness that comes from following the original is fine; broken grammar is not. `
    })
  };

  // Instructions for translating into Korean, the same for chunks and whole-song requests
  const systemKo = style => `You translate song lyrics into Korean for listeners who read along while the song plays. ${voiceKo(style)}

STYLE: ${STYLE_INSTR[style]}

RULES
- Read the whole song first: who speaks to whom, the mood, the story. A sentence may run over several lines; use the neighbouring lines to understand it. Translate repeated phrases and names the same way each time.
${ruleList(rulesKo(style), '- ')}

OUTPUT
One line for each numbered line you are asked for, written as "[n] translation" with the same number; never split or join lines. ${LINE_ONLY}`;

  // Free / literal: the song is split into chunks sent concurrently; line numbers restart at 0 per chunk.
  // all: every known line of the song, sent for reference when the chunk is only part of it. The instructions are the same as in the whole-song request (buildPromptA)
  function buildPrompt(lines, all, meta) {
    if (!KO()) return buildPromptG(lines, all, meta);
    const n = lines.length;
    const system = systemKo(S.style === 'literal' ? 'literal' : 'free');
    const ctx = n < all.filter(needsTranslate).length ? `\n<whole_song>\n${all.join('\n')}\n</whole_song>\n` : '';
    const user = `${songHead(meta)}
${ctx}
${n} lines to translate are below. Answer with exactly ${n} lines in the form "[i] translation" and nothing more.

<lines>
${lines.map((l, i) => `[${i}] ${l}`).join('\n')}
</lines>`;
    return { system, user };
  }

  // Whole-song request (context style, single-line re-translation): the song in order (repeats included) with numbers; lines to translate are requested by number, so the AI sees the context even when line order changes with playback or some lines are Korean.
  // style: this request only (re-translation); defaults to the current settings
  function buildPromptA(chunk, songLines, numOf, done, meta, style) {
    if (!KO()) return buildPromptAG(chunk, songLines, numOf, done, meta, style);
    style = normStyle(style) || curStyle();
    const n = chunk.length;
    const system = systemKo(style);
    const doneTxt = done.length
      ? `\n<already_translated>\n${done.map(([num, ko]) => `[${num}] ${ko}`).join('\n')}\n</already_translated>\nThese lines of this song were translated earlier. Match their register and word choices, and do not output them again.\n`
      : '';
    const user = `${songHead(meta)}

<song>
${songBlock(songLines)}
</song>
${doneTxt}
<translate>
${chunk.map(k => `[${numOf.get(k)}] ${k}`).join('\n')}
</translate>

Translate the ${n} numbered lines in <translate> into Korean, reading the whole song above for context. Answer with exactly ${n} lines, each written as "[n] translation", and nothing more.`;
    return { system, user };
  }

  // Review: shows the whole translated song with the source and receives only the lines to fix.
  // Same style instruction and rule list as translating, and keeps the chosen style
  function buildReviewPrompt(items, songLines, meta) {
    if (!KO()) return buildReviewPromptG(items, songLines, meta);
    const style = curStyle();
    // Whether a few polite lines are mixed into a casual song: only when polite lines are at most 1/4 of casual ones and there are 4+ casual lines (all-polite or half-and-half songs are treated as deliberate)
    const nPolite = items.filter(([, , ko]) => politeKo(ko)).length;
    const nCasual = items.filter(([, , ko]) => HANGUL.test(ko) && !politeKo(ko)).length;
    const politeOdd = ko => nPolite > 0 && nCasual >= 4 && nPolite * 4 <= nCasual && politeKo(ko);
    const system = `You edit the Korean translation of song lyrics for listeners who read along while the song plays. Fix only real problems.

STYLE OF THE TRANSLATION: ${STYLE_INSTR[style]}

Change a line only if it clearly has one of these problems:
- wrong, missing or added meaning
- ${style === 'literal' ? 'broken or ungrammatical Korean' : 'stiff or unnatural Korean, or translationese (번역투)'}
- register, pronouns or word choices that do not match the rest of the song; repeated phrases must be translated the same way
- more than one translation in one line: keep the one that fits best
- a ⚠ mark: "written only by sound" means translate those words by meaning; "polite ending" means use the song's casual ending unless the line really is spoken politely
- it breaks one of these rules:
${ruleList(rulesKo(style), '  * ')}
Do not rewrite for taste; usually most lines stay as they are. ${REVIEW_KEEP.ko[style]}Never move words between lines.

OUTPUT
Only the changed lines, written as "[n] corrected translation" with the same number, or exactly NONE if nothing needs to change. ${LINE_ONLY}`;
    const user = `${songHead(meta)}

<song>
${songBlock(songLines)}
</song>

<review>
${items.map(([num, src, ko]) => `[${num}] SRC: ${src}\n     KO: ${ko}${soundCopy(ko, src) ? '  ⚠ English words written only by sound' : ''}${politeOdd(ko) ? '  ⚠ polite ending in a casual song' : ''}`).join('\n')}
</review>

Check the Korean (KO) of each numbered line in <review> against its original (SRC) and the whole song. Return only the corrected lines as "[n] corrected translation", or NONE.`;
    return { system, user };
  }

  // Credit names for every language other than Korean: written exactly as listed
  function songHeadEn(m, rows) {
    const nm = cleanNames(m.names);
    if (nm.length) rows.push('Credit names (artists and producers of this song): ' + nm.join(', ') + '\nWhere the lyrics, in any script, use one of these as a name, write it exactly as listed; if they use only part of a name, write only that part. The same word used as an ordinary word is translated as usual.');
  }
  // Every translation language other than Korean (1.35.0: English too). Same principles as the Korean prompt, no word pairs and no example lines:
  // shared rules + the few writing rules only that language needs (LANG_PROFILE).
  // A new language needs one LANG_INFO line and a few LANG_PROFILE lines; the prompt is in English
  const voiceG = (L, style) => (style === 'literal'
    ? `Write correct, readable ${L} that stays close to the original.`
    : `Write natural spoken ${L}, never translationese: no word-for-word idioms and no phrasing copied from the original's grammar.`);
  const STYLE_INSTR_G = (L, k) => ({
    context: 'Faithful and plain. Work out from the whole song what each line refers to and write that meaning so it is clear on first read. A line that already makes sense word for word is translated as it is, not explained. For wordplay, carry over the joke or what it means, not the words.',
    free: `It should sound as if written for a song in ${L}. Keep each line's meaning, mood, images and formality. Replace idioms and slang with ${L} expressions of the same meaning and strength, and keep metaphors as images instead of explaining them.`,
    literal: `Follow the original's words, order, images and even its ambiguity. Change only what ${L} grammar needs. Give slang and idioms a ${L} counterpart of the same strength. Where natural ${L} and the original pull apart, follow the original.`
  })[k] || '';
  const CORE_RULES = L => [
    "Never add, drop or invent meaning, and keep every line's content on its own line. Keep lines short enough to read while sung: cut filler, never meaning.",
    `Register: follow the original's tone and who is being addressed; where it gives no sign, use casual spoken ${L}. Keep one register for the whole song.`,
    'A line cut off mid-sentence becomes a natural piece of that sentence that the next line can continue.',
    `Every line must be real ${L}: no original text left in, no romanization, and no foreign words merely spelled by sound. Translate greetings, terms of address and exclamations that mean something by their meaning.`,
    `Write by sound only names, loanwords ${L} speakers really use, and sound words (keep their length and number of repeats). A name whose words matter to the line is translated instead.`,
    `Curses aimed at someone keep their force; a swear used only for emphasis becomes a natural ${L} intensifier. Words masked with asterisks stay masked.`,
    `In a line that already contains ${L}, keep those words unchanged and translate only the other words so that the line reads as one.`,
    'Words in parentheses are background vocals: translate them and keep the parentheses. Keep ♪, section labels and a " / " of the original as they are.',
    'Keep quotation marks only when they open and close on the same line of the original. No period or comma at the end of a line; keep question and exclamation marks.'
  ];
  const LANG_PROFILE = {
    en: [
      'Where the original leaves out who acts, work it out from the song and write it in.',
      'Latin letters only; names in the spelling English-language media use. Capitalize the first letter of every line; ordinary words shouted in capitals go in ordinary case.'
    ],
    ja: [
      'Leave out subjects and objects where Japanese would. Choose one word for "I" and one for "you" that fit the singer, and keep them for the whole song.',
      'Foreign names and sound words in katakana; Japanese, Chinese and Korean names in their usual Japanese writing. Names Japanese media write in Latin letters may stay so.',
      'Punctuation: no 。 or 、 at the end of a line; quotes are 「」. Amounts, times and dates in Arabic digits with Japanese units.'
    ],
    es: [
      'Neutral Latin American Spanish that reads naturally in every country: ustedes, never vosotros, and no slang only one country uses.',
      'Names from other scripts in the spelling Spanish-language media use. Questions and exclamations open with ¿ and ¡. Capitalize the first letter of every line.'
    ],
    'pt-BR': [
      'Brazilian Portuguese as it is spoken, never European Portuguese.',
      'Names from other scripts in the spelling Brazilian media use. Capitalize the first letter of every line.'
    ]
  };
  const rulesG = L => CORE_RULES(L).concat(LANG_PROFILE[S.lang] || []);
  function systemG(style) {
    const L = LI().name;
    return `You translate song lyrics from any language into ${L} for listeners who read along while the song plays. ${voiceG(L, style)}

STYLE: ${STYLE_INSTR_G(L, style)}

RULES
- Read the whole song first: who speaks to whom, the mood, the story. A sentence may run over several lines; use the neighbouring lines to understand it. Translate repeated phrases and names the same way each time.
${ruleList(rulesG(L), '- ')}

OUTPUT
One line for each numbered line you are asked for, written as "[n] translation" with the same number; never split or join lines. ${LINE_ONLY}`;
  }
  function buildPromptG(lines, all, meta) {
    const n = lines.length;
    const system = systemG(S.style === 'literal' ? 'literal' : 'free');
    const ctx = n < all.filter(needsTranslate).length ? `\n<whole_song>\n${all.join('\n')}\n</whole_song>\n` : '';
    const user = `${songHead(meta)}
${ctx}
${n} lines to translate are below. Answer with exactly ${n} lines in the form "[i] translation" and nothing more.

<lines>
${lines.map((l, i) => `[${i}] ${l}`).join('\n')}
</lines>`;
    return { system, user };
  }
  function buildPromptAG(chunk, songLines, numOf, done, meta, style) {
    style = normStyle(style) || curStyle();
    const L = LI().name;
    const n = chunk.length;
    const system = systemG(style);
    const doneTxt = done.length
      ? `\n<already_translated>\n${done.map(([num, tr]) => `[${num}] ${tr}`).join('\n')}\n</already_translated>\nThese lines of this song were translated earlier. Match their voice and word choices, and do not output them again.\n`
      : '';
    const user = `${songHead(meta)}

<song>
${songBlock(songLines)}
</song>
${doneTxt}
<translate>
${chunk.map(k => `[${numOf.get(k)}] ${k}`).join('\n')}
</translate>

Translate the ${n} numbered lines in <translate> into ${L}, reading the whole song above for context. Answer with exactly ${n} lines, each written as "[n] translation", and nothing more.`;
    return { system, user };
  }
  function buildReviewPromptG(items, songLines, meta) {
    const style = curStyle();
    const L = LI().name;
    const system = `You edit the ${L} translation of song lyrics for listeners who read along while the song plays. Fix only real problems.

STYLE OF THE TRANSLATION: ${STYLE_INSTR_G(L, style)}

Change a line only if it clearly has one of these problems:
- wrong, missing or added meaning
- ${style === 'literal' ? `broken or ungrammatical ${L}` : `stiff or unnatural ${L}, or translationese`}
- register, pronouns or word choices that do not match the rest of the song; repeated phrases must be translated the same way
- more than one translation in one line: keep the one that fits best
- it breaks one of these rules:
${ruleList(rulesG(L), '  * ')}
Do not rewrite for taste; usually most lines stay as they are. ${REVIEW_KEEP.other(L)[style]}Never move words between lines.

OUTPUT
Only the changed lines, written as "[n] corrected translation" with the same number, or exactly NONE if nothing needs to change. ${LINE_ONLY}`;
    const user = `${songHead(meta)}

<song>
${songBlock(songLines)}
</song>

<review>
${items.map(([num, src, tr]) => `[${num}] SRC: ${src}\n     TR: ${tr}`).join('\n')}
</review>

Check the ${L} translation (TR) of each numbered line in <review> against its original (SRC) and the whole song. Return only the corrected lines as "[n] corrected translation", or NONE.`;
    return { system, user };
  }

  // Accepted thinking levels differ per model (e.g. gemini-3-pro-preview only low/high); unsupported ones go to the nearest
  function levelFor(m, want) {
    if (/^gemini-3-pro/.test(m) && (want === 'medium' || want === 'minimal')) return 'low';
    return want;
  }
  function thinkingFor(model) {
    const m = String(model).replace(/^models\//, '').toLowerCase();
    // Translation needs no deep reasoning, so it is set to the minimum
    if (/^gemini-(?:[3-9]|\d{2,})/.test(m)) return { thinkingLevel: 'low' }; // Gemini 3 and newer
    if (/^gemini-2\.5-flash(-lite)?(-preview[\w-]*)?$/.test(m)) return { thinkingBudget: 0 };
    return null;
  }

  // Readable errors
  let AI_IDLE_MS = 150000; // Cut the response off if no character arrives in this time (so a stalled request doesn't leave "Translating" forever)
  // Error text from the server; reads {error:{message}} / {error:"…"} / {message} / {detail}.
  // Also the server's "retry in N seconds" in ms (Retry-After header, Gemini retryDelay, "retry in 23s" in the message); 0 if none
  function retryMsOf(res, body) {
    let sec = 0;
    try {
      const h = res && res.headers && res.headers.get && res.headers.get('retry-after');
      if (h && /^\d+(\.\d+)?$/.test(h.trim())) sec = parseFloat(h);
      if (!sec && body) {
        const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body) || /retry in (\d+(?:\.\d+)?)\s*s/i.exec(body);
        if (m) sec = parseFloat(m[1]);
      }
    } catch (e) {}
    return sec > 0 ? Math.round(sec * 1000) : 0;
  }
  async function apiErrorText(res) {
    try {
      const t = await res.text();
      if (res.status === 429) res.retryMs = retryMsOf(res, t);
      let j = null;
      try { j = JSON.parse(t); } catch (e) {}
      const m = j && typeof j === 'object'
        ? ((j.error && (typeof j.error === 'string' ? j.error : j.error.message)) || j.message || j.detail)
        : (/^\s*</.test(t) ? '' : t);
      return String(m || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    } catch (e) { return ''; }
  }
  // Reads the server's event stream (SSE); calls fn(event name, data) at each event end. arm() extends the stall watch while text arrives
  async function readSSE(res, arm, fn) {
    const emit = ev => {
      let name = '';
      const data = [];
      ev.split(/\r?\n/).forEach(l => {
        if (l.startsWith('event:')) name = l.slice(6).trim();
        else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''));
      });
      if (data.length) fn(name, data.join('\n'));
    };
    if (!(res.body && res.body.getReader)) { (await res.text()).split(/\r?\n\r?\n/).forEach(emit); return; }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm(); // Not cut off while text is arriving
        buf += dec.decode(value, { stream: true });
        let m;
        while ((m = buf.match(/\r?\n\r?\n/))) {
          emit(buf.slice(0, m.index));
          buf = buf.slice(m.index + m[0].length);
        }
      }
      buf += dec.decode();
      if (buf.trim()) emit(buf);
    } finally {
      try { const p = reader.cancel(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    }
  }
  // Gemini errors. An error carries a short reason (short) for the lyrics view; the settings status line shows the full sentence (message)
  function geminiError(code, msg, model, retryMs) {
    const more = msg ? ' — ' + (msg.length > 140 ? msg.slice(0, 140) + '…' : msg) : '';
    if (code === 429) return Object.assign(new Error('Usage limit exceeded (429). Try again in a moment or add another key'), { nextKey: true, short: 'Limit exceeded', retryMs: retryMs || 0 });
    if (code === 400 && /api[ _]?key/i.test(msg)) return Object.assign(new Error('The API key is not valid (400)'), { nextKey: true, short: 'API key error' });
    if (code === 403 && /location|region|country/i.test(msg)) return Object.assign(new Error(`Not available in this region (403)${more}`), { fatal: true, short: 'Unsupported region' });
    if (code === 401 || code === 403) return Object.assign(new Error(`This API key can’t be used (${code})${more}`), { nextKey: true, short: 'API key error' });
    if (code === 404) return Object.assign(new Error(`Model not found (${modelLabel(model)}). Choose another model in settings`), { fatal: true, short: 'Model not found' });
    // 400: request format problem (same with another key, so not passed on). If the thinking setting is the cause, drop it and resend
    if (code === 400) return Object.assign(new Error(`Request error (400)${more}`), { fatal: true, thinking: /think/i.test(msg), short: 'Request error' });
    if (code === 503) return Object.assign(new Error('The Gemini server is busy (503). Please try again in a moment'), { short: 'Server busy' });
    if (code >= 500) return Object.assign(new Error(`Gemini server error (${code})`), { short: 'Server error' });
    return Object.assign(new Error(`HTTP ${code}${more}`), { short: 'Server error' });
  }
  function finishError(finish) {
    if (finish === 'MAX_TOKENS') return Object.assign(new Error('The response was too long and got cut off (MAX_TOKENS)'), { noRetry: true, short: 'Response cut off' });
    if (/SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(finish)) return Object.assign(new Error(`Blocked by the safety filter (${finish})`), { noRetry: true, short: 'Safety filter' });
    if (finish === 'RECITATION') return Object.assign(new Error('Blocked by the recitation filter (RECITATION)'), { noRetry: true, short: 'Recitation filter' });
    return Object.assign(new Error('Response stopped: ' + finish), { short: 'Response interrupted' });
  }
  // Short reason for the lyrics view: the error's short if present, else derived from the message (Google errors etc.)
  const REASONS = [
    [/Usage limit|\b429\b/, 'Limit exceeded'],
    [/^No API key/, 'No API key'],
    [/API key|key can’t/, 'API key error'],
    [/Model not found/, 'Model not found'],
    [/Can’t connect|Couldn’t connect|network|failed to fetch|load failed/i, 'Connection failed'],
    [/No response|timed out|abort|timeout/i, 'No response'],
    [/is busy|\b503\b/, 'Server busy'],
    [/server error|\bHTTP 5\d\d\b|\(5\d\d\)|format error|response format/i, 'Server error'],
    [/safety filter|Request blocked/i, 'Safety filter'],
    [/recitation filter/i, 'Recitation filter'],
    [/cut off|MAX_TOKENS/, 'Response cut off'],
    [/Empty response|빈 응답/, 'Empty response'],
    [/authenticat/i, 'Authentication failed'],
    [/Request error|\(400\)/, 'Request error']
  ];
  function briefReason(e) {
    if (e && e.short) return e.short;
    const m = String((e && e.message) || e || '');
    for (const [re, t] of REASONS) if (re.test(m)) return t;
    return '';
  }

  // The Gemini key goes in a header (x-goog-api-key), not the address (addresses end up in logs and error screens).
  // If the header request is blocked at connection (TypeError), resend once the old way (key= in the address) and keep using it if that works
  let gKeyInUrl = false;
  async function gFetch(path, key, init) {
    const send = inUrl => fetch(GEMINI_BASE + path + (inUrl ? (path.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(key) : ''),
      Object.assign({}, init, { headers: Object.assign({}, init && init.headers, inUrl ? {} : { 'x-goog-api-key': key }) }));
    if (gKeyInUrl) return send(true);
    try { return await send(false); }
    catch (e) {
      if (!(e && e.name === 'TypeError')) throw e; // Abort (AbortError) etc. pass through
      const r = await send(true);
      gKeyInUrl = true;
      return r;
    }
  }
  // Streams the response and calls onText(whole text so far) as lines complete
  async function geminiOne(d, key, system, user, onText, opt) {
    const model = d.model;
    const gc = {};
    const temp = opt && 'temperature' in opt ? opt.temperature : 0.4;
    if (temp != null) gc.temperature = temp;
    gc.maxOutputTokens = MAX_OUT;
    const th = opt && 'thinking' in opt ? opt.thinking : thinkingFor(model);
    if (th) gc.thinkingConfig = th;
    const path = `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    let lastErr, noThink = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      let idle = 0;
      const arm = () => { clearTimeout(idle); if (ctl) idle = setTimeout(() => ctl.abort(), AI_IDLE_MS); };
      try {
        if (noThink) delete gc.thinkingConfig;
        arm();
        if (opt && opt.meter) opt.meter.req++;
        const res = await gFetch(path, key, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: gc
          }),
          signal: ctl ? ctl.signal : undefined
        });
        if (!res.ok) throw geminiError(res.status, await apiErrorText(res), model, res.retryMs);

        let full = '', finish = '', blocked = '';
        await readSSE(res, arm, (name, data) => {
          if (data === '[DONE]') return;
          let j; try { j = JSON.parse(data); } catch (e) { return; }
          if (j?.promptFeedback?.blockReason) blocked = j.promptFeedback.blockReason;
          const um = j?.usageMetadata;
          if (um && opt && opt.meter && um.promptTokenCount != null) { // Each stream chunk carries the total so far (the last value is final)
            opt.meter.tin = um.promptTokenCount || 0;
            opt.meter.tout = (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0);
            opt.meter.real = true;
          }
          const cand = j?.candidates?.[0];
          if (cand?.finishReason) finish = cand.finishReason;
          const t = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
          if (t) { full += t; if (onText) onText(full, false); }
        });
        if (blocked) throw Object.assign(new Error('Request blocked (' + blocked + ')'), { fatal: true, short: 'Request blocked' });
        if (finish && finish !== 'STOP') throw finishError(finish);
        if (onText) onText(full, true);
        return full;
      } catch (e0) {
        let e = e0;
        if (e && e.name === 'AbortError') e = Object.assign(new Error(`No response from Gemini (${AI_IDLE_MS / 1000} s). Please try again in a moment`), { noRetry: true, short: 'No response' });
        else if (e && e.name === 'TypeError' && /fetch|network|load failed/i.test(e.message || '')) e = Object.assign(new Error('Can’t connect to Gemini (network)'), { short: 'Connection failed' });
        lastErr = e;
        // If the model rejects the thinking setting, drop it and resend once
        if (e.thinking && gc.thinkingConfig && !noThink) { noThink = true; continue; }
        if (e.fatal || e.nextKey || e.noRetry || attempt >= 1) break;
        await delay(800);
      } finally { clearTimeout(idle); }
    }
    throw lastErr;
  }

  // With several keys, moves to the next after a limit (429) or key error, starting from the last key that worked (so a limited key isn't hit first every time)
  const keyStart = new Map(); // engine id → index of the key to try first
  async function withKeys(id, keys, needKey, one) {
    if (!keys.length) {
      if (needKey) throw mkErr(kx('No API key', 'API 키가 없어요'), { fatal: true, short: 'No API key' });
      return one('');
    }
    const n = keys.length, s0 = (keyStart.get(id) || 0) % n;
    let lastErr;
    for (let i = 0; i < n; i++) {
      const k = (s0 + i) % n;
      try { const r = await one(keys[k]); keyStart.set(id, k); return r; }
      catch (e) {
        lastErr = e;
        if (!(e && e.nextKey) || e.partial) break; // Errors unrelated to the key, or after translation started arriving, aren't passed to the next key
        if (i < n - 1) keyStart.set(id, (k + 1) % n);
      }
    }
    if (lastErr && lastErr.nextKey && n > 1) lastErr.message += ` (all ${n} keys)`;
    throw lastErr;
  }
  // Request with one AI engine definition (Gemini / Claude / OpenAI-compatible); errors after text started arriving get a partial mark
  function callDef(d, keys, id, system, user, onText, opt) {
    return withKeys(id, keys, needsKey(d), key => {
      let got = false;
      const t = onText ? (text, fin) => { if (text) got = true; onText(text, fin); } : null;
      // Counts requests and tokens (usage display); estimates from characters if the server doesn't report tokens
      const meter = { req: 0, tin: 0, tout: 0, real: false };
      const t0 = Date.now();
      const o = Object.assign({}, opt, { meter });
      const run = d.type === 'gemini' ? geminiOne(d, key, system, user, t, o)
        : d.type === 'anthropic' ? anthropicCall(d, key, system, user, t, o)
          : openaiCall(d, key, system, user, t, o);
      const uid = id === 'test' ? (opt && opt.useId) || '' : id; // The connection test counts toward the edited engine's usage (not for a new engine)
      return run.then(text => {
        if (uid) noteUse(uid, { req: meter.req, fail: Math.max(0, meter.req - 1), tin: meter.real ? meter.tin : estTok(system) + estTok(user), tout: meter.real ? meter.tout : estTok(text), est: meter.real ? 0 : 1, key, st: 'ok', rl: meter.rl });
        logReq(opt && opt.log, d, id, { ms: Date.now() - t0, att: meter.req, tin: meter.real ? meter.tin : estTok(system) + estTok(user), tout: meter.real ? meter.tout : estTok(text), est: !meter.real, ok: true });
        return text;
      }, e => {
        if (got && e) e.partial = true;
        logReq(opt && opt.log, d, id, { ms: Date.now() - t0, att: meter.req, tin: meter.real ? meter.tin : 0, tout: meter.real ? meter.tout : 0, est: !meter.real, ok: false, err: redactKeys((e && e.message) || e).slice(0, 300) });
        if (uid) noteUse(uid, { req: meter.req, fail: meter.req, tin: meter.real ? meter.tin : 0, tout: meter.real ? meter.tout : 0, key, rl: meter.rl, st: e && e.nextKey ? (e.short === 'Limit exceeded' || /\b429\b/.test(e.message || '') ? 'limit' : 'bad') : '' });
        throw e;
      });
    });
  }

  // Gemini text models usable for translation: every gemini* model that supports generateContent except kinds that can't translate text
  // (embedding, image, audio / speech, video, live, robotics, computer use, tool-calling variants, QA, experimental, vision-only), so a new naming scheme shows up by itself
  const NOT_TEXT_MODEL = /embed|imagen|image|vision|audio|tts|speech|transcri|dictat|live|veo|aqa|robotics|computer|-exp(?:-|$)|native|learnlm|gemma|nano|banana|custom-?tools/;
  const isTextModel = id => /^gemini/.test(id) && !NOT_TEXT_MODEL.test(id.toLowerCase());
  // List order: newer version first; same version flash → flash-lite → pro, stable above preview
  function modelRank(id) {
    const m = /^gemini-(\d+(?:\.\d+)?)/.exec(id);
    const v = m ? m[1].split('.').map(Number) : [-1, 0];
    const tier = /flash-lite/.test(id) ? 1 : /flash/.test(id) ? 0 : /pro/.test(id) ? 2 : 3;
    const kind = /-preview/.test(id) ? 3 : /-\d{3}$/.test(id) ? 2 : /-latest$/.test(id) ? 1 : 0;
    return [-v[0], -(v[1] || 0), tier, kind];
  }
  function byModelRank(a, b) {
    const ra = modelRank(a.id), rb = modelRank(b.id);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }
  // Translation-capable text models from the Gemini API list (newest first)
  async function fetchGeminiModels(keys) {
    if (!keys.length) return [];
    // If the first key is blocked, gets the list with the next key
    let data = null, lastErr = null;
    for (const key of keys) {
      try {
        const res = await gFetch('/models?pageSize=200', key, {});
        if (!res.ok) { lastErr = geminiError(res.status, await apiErrorText(res), '', res.retryMs); continue; }
        data = await res.json();
        break;
      } catch (e) { lastErr = e && e.name === 'TypeError' ? Object.assign(new Error('Can’t connect to Gemini (network)'), { short: 'Connection failed' }) : e; }
    }
    if (!data) throw lastErr || new Error('Couldn’t get the model list');
    const list = [];
    for (const m of (data && data.models) || []) {
      const id = String((m && m.name) || '').replace(/^models\//, '');
      const methods = (m && m.supportedGenerationMethods) || [];
      if (!isTextModel(id) || RETIRED[id] || !methods.includes('generateContent')) continue;
      list.push({ id, name: m.displayName || id });
    }
    return list.sort(byModelRank);
  }

  // todo arrives in the order needed now. The first chunk is kept small to return fast; the rest are split large and sent concurrently
  function planChunks(items, first, size) {
    if (!items.length) return [];
    if (items.length <= Math.round(first * 1.5)) return [items];
    const out = [items.slice(0, first)];
    for (let i = first; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
  }
  async function pool(items, limit, fn) {
    let next = 0;
    const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  }

  // AI engines (Gemini and hand-added AIs) translate one song; prompts and result handling are shared, only the call function (callFor) and the amount sent at once differ.
  // Hand-added AIs have an unknown output limit, so they send smaller chunks than Gemini.
  // pool (concurrent requests) is the engine's 'concurrent requests' value if set, else 2; the context style sends in order, so it has no effect
  const aiLimits = id => {
    const d = customDef(id) || {};
    const g = d.type === 'gemini';
    return { first: 24, size: g ? 100 : 60, pool: d.par || 2, a: g ? 150 : 80 };
  };
  const notReady = id => {
    const what = engineIssue(id) || 'API key';
    return mkErr(kx(`No ${what}`, `${ISSUE_KO[what] || what} 없어요`), { fatal: true, short: what === 'model name' ? 'No model' : what === 'consent' ? 'Not agreed' : 'No API key' });
  };
  async function engAiPlain(id, todo, all, onPartial, meta, uri, extra) {
    if (!engineReady(id)) throw notReady(id);
    const call = callFor(id), lim = aiLimits(id);
    uri = uri || curUri;
    const out = new Map();
    const answered = new Set(); // Lines the AI answered (including answers identical to the source); lines not here are the missing lines
    let err = null, stop = false, again = false, round = 0; // round: 0 = first request, then the missing-line retries
    const soft = new Map(); // Korean lines still holding English: asked again, taken as they are if retries don't fix them
    const runChunk = async chunk => {
      if (stop) return;
      traceTry(uri, chunk);
      const emitted = new Set();
      const take = (text, final) => {
        // While streaming, only lines ended by a line break are read
        const upto = final ? text.length : text.lastIndexOf('\n');
        if (upto <= 0) return;
        const map = parseAi(text.slice(0, upto));
        chunk.forEach((src, idx) => {
          if (emitted.has(idx) || !map.has(idx)) return;
          traceAi(uri, src, map.get(idx));
          const ko = cleanOut(map.get(idx), src);
          emitted.add(idx);
          if (untranslated(ko, src)) { traceWhy(uri, src, reAsk(ko, src) ? 'Left in English' : 'Same as the original', map.get(idx), !reAsk(ko, src)); if (!reAsk(ko, src)) answered.add(src); return; } // Effectively-original results are discarded; lines with English are re-requested as missing lines, name-only lines are not asked again
          if (KO() && leftover(ko, src)) { soft.set(src, ko); traceWhy(uri, src, 'Left in English', map.get(idx), false); return; }
          soft.delete(src);
          answered.add(src);
          out.set(src, ko); if (onPartial) onPartial(src, ko);
        });
      };
      try {
        const { system, user } = buildPrompt(chunk, all.length <= 250 ? all : chunk, meta);
        // Same temperature as other requests (context, re-translation, review); Gemini 3 uses Google's recommended default
        const text = await call(system, user + (again ? againNote() : '') + (extra || ''), take, { temperature: tempOf(id), log: { uri, kind: 'translate', round, n: chunk.length } });
        if (!parseAi(text).size) throw new Error(kx('Empty response', '빈 응답'));
        take(text, true);
      } catch (e) { err = e; if (e.fatal) stop = true; }
    };
    await pool(planChunks(todo, lim.first, lim.size), lim.pool, runChunk);
    // Missing-line retry: re-requests only the lines missing from the response, at most RETRY_ROUNDS times; not resent if nothing arrived because of an error (key error etc.)
    for (let rr = 0; rr < RETRY_ROUNDS && !stop && (answered.size || !err); rr++) {
      const missing = todo.filter(k => !answered.has(k));
      if (!missing.length) break;
      again = true; round = rr + 1;
      setStatus(`Retranslating ${missing.length} missing ${pl(missing.length, 'line', 'lines')}…`, false);
      await pool(planChunks(missing, lim.first, lim.size), lim.pool, runChunk);
    }
    soft.forEach((ko, src) => { if (!out.has(src)) { out.set(src, ko); if (onPartial) onPartial(src, ko); } });
    if (!out.size && err) throw err;
    return out;
  }

  // A: improved method. Lines per request for one song is aiLimits(id).a (Gemini 150); lines flow in one by one, so first-line speed is unchanged
  const isG3 = m => /^gemini-(?:[3-9]|\d{2,})/.test(String(m).replace(/^models\//, '').toLowerCase());
  // Google recommends leaving Gemini 3 temperature at the default 1.0 (lowering may cause repetition and quality loss); other models stay at 0.4
  const tempFor = model => (isG3(model) ? null : 0.4);
  // All song lines (repeats included, in order) and line → number (first position); without Spicy's stored lyrics, uses the line order known now
  function songNumbering(uri, todo, all) {
    const lines = [];
    if (lyr.uri && lyr.uri === uri && Array.isArray(lyr.lines) && lyr.lines.length) lyr.lines.forEach(l => lines.push(l.k));
    else (all || []).forEach(k => lines.push(k));
    const numOf = new Map();
    lines.forEach((k, i) => { if (!numOf.has(k)) numOf.set(k, i + 1); });
    (todo || []).forEach(k => { if (!numOf.has(k)) { lines.push(k); numOf.set(k, lines.length); } });
    return { lines, numOf };
  }
  // Lines already translated in this song, sent along so the next request matches tone and word choice
  function refPairs(uri, numOf, out, skipKeys) {
    const seen = new Set(), arr = [];
    const add = (k, ko) => { const n = numOf.get(k); if (n && ko && !seen.has(n) && !skipKeys.has(k)) { seen.add(n); arr.push([n, ko]); } };
    out.forEach((ko, k) => add(k, ko));
    if (uri === curUri && mapUri === uri) curMap.forEach((ko, k) => add(k, ko));
    return arr.sort((a, b) => a[0] - b[0]).slice(0, 300);
  }
  async function engAiBetter(id, todo, all, onPartial, meta, uri, extra) {
    if (!engineReady(id)) throw notReady(id);
    const call = callFor(id), lim = aiLimits(id);
    uri = uri || curUri;
    const { lines: songLines, numOf } = songNumbering(uri, todo, all);
    const out = new Map();
    const answered = new Set();
    let err = null, stop = false, again = false, round = 0;
    const soft = new Map();
    const runChunk = async chunk => {
      traceTry(uri, chunk);
      const byNum = new Map(chunk.map(k => [numOf.get(k), k]));
      const emitted = new Set();
      const take = (text, final) => {
        const upto = final ? text.length : text.lastIndexOf('\n');
        if (upto <= 0) return;
        parseAi(text.slice(0, upto)).forEach((v, num) => {
          const src = byNum.get(num);
          if (!src || emitted.has(num)) return;
          emitted.add(num);
          traceAi(uri, src, v);
          const ko = cleanOut(v, src);
          if (untranslated(ko, src)) { traceWhy(uri, src, reAsk(ko, src) ? 'Left in English' : 'Same as the original', v, !reAsk(ko, src)); if (!reAsk(ko, src)) answered.add(src); return; }
          if (KO() && leftover(ko, src)) { soft.set(src, ko); traceWhy(uri, src, 'Left in English', v, false); return; }
          soft.delete(src);
          answered.add(src);
          out.set(src, ko); if (onPartial) onPartial(src, ko);
        });
      };
      try {
        let done = refPairs(uri, numOf, out, new Set(chunk));
        // A missing-line retry asks only a few lines and gets only the translated lines near them (the whole song is still in <song>), so it costs far less than the first request
        if (again) { const want = chunk.map(k => numOf.get(k)); done = done.filter(([n]) => want.some(m => Math.abs(m - n) <= 4)).slice(0, 40); }
        const { system, user } = buildPromptA(chunk, songLines, numOf, done, meta);
        const text = await call(system, user + (again ? againNote() : '') + (extra || ''), take, { temperature: tempOf(id), log: { uri, kind: 'translate', round, n: chunk.length } });
        if (!parseAi(text).size) throw new Error(kx('Empty response', '빈 응답'));
        take(text, true);
      } catch (e) { err = e; if (e.fatal) stop = true; }
    };
    // A long song is split and sent in order; later requests carry the earlier translations for reference (not translated in parallel)
    for (let i = 0; i < todo.length && !stop; i += lim.a) await runChunk(todo.slice(i, i + lim.a));
    for (let rr = 0; rr < RETRY_ROUNDS && !stop && (answered.size || !err); rr++) {
      const missing = todo.filter(k => !answered.has(k));
      if (!missing.length) break;
      again = true; round = rr + 1;
      setStatus(`Retranslating ${missing.length} missing ${pl(missing.length, 'line', 'lines')}…`, false);
      for (let i = 0; i < missing.length && !stop; i += lim.a) await runChunk(missing.slice(i, i + lim.a));
    }
    soft.forEach((ko, src) => { if (!out.has(src)) { out.set(src, ko); if (onPartial) onPartial(src, ko); } });
    if (!out.size && err) throw err;
    return out;
  }

  // B: polish after translation
  const REFINE_MIN = 5; // No polish when only a few lines were added to an already translated song
  const RETRY_ROUNDS = 2; // Missing-line retry: maximum number of re-requests
  // Polish with the first usable AI engine in order that isn't resting
  const refineEngine = () => usableEngines().find(k => isAiEngine(k) && !(cool[k] && cool[k].until > Date.now())) || '';
  let langGen = 0; // Bumped whenever the translation language changes
  const gen = new Map(); // Per-song translation turn: if re-translation starts during polishing, the polished result is discarded
  // Polishing finds places to fix, so it gets a little thinking (translation stays low)
  function reviewThinking(model) {
    const m = String(model).replace(/^models\//, '').toLowerCase();
    if (/^gemini-(?:[3-9]|\d{2,})/.test(m)) return { thinkingLevel: levelFor(m, 'medium') };
    if (/^gemini-2\.5-/.test(m)) return { thinkingBudget: 1024 };
    return null;
  }
  // Reviews the whole translation and returns {source → {from, to}}
  async function reviewSong(uri, pairs, meta, id) {
    const keys = pairs.map(p => p[0]);
    const { lines: songLines, numOf } = songNumbering(uri, keys, keys);
    const items = pairs
      .filter(p => p[0] && p[1] && numOf.has(p[0]))
      .map(p => [numOf.get(p[0]), p[0], p[1]])
      .sort((a, b) => a[0] - b[0]);
    const fixes = new Map();
    if (!items.length) return fixes;
    const { system, user } = buildReviewPrompt(items, songLines, meta);
    const rd = customDef(id);
    const text = await callFor(id)(system, user, null, { temperature: tempOf(id), thinking: rd && rd.type === 'gemini' ? reviewThinking(rd.model) : null, log: { uri, kind: 'review', n: items.length } });
    if (!text || /^\s*NONE\s*$/i.test(text)) return fixes;
    const byNum = new Map(items.map(([num, src, ko]) => [num, { src, ko }]));
    parseAi(text).forEach((v, num) => {
      const it = byNum.get(num);
      if (!it || /^SRC\s*:/i.test(v)) return; // Copied the source line as is
      const ko = cleanOut(v.replace(/^(?:KO|EN|TR)\s*:\s*/i, ''), it.src);
      if (!ko || ko === it.ko || ko.toLowerCase() === it.src.toLowerCase()) return;
      // Results that lost the translation language are discarded
      if (KO() ? (HANGUL.test(it.ko) && !HANGUL.test(ko)) : LI().script === 'ja' ? (KANA.test(it.ko) && !KANA.test(ko)) : NONLATIN.test(ko)) return;
      if (leftover(ko, it.src)) return; // A fix that is still English is discarded
      fixes.set(it.src, { from: it.ko, to: ko });
    });
    return fixes;
  }
  // Applies fixed lines to the store and screen; a line whose translation changed during review is left alone
  async function applyFixes(uri, fixes) {
    if (!fixes.size) return 0;
    const rec = await dbGet(uri);
    if (!rec || !Array.isArray(rec.pairs)) return 0;
    let n = 0;
    const locked = editsOf(rec); // Lines the user fixed by hand are not fixed again by the AI
    const log = fixesOf(rec); // Review record: if a line is fixed again, keeps the translation from before the first review
    rec.pairs = rec.pairs.map(p => {
      const k = p && norm(p[0]);
      const f = p && fixes.get(k);
      if (f && !locked.has(k) && p[1] === f.from) {
        n++;
        const prev = log.get(k);
        const from = prev ? prev.from : f.from;
        if (from === f.to) log.delete(k); else log.set(k, { from, to: f.to });
        return [p[0], f.to];
      }
      return p;
    });
    if (!n) return 0;
    putFixes(rec, log);
    rec.refined = Date.now();
    await dbPut(rec);
    if (uri === curUri && mapUri === uri) {
      fixes.forEach((f, src) => { if (!locked.has(src) && curMap.get(src) === f.from) curMap.set(src, f.to); });
      queueRender();
    }
    return n;
  }
  // Clearing clutter already in saved translations: removes "old → new", parenthesised explanations and trailing English explanations without internet or AI. Hand-fixed lines are left alone.
  // Lines that still aren't a translation afterwards are left for review mode to re-translate
  async function repairRec(rec) {
    if (!rec || !Array.isArray(rec.pairs)) return rec;
    const locked = editsOf(rec), log = fixesOf(rec);
    let n = 0;
    const next = rec.pairs.map(p => {
      if (!Array.isArray(p) || !p[0] || !p[1] || typeof p[1] !== 'string') return p;
      const k = norm(p[0]);
      // Fixes only translations with clutter, or cross-line quotes that leave an unpaired quote
      const quoteFix = loneQuotes(p[0]).length > 0 && loneQuotes(p[1]).length > 0;
      if (locked.has(k) || (stripExtras(p[1], p[0]) === p[1].trim() && !quoteFix)) return p;
      const ko = cleanOut(p[1], p[0]);
      if (!ko || ko === p[1] || untranslated(ko, p[0])) return p;
      n++;
      const f = log.get(k);
      if (f) {
        const from = stripExtras(f.from, p[0]) !== f.from.trim() ? (cleanOut(f.from, p[0]) || f.from) : f.from;
        if (from === ko) log.delete(k); else log.set(k, { from, to: ko });
      }
      return [p[0], ko];
    });
    if (!n) return rec;
    rec.pairs = next;
    putFixes(rec, log);
    await dbPut(rec);
    return rec;
  }
  // Scans all saved songs once per language, so clean translations also show in the saved lyrics list
  let repairedLang = '';
  async function repairAll() {
    const arr = await dbAll();
    for (const rec of arr) {
      try {
        const before = rec.pairs;
        await repairRec(rec);
        if (rec.pairs !== before && rec.uri === curUri && mapUri === curUri) { // If it is the song being heard, reflect it on screen at once
          rec.pairs.forEach(p => { if (p && p[0] && p[1] && curMap.has(norm(p[0]))) curMap.set(norm(p[0]), p[1]); });
          queueRender();
        }
      } catch (e) {}
    }
  }
  // Lines left in English: finds translation spots that still hold English in saved translations; hand-fixed lines are left alone
  function leftoverPairs(rec) {
    if (!rec || !Array.isArray(rec.pairs)) return [];
    const locked = editsOf(rec);
    return rec.pairs.filter(p => Array.isArray(p) && p[0] && p[1] && !locked.has(norm(p[0])) && needsTranslate(p[0]) && leftover(p[1], p[0]));
  }
  // Re-translates such lines: review AI → next AI → Google, switching engines until fixed. A new translation that still has English is not used. Returns { fixed, left }
  async function fixLeftovers(uri, rec, meta, id) {
    const bad = leftoverPairs(rec);
    if (!bad.length) return { fixed: 0, left: 0 };
    const old = new Map(bad.map(p => [norm(p[0]), p[1]]));
    const all = rec.pairs.map(p => norm(p[0]));
    const order = [id, ...usableEngines().filter(k => k !== id && !(cool[k] && cool[k].until > Date.now()))].filter(Boolean);
    const fixes = new Map();
    let todo = Array.from(old.keys());
    for (const eng of order) {
      if (!todo.length) break;
      try {
        const out = await engineFn(eng)(todo, all, null, meta, uri, leftNote());
        out.forEach((ko, src) => { if (old.has(src) && ko && ko !== old.get(src) && !leftover(ko, src)) fixes.set(src, { from: old.get(src), to: ko }); });
      } catch (e) { /* If this engine fails, go to the next */ }
      todo = todo.filter(k => !fixes.has(k));
    }
    const fixed = await applyFixes(uri, fixes);
    return { fixed, left: Math.max(0, old.size - fixes.size) };
  }
  // Review: first re-translates lines left in English, then reviews the whole song; with onlyLeft, only the former
  const reviewing = new Set();
  function refineAfter(uri, rec, meta, doneMsg, id, onlyLeft) {
    const g = gen.get(uri);
    const say = (t, e) => { if (trackUri() === uri && !runs.has(uri)) setStatus(t, e); };
    const head = doneMsg ? doneMsg + ' · ' : '';
    if (reviewing.has(uri)) return Promise.resolve();
    reviewing.add(uri);
    say(head + 'Reviewing…', false);
    return (async () => {
      const lf = await fixLeftovers(uri, rec, meta, id);
      if (gen.get(uri) !== g) return;
      let n = 0;
      if (!onlyLeft) {
        const cur = lf.fixed ? ((await dbGet(uri)) || rec) : rec;
        const fixes = await reviewSong(uri, cur.pairs, meta, id);
        if (gen.get(uri) !== g) return;
        n = await applyFixes(uri, fixes);
        if (gen.get(uri) !== g) return;
      }
      const total = n + lf.fixed;
      say(head + (total ? `Review fixed ${total} ${pl(total, 'line', 'lines')}` : 'Review: nothing to fix') + (lf.left ? ` · Couldn’t fix ${lf.left} ${pl(lf.left, 'line', 'lines')} still left as in the original` : ''), false);
    })()
      .catch(e => {
        if (gen.get(uri) !== g) return;
        say(`${head}Review failed (${(e && e.message) || e})`, false);
      })
      .finally(() => { reviewing.delete(uri); });
  }
  // Turning review mode on applies to the song being heard (if translating, reviews after it finishes)
  async function reviewNow() {
    const uri = trackUri();
    if (!uri || !enabled || runs.has(uri)) return;
    const id = refineEngine();
    if (!id) return setStatus('No AI engine available for review', true);
    const rec = await dbGet(uri);
    if (!rec || !Array.isArray(rec.pairs) || !rec.pairs.length || trackUri() !== uri || runs.has(uri)) return;
    let meta;
    try { meta = await prepMeta(uri, rec.pairs.map(p => p[0])); } catch (e) { meta = songMeta(); }
    refineAfter(uri, rec, meta, '', id);
  }
  // Loading a saved song with review mode on fixes only the lines left in English (once per song)
  const leftSeen = new Set();
  function autoFixLeft(uri, rec) {
    if (!S.review || leftSeen.has(uri) || runs.has(uri) || reviewing.has(uri) || !leftoverPairs(rec).length) return;
    const id = refineEngine();
    if (!id) return;
    leftSeen.add(uri);
    (async () => {
      let meta;
      try { meta = await prepMeta(uri, rec.pairs.map(p => p[0])); } catch (e) { meta = songMeta(); }
      if (trackUri() !== uri || runs.has(uri)) { leftSeen.delete(uri); return; }
      refineAfter(uri, rec, meta, '', id, true);
    })();
  }

  // Re-translate one line (saved lyrics window): sends the whole lyrics and the other lines' current translations to match tone and words.
  // Returns the result without saving; saved only after preview and "Apply"
  async function translateLine(uri, src, engId, style) {
    if (engId === 'google' || engId === 'deepl') {
      if (engId === 'deepl' && !engineReady('deepl')) throw notReady('deepl');
      const m = await (engId === 'deepl' ? engDeepL : engGoogle)([src], [src], () => {});
      const ko = m.get(src);
      if (!ko) throw mkErr('No translation came back', { short: 'Empty response' });
      return ko;
    }
    if (!customDef(engId)) throw mkErr('This engine no longer exists', { fatal: true, short: 'No engine' });
    if (!engineReady(engId)) throw notReady(engId);
    const rec = await dbGet(uri);
    const pairs = rec && Array.isArray(rec.pairs) ? rec.pairs.filter(p => Array.isArray(p) && p[0]) : [];
    const { lines, numOf } = songNumbering(uri, [src], pairs.map(p => norm(p[0])));
    const seen = new Set(), done = [];
    pairs.forEach(p => {
      const k = norm(p[0]), n = numOf.get(k);
      if (k !== src && n && p[1] && !seen.has(n)) { seen.add(n); done.push([n, p[1]]); }
    });
    done.sort((a, b) => a[0] - b[0]);
    try { await fetchCredits(uri); } catch (e) { /* Ignore */ }
    const nm = creditNames(uri, (rec && rec.artist) ? String(rec.artist).split(/,\s*/) : []);
    const meta = { title: (rec && rec.title) || '', artist: (rec && rec.artist) || '', names: nm, glossary: KO() ? withPartNames(glossaryFor(nm), pairs.map(p => p[0])) : [] };
    const { system, user } = buildPromptA([src], lines, numOf, done.slice(0, 300), meta, style);
    const text = await callFor(engId)(system, user, null, { temperature: tempOf(engId), log: { uri, kind: 'line', n: 1 } });
    const v = parseAi(text).get(numOf.get(src));
    const ko = v != null ? cleanOut(v, src) : '';
    if (!ko) throw mkErr('No translation came back', { short: 'Empty response' });
    return ko;
  }

  // Engine: Google Translate.
  // The keyless web address (not the official API, so it can be blocked or changed anytime). Joins several lines with line breaks and splits the response back into lines
  const GTX = 'https://translate.googleapis.com/translate_a/single';
  const GTX_WAIT = [0, 500, 1500]; // Pause before each attempt (first at once, two more on failure)
  const gtxRetryable = e => !!e && (e.retry === true || ['AbortError', 'TypeError', 'SyntaxError'].includes(e.name));
  async function gtxOnce(text) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(GTX, {
        method: 'POST',
        body: 'client=gtx&sl=auto&tl=' + LI().gtl + '&dt=t&q=' + encodeURIComponent(text),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        signal: ctl.signal
      });
      noteUse('google', { req: 1, fail: res.ok ? 0 : 1 });
      if (!res.ok) throw mkErr(`Google HTTP ${res.status}`, { retry: res.status === 408 || res.status === 429 || res.status >= 500 });
      const data = await res.json();
      // Response shape: [[["translation piece", "source piece", …], …], …]; joining the first cell's pieces gives the whole translation
      if (!Array.isArray(data) || !Array.isArray(data[0])) throw mkErr('Unexpected Google response format', {});
      let s = '';
      for (const seg of data[0]) if (Array.isArray(seg) && typeof seg[0] === 'string') s += seg[0];
      return s.replace(/\r/g, '');
    } finally { clearTimeout(timer); }
  }
  async function gtxText(text) {
    let last = null;
    for (const wait of GTX_WAIT) {
      if (wait) await delay(wait);
      try { return await gtxOnce(text); } catch (e) { last = e; if (!gtxRetryable(e)) break; }
    }
    throw last || mkErr('Google request failed', {});
  }
  // Groups lines into requests: up to maxLines lines and maxChars characters (a longer line goes alone)
  function packLines(lines, maxLines, maxChars) {
    const out = [];
    let cur = [], size = 0;
    for (const l of lines) {
      if (cur.length && (cur.length >= maxLines || size + l.length + 1 > maxChars)) { out.push(cur); cur = []; size = 0; }
      cur.push(l);
      size += l.length + 1;
    }
    if (cur.length) out.push(cur);
    return out;
  }
  // Splits the translation back into the original line count, ignoring trailing empty lines; null if the count differs
  function splitBack(text, want) {
    const rows = String(text).split('\n');
    while (rows.length > want && rows[rows.length - 1].trim() === '') rows.pop();
    return rows.length === want ? rows : null;
  }
  // Translates several lines and returns the same number. If the translator merges or splits lines,
  // resends 4 at a time, and a group that is still off goes one line at a time (in order so requests don't pile up)
  async function gtxLines(lines, small) {
    if (!lines.length) return [];
    const text = await gtxText(lines.join('\n'));
    if (lines.length === 1) return [text.replace(/\n+/g, ' ').trim()];
    const rows = splitBack(text, lines.length);
    if (rows) return rows;
    const step = small ? 1 : 4, out = [];
    for (let i = 0; i < lines.length; i += step) out.push(...await gtxLines(lines.slice(i, i + step), true));
    return out;
  }
  // Builds Google Translate chunks.
  // A line whose parts are joined by " / " sends each part separately and rejoins them with " / " (so the translator doesn't drop or move it).
  // For Hangul-mixed parts only the foreign chunk is sent; the Hangul is kept and joined to the translated chunk.
  // The same chunk is sent once. job.voices: per part [{ keep: text } | { i: chunk number }]
  function expandJobs(todo) {
    const idx = new Map(), items = [];
    const ref = t => { if (!idx.has(t)) { idx.set(t, items.length); items.push(t); } return { i: idx.get(t) }; };
    const jobs = todo.map(src => {
      const voices = src.split(' / ').map(part => {
        if (!part.trim()) return [{ keep: part }];
        const segs = splitSegs(part);
        return segs ? segs.map(sg => Object.assign(sg.f ? ref(sg.t) : { keep: sg.t }, { gap: sg.gap })) : [ref(part)];
      });
      return { src, voices, done: false };
    });
    return { items, jobs, idx };
  }
  // Assembles one line's translation; null until every chunk has arrived
  function stitch(job, res) {
    const out = [];
    for (let v = 0; v < job.voices.length; v++) {
      const segs = job.voices[v];
      let line = '';
      for (let k = 0; k < segs.length; k++) {
        const sg = segs[k];
        // Between pieces: a space only where the source had one ("Baby야" → "자기야")
        const gap = k ? (sg.gap === undefined ? ' ' : sg.gap) : '';
        if ('keep' in sg) { line += gap + sg.keep; continue; }
        const ko = res.get(sg.i);
        if (ko == null) return null;
        // A period at a chunk end is kept only at the very end of the line
        const last = k === segs.length - 1 && v === job.voices.length - 1;
        line += gap + (last ? ko : ko.replace(/[.。]+$/, ''));
      }
      out.push(line);
    }
    return out.join(' / ');
  }
  // Emits the lines completed by each arriving piece
  function flushJobs(jobs, res, out, onPartial) {
    jobs.forEach(job => {
      if (job.done) return;
      const joined = stitch(job, res);
      if (joined == null) return;
      job.done = true;
      const ko = cleanOut(joined, job.src);
      if (ko && !untranslated(ko, job.src)) { out.set(job.src, ko); if (onPartial) onPartial(job.src, ko); } // A result identical to the source or only English is not counted as a translation
    });
  }
  async function engGoogle(todo, all, onPartial) {
    const out = new Map(), res = new Map();
    let err = null;
    const { items, jobs, idx } = expandJobs(todo);
    const send = async list => {
      const chunks = [...packLines(list.slice(0, 16), 16, 4000), ...packLines(list.slice(16), 40, 4000)];
      await pool(chunks, 3, async chunk => {
        try {
          const arr = await gtxLines(chunk);
          chunk.forEach((item, k) => res.set(idx.get(item), arr[k] || item));
          flushJobs(jobs, res, out, onPartial);
        } catch (e) { err = e; }
      });
    };
    await send(items);
    // Missing-line retry: resends once only the chunks that failed without an answer (only when some were received; none means a connection problem)
    if (res.size) {
      const pend = items.filter(it => !res.has(idx.get(it)));
      if (pend.length) { err = null; setStatus(`Retranslating ${pend.length} missing ${pl(pend.length, 'chunk', 'chunks')}…`, false); await send(pend); }
    }
    if (!out.size && err) throw err;
    return out;
  }

  // Engine: DeepL.
  // Translation-only, needs a key (no styles, no review). DeepL's servers refuse requests straight from a page (CORS), so every request goes through a relay: the Spicetify public relay by default or the user's own address.
  // Safety:
  // - Off until the user agrees to the relay notice (S.deepl.ok) and enters a key; nothing is sent before
  // - The relay is asked only for the two DeepL addresses below; only lyric lines are sent (no title, artist or song info)
  // - The key lives with the other keys (not in backups) and is hidden from error texts and the failure log; a backup can't change the agreement or relay address
  const DEEPL_HOSTS = { free: 'api-free.deepl.com', pro: 'api.deepl.com' };
  const DEEPL_RELAY = 'https://cors-proxy.spicetify.app/';
  const DEEPL_MAX_TEXTS = 50; // DeepL accepts up to 50 texts per request
  const DEEPL_TIMEOUT = 35000;
  const DEEPL_WAIT = [0, 600, 1800]; // Pause before each attempt (first at once, two more on connection failure)
  const deeplUrl = (host, relay) => { const target = `https://${host}/v2/translate`; return relay ? relay.replace('{url}', target) : DEEPL_RELAY + target; };
  async function deeplOnce(list, key, host, relay, target) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), DEEPL_TIMEOUT);
    try {
      let res;
      try {
        res = await fetch(deeplUrl(host, relay), {
          method: 'POST', credentials: 'omit', signal: ctl.signal,
          headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: list, target_lang: target || LI().dl, preserve_formatting: true })
        });
      } catch (e) {
        if (e && e.name === 'AbortError') throw mkErr('DeepL did not answer in time', { retry: true, short: 'No response' });
        throw mkErr(relay ? 'Can’t connect to DeepL through your relay address' : 'Can’t connect to DeepL through the Spicetify relay server', { retry: true, short: 'Connection failed' });
      }
      if (!res.ok) {
        const msg = await apiErrorText(res);
        if (res.status === 403 && /wrong endpoint/i.test(msg)) throw mkErr('This key belongs to the other DeepL address', { wrongEndpoint: true, fatal: true });
        if (res.status === 456) throw mkErr(`DeepL usage limit used up (456)${cutErr(msg)}`, { fatal: true, nextKey: true, short: 'Limit exceeded' });
        throw httpError(res.status, msg, {});
      }
      let data;
      try { data = await res.json(); } catch (e) { throw mkErr('Unexpected DeepL response', { short: 'Bad response' }); }
      const tr = data && data.translations;
      if (!Array.isArray(tr) || tr.length !== list.length || tr.some(x => !x || typeof x.text !== 'string')) throw mkErr('DeepL returned a different number of lines', { short: 'Bad response' });
      return tr.map(x => x.text.replace(/\s*\r?\n\s*/g, ' ').trim());
    } finally { clearTimeout(timer); }
  }
  // A key ending in :fx is a free key (free address first); the other address is tried once only when DeepL says the key belongs to it
  async function deeplCall(list, key, relay, target) {
    const hosts = key.endsWith(':fx') ? [DEEPL_HOSTS.free, DEEPL_HOSTS.pro] : [DEEPL_HOSTS.pro, DEEPL_HOSTS.free];
    let last = null;
    for (const wait of DEEPL_WAIT) {
      if (wait) await delay(wait);
      try {
        try { return await deeplOnce(list, key, hosts[0], relay, target); }
        catch (e) { if (!e.wrongEndpoint) throw e; return await deeplOnce(list, key, hosts[1], relay, target); }
      } catch (e) { last = e; if (!e.retry) break; }
    }
    throw last || mkErr('DeepL request failed', {});
  }
  // One request: tries keys in order (next key when one is rejected or out of limit) and counts the use
  async function deeplLines(list) {
    if (!engineReady('deepl')) throw notReady('deepl');
    const chars = list.reduce((n, t) => n + t.length, 0);
    let last = null;
    for (const key of keysOf('deepl')) {
      try {
        const out = await deeplCall(list, key, S.deepl.proxy);
        noteUse('deepl', { req: 1, tin: chars, key, st: 'ok' });
        return out;
      } catch (e) {
        last = e;
        noteUse('deepl', { req: 1, fail: 1, key, st: e.short === 'API key error' ? 'bad' : e.short === 'Limit exceeded' ? 'limit' : undefined });
        if (!e.nextKey) break;
      }
    }
    throw last || notReady('deepl');
  }
  async function engDeepL(todo, all, onPartial) {
    if (!engineReady('deepl')) throw notReady('deepl');
    const out = new Map(), res = new Map();
    let err = null, stop = false;
    const { items, jobs, idx } = expandJobs(todo);
    const send = async list => {
      await pool(packLines(list, DEEPL_MAX_TEXTS, 8000), 2, async chunk => {
        if (stop) return; // After a key / limit / connection problem the other chunks aren't sent
        try {
          const arr = await deeplLines(chunk);
          chunk.forEach((item, k) => res.set(idx.get(item), arr[k] || item));
          flushJobs(jobs, res, out, onPartial);
        } catch (e) { err = e; if (e && e.fatal) stop = true; }
      });
    };
    await send(items);
    if (res.size && !stop) {
      const pend = items.filter(it => !res.has(idx.get(it)));
      if (pend.length) { err = null; setStatus(`Retranslating ${pend.length} missing ${pl(pend.length, 'chunk', 'chunks')}…`, false); await send(pend); }
    }
    if (!out.size && err) throw err;
    return out;
  }

  // Hand-added engines.
  // AI engines (Gemini / Claude / OpenAI-compatible) translate with the same prompt and method (style, A·B). Keys come from keysOf(id) and are not exported.
  // All requests use fetch (CosmosAsync carries Spotify login info, so it isn't used for external addresses)
  const mkErr = (text, extra) => Object.assign(new Error(text), extra);
  const cutErr = msg => (msg ? ' — ' + (msg.length > 140 ? msg.slice(0, 140) + '…' : msg) : '');
  // Some AIs write <think>…</think> before the answer; that isn't translation and is discarded
  const stripThink = t => (t.indexOf('<think') < 0 ? t : t.replace(/<think(?:ing)?>[\s\S]*?(?:<\/think(?:ing)?>|$)/gi, '').replace(/^\s+/, ''));

  // HTTP error of a hand-added engine. Key, address and model problems repeat on resend, so they are fatal
  function httpError(code, msg, o) {
    o = o || {};
    const more = cutErr(msg);
    if (code === 401) return mkErr(`The API key is not valid (401)${more}`, { fatal: true, nextKey: true, short: 'API key error' });
    if (code === 403) {
      if (/location|region|country/i.test(msg)) return mkErr(`Not available in this region (403)${more}`, { fatal: true, short: 'Unsupported region' });
      if (/not been used|disabled|not enabled|SERVICE_DISABLED/i.test(msg)) return mkErr(`The translation API is turned off for this key’s project (403)${more}`, { fatal: true, short: 'API needs to be enabled' });
      return mkErr(`This API key can’t be used (403)${more}`, { fatal: true, nextKey: true, short: 'API key error' });
    }
    if (code === 402) return mkErr(`Usage limit used up, or billing is required (${code})${more}`, { fatal: true, nextKey: true, short: 'Limit exceeded' });
    if (code === 429) return mkErr(`Usage limit exceeded (429). Try again in a moment or add another key${more}`, { fatal: true, noRetry: true, nextKey: true, short: 'Limit exceeded', retryMs: o.retryMs || 0 });
    if (code === 404) {
      if (o.ai && /model/i.test(msg)) return mkErr(`Model not found${o.model ? ' (' + o.model + ')' : ''}. Check the model name${more}`, { fatal: true, short: 'Model not found' });
      return mkErr(`Address not found (404). Check the address again${more}`, { fatal: true, short: 'Address not found' });
    }
    if (code === 413) return mkErr('The request is too large (413)', { fatal: true, short: 'Request error' });
    if (code === 400 || code === 422) {
      const e = mkErr(`Request error (${code})${more}`, { fatal: true, short: 'Request error' });
      // If the model rejects the setting, drop it and resend at once (aiStream)
      if (/temperature/i.test(msg)) e.hint = { drop: 'temperature' };
      else if (/max_tokens/i.test(msg)) e.hint = { maxTokens: 4096 };
      return e;
    }
    if (code === 503 || code === 529) return mkErr(`The server is busy (${code}). Please try again in a moment`, { short: 'Server busy' });
    if (code >= 500) return mkErr(`Server error (${code})${more}`, { short: 'Server error' });
    return mkErr(`HTTP ${code}${more}`, { short: 'Server error' });
  }
  // When fetch itself fails (no connection, blocked by the browser); names the usual cause per engine kind
  function netError(d, e) {
    if (!(e && /fetch|network|load failed|refused|connection/i.test(e.message || ''))) return e;
    let text = 'Can’t connect. Check your internet connection or the address';
    if (d && isLocalBase(defBase(d))) {
      text = 'Can’t connect to the server on this computer. Check that the server is running and that browser access (CORS) is allowed';
    }
    return mkErr(text, { short: 'Connection failed' });
  }
  function aiFinish(finish, lengthValue) {
    if (finish === lengthValue) throw mkErr('The response was too long and got cut off', { noRetry: true, short: 'Response cut off' });
    if (finish === 'content_filter' || finish === 'refusal') throw mkErr('Blocked by the safety filter', { noRetry: true, short: 'Safety filter' });
  }
  // Fixes the request as the error hints; true if fixed (so it doesn't repeat; false if already removed)
  function applyHint(h, body) {
    if (!h) return false;
    if (h.drop && h.drop in body) { delete body[h.drop]; return true; }
    if (h.maxTokens && body.max_tokens > h.maxTokens) { body.max_tokens = h.maxTokens; return true; }
    return false;
  }

  // Common streaming AI request (OpenAI-compatible / Claude): stall watch, error conversion, one retry.
  // o: { url, headers, body, onText, httpErr(code,msg), netErr(e), event(name, JSON, state, push), whole(JSON, state, push), end(state) }
  // Remaining quota from response headers (OpenAI-compatible, Groq, Claude); null if the browser hides headers or the service doesn't send them
  function rlFrom(res) {
    try {
      const g = n => { const v = res && res.headers && res.headers.get ? res.headers.get(n) : null; const x = v == null || v === '' ? NaN : Number(v); return isFinite(x) ? x : NaN; };
      const sets = [['x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests', 'req'], ['anthropic-ratelimit-requests-limit', 'anthropic-ratelimit-requests-remaining', 'req'],
        ['x-ratelimit-limit-tokens', 'x-ratelimit-remaining-tokens', 'tok'], ['anthropic-ratelimit-tokens-limit', 'anthropic-ratelimit-tokens-remaining', 'tok']];
      for (const [l, r, w] of sets) {
        const lim = g(l), rem = g(r);
        if (lim > 0 && rem >= 0 && rem <= lim) return { lim, rem, w, at: Date.now() };
      }
    } catch (e) {}
    return null;
  }
  async function aiStream(o) {
    const body = Object.assign({}, o.body);
    let lastErr;
    for (let attempt = 0; attempt < 2;) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      let idle = 0;
      const arm = () => { clearTimeout(idle); if (ctl) idle = setTimeout(() => ctl.abort(), AI_IDLE_MS); };
      try {
        arm();
        if (o.meter) o.meter.req++;
        const res = await fetch(o.url, { method: 'POST', headers: o.headers, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
        if (o.meter) { const rl = rlFrom(res); if (rl) o.meter.rl = rl; }
        if (!res.ok) { const tx = await apiErrorText(res); throw o.httpErr(res.status, tx, res.retryMs); }
        const st = { full: '', finish: '' };
        const push = t => { if (t) { st.full += t; if (o.onText) o.onText(stripThink(st.full), false); } };
        const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
        if (/json/i.test(ct) && !/event-stream/i.test(ct)) o.whole(await res.json(), st, push); // Servers that can't stream send it whole
        else {
          await readSSE(res, arm, (name, data) => {
            if (data === '[DONE]') return;
            let j; try { j = JSON.parse(data); } catch (e) { return; }
            if (j && typeof j === 'object') o.event(name, j, st, push);
          });
        }
        o.end(st);
        if (o.meter && st.tin != null) { o.meter.tin = st.tin; o.meter.tout = st.tout || 0; o.meter.real = true; }
        const text = stripThink(st.full);
        if (o.onText) o.onText(text, true);
        return text;
      } catch (e0) {
        let e = e0;
        if (e && e.name === 'AbortError') e = mkErr(`No response (${AI_IDLE_MS / 1000} s). Please try again in a moment`, { noRetry: true, short: 'No response' });
        else if (e && e.name === 'TypeError') e = o.netErr(e);
        else if (e && e.name === 'SyntaxError') e = mkErr('Unexpected server response format', { short: 'Server error' });
        lastErr = e;
        if (e && applyHint(e.hint, body)) continue; // Drops the setting the model rejects and resends at once
        if (!e || e.fatal || e.noRetry || attempt >= 1) break;
        attempt++;
        await delay(800);
      } finally { clearTimeout(idle); }
    }
    throw lastErr;
  }

  // Takes usage if the server reports it (OpenRouter, DeepSeek etc. in the last chunk, Groq inside x_groq; some don't send it)
  function oaUsage(j, st) {
    const u = j.usage || (j.x_groq && j.x_groq.usage);
    if (u && typeof u === 'object' && (u.prompt_tokens != null || u.completion_tokens != null)) { st.tin = u.prompt_tokens || 0; st.tout = u.completion_tokens || 0; }
  }
  // OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, Ollama…)
  function openaiCall(d, key, system, user, onText, opt) {
    const temp = opt && 'temperature' in opt ? opt.temperature : 0.4;
    const body = { model: d.model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
    if (temp != null && !/^(o\d|gpt-5)/i.test(d.model)) body.temperature = temp; // Reasoning models can't change temperature
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const fail = (code, msg, retryMs) => httpError(code, msg, { ai: true, model: d.model, retryMs });
    const inBody = j => { // Error inside the response (OpenRouter sends it even mid-stream)
      if (j.error) throw fail(Number(j.error.code) >= 400 ? Number(j.error.code) : 500, String(j.error.message || ''));
    };
    return aiStream({
      url: defBase(d) + '/chat/completions', headers, body, onText, meter: opt && opt.meter,
      httpErr: fail, netErr: e => netError(d, e),
      event(name, j, st, push) {
        inBody(j);
        oaUsage(j, st);
        const ch = j.choices && j.choices[0];
        if (!ch) return;
        const t = ch.delta && ch.delta.content;
        if (typeof t === 'string') push(t);
        if (ch.finish_reason) st.finish = ch.finish_reason;
      },
      whole(j, st, push) {
        inBody(j);
        oaUsage(j, st);
        const ch = j.choices && j.choices[0];
        push(ch && ch.message && typeof ch.message.content === 'string' ? ch.message.content : '');
        st.finish = (ch && ch.finish_reason) || '';
      },
      end(st) { aiFinish(st.finish, 'length'); }
    });
  }

  // Claude (Anthropic)
  const anthBase = d => defBase(d).replace(/\/v1$/, '');
  const ANTH_ERR = { authentication_error: 401, permission_error: 403, not_found_error: 404, invalid_request_error: 400, rate_limit_error: 429, overloaded_error: 529, api_error: 500 };
  function anthropicCall(d, key, system, user, onText, opt) {
    const temp = opt && 'temperature' in opt ? opt.temperature : 0.4;
    const body = { model: d.model, max_tokens: 8192, stream: true, system, messages: [{ role: 'user', content: user }] };
    if (temp != null) body.temperature = temp;
    const headers = { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    const fail = (code, msg, retryMs) => httpError(code, msg, { ai: true, model: d.model, retryMs });
    const inBody = (name, j) => {
      if (j.type === 'error' || name === 'error') {
        const er = j.error || {};
        throw fail(ANTH_ERR[er.type] || 500, String(er.message || ''));
      }
    };
    return aiStream({
      url: anthBase(d) + '/v1/messages', headers, body, onText, meter: opt && opt.meter,
      httpErr: fail, netErr: e => netError(d, e),
      event(name, j, st, push) {
        inBody(name, j);
        if (j.type === 'message_start' && j.message && j.message.usage) { const u = j.message.usage; st.tin = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0); st.tout = u.output_tokens || 0; }
        else if (j.type === 'message_delta' && j.usage && j.usage.output_tokens != null) { st.tout = j.usage.output_tokens; if (st.tin == null) st.tin = 0; }
        if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') push(j.delta.text);
        else if (j.type === 'message_delta' && j.delta && j.delta.stop_reason) st.finish = j.delta.stop_reason;
      },
      whole(j, st, push) {
        inBody('', j);
        if (j.usage) { st.tin = j.usage.input_tokens || 0; st.tout = j.usage.output_tokens || 0; }
        (Array.isArray(j.content) ? j.content : []).forEach(c => { if (c && c.type === 'text') push(c.text); });
        st.finish = j.stop_reason || '';
      },
      end(st) { aiFinish(st.finish, 'max_tokens'); }
    });
  }

  // Usable model names (the settings "Load list")
  const OPENAI_NOT_CHAT = /(embed|whisper|tts|dall-e|moderation|davinci|babbage|transcribe|realtime|audio|image|sora|search|computer-use|codex|rerank|guard)/i;
  async function getJson(d, url, headers) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(url, { headers, signal: ctl.signal });
      if (!res.ok) throw httpError(res.status, await apiErrorText(res), { ai: true });
      return await res.json();
    } catch (e) {
      if (e && e.name === 'AbortError') throw mkErr('No response (15 s)', { short: 'No response' });
      if (e && e.name === 'TypeError') throw netError(d, e);
      if (e && e.name === 'SyntaxError') throw mkErr('Unexpected server response format', { short: 'Server error' });
      throw e;
    } finally { clearTimeout(to); }
  }
  async function fetchCustomModels(d, key) {
    let arr;
    if (d.type === 'anthropic') {
      const j = await getJson(d, anthBase(d) + '/v1/models?limit=100', { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
      arr = (j && j.data) || [];
    } else {
      const j = await getJson(d, defBase(d) + '/models', key ? { Authorization: 'Bearer ' + key } : {});
      arr = Array.isArray(j) ? j : (j && (j.data || j.models)) || [];
    }
    const seen = new Set();
    return arr
      .map(m => (typeof m === 'string' ? { id: m, created: 0 } : m && typeof (m.id || m.name) === 'string' ? { id: m.id || m.name, created: Number(m.created) || 0 } : null))
      .filter(m => m && m.id && !seen.has(m.id) && (seen.add(m.id), d.type === 'anthropic' || !OPENAI_NOT_CHAT.test(m.id)))
      .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))
      .map(m => m.id).slice(0, 300);
  }

  // engine id → AI call (system, user, onText, opt) => Promise<text>.
  // Translation log (its own window): one entry per run with version, style, model, tokens, requests and failures. Kept in this browser (last 50), never in backups, no API keys (errors go through redactKeys)
  const RUNLOG_KEY = 'spicy_ko2_runlog', RUNLOG_MAX = 50;
  let runLog = []; // newest first
  try { const j = JSON.parse(localStorage.getItem(RUNLOG_KEY) || '[]'); if (Array.isArray(j)) runLog = j.filter(e => e && e.id && Array.isArray(e.reqs)).slice(0, RUNLOG_MAX); } catch (e) {}
  // Until 1.35 each request also kept the AI's whole answer: taken out of the stored log
  const oldRaw = runLog.flatMap(e => e.reqs).filter(q => q && 'raw' in q);
  oldRaw.forEach(q => { delete q.raw; });
  let runLogT = 0, logSeq = 0;
  function saveRunLog() {
    clearTimeout(runLogT);
    runLogT = setTimeout(() => {
      runLog.forEach((e, i) => { if (i >= 20 && e.lines) delete e.lines; }); // Only the newest 20 keep the whole-song snapshot (storage limit)
      try { localStorage.setItem(RUNLOG_KEY, JSON.stringify(runLog)); }
      catch (e) { try { runLog.length = Math.min(runLog.length, 10); localStorage.setItem(RUNLOG_KEY, JSON.stringify(runLog)); } catch (e2) {} } // Storage full: older entries go first
    }, 400);
  }
  if (oldRaw.length) saveRunLog();
  const liveRun = new Map(); // song address → entry of the run in progress
  function newLogEntry(uri, kind) {
    const it = uri === trackUri() ? Spicetify.Player?.data?.item : null;
    const e = { id: Date.now().toString(36) + (++logSeq), time: Date.now(), kind, uri, title: (it && it.name) || '', artist: (it && it.artists?.[0]?.name) || '', ver: VERSION, style: S.style, lang: LI().name, reqs: [], errs: [], failed: null, changed: null, todo: 0, done: 0, nfail: 0, status: 'running' };
    runLog.unshift(e);
    if (runLog.length > RUNLOG_MAX) runLog.length = RUNLOG_MAX;
    return e;
  }
  // One AI request, called from callDef. Tokens are the server's numbers when reported, else estimated from the text (est)
  function logReq(info, d, id, r) {
    if (!info || !info.uri) return;
    let e = info.kind === 'translate' ? liveRun.get(info.uri) : null;
    if (!e) { // Review and single-line requests join the latest run of the same song (up to 20 minutes old), else get their own entry
      e = runLog.find(x => x.uri === info.uri && x.kind === 'translate' && Date.now() - x.time < 20 * 60000);
      if (!e) e = newLogEntry(info.uri, info.kind);
    }
    e.reqs.push({ kind: info.kind, round: info.round || 0, n: info.n || 0, model: d.model || '', engine: id, ms: r.ms, att: r.att, tin: r.tin, tout: r.tout, est: r.est ? 1 : 0, ok: r.ok ? 1 : 0, err: r.err || '', t: Date.now() });
    if (e.reqs.length > 40) e.reqs.shift();
    saveRunLog();
  }
  function callFor(id) {
    const d = customDef(id);
    if (!d) throw mkErr('Not an AI engine', { fatal: true });
    return (sys, u, t, o) => callDef(d, keysOf(id), id, sys, u, t, o);
  }
  const tempOf = id => { const d = customDef(id); return d && d.type === 'gemini' ? tempFor(d.model) : 0.4; };
  // engine id → run function (todo, all, onPartial, meta, uri) => Promise<Map(source → translation)>
  function engineFn(id) {
    if (id === 'google') return engGoogle;
    if (id === 'deepl') return engDeepL;
    if (!customDef(id)) return async () => { throw mkErr('This engine no longer exists', { fatal: true, short: 'No engine' }); };
    // The context style decides meaning from context, so it sends the whole song
    return (...a) => (isContext() ? engAiBetter : engAiPlain)(id, ...a);
  }

  // State
  let enabled = false; // Always starts off
  // Press-only mode (S.start 'press'): on only for the pressed song; another song turns it off again.
  // A song with a saved translation shows it at once when S.savedShow is 'auto' (store read only, no request)
  let pressedUri = '', autoChecked = '';
  const pressOnly = () => S.start !== 'always';
  const savedAuto = () => S.savedShow !== 'press';
  const mayTranslate = uri => !pressOnly() || pressedUri === uri; // New requests (translation, fixing untranslated lines) only for the pressed song
  const notifyUi = () => statusListeners.forEach(fn => { try { fn(); } catch (e) {} });
  let songOffUri = ''; // Song whose saved translation was just deleted: the button looks off for this song only (press = translate again); other songs translate as usual
  // Songs whose last try ended with nothing (failed, or held because another device plays). The button looks on only while a translation is shown or can come
  const failedSongs = new Set();
  const nothingFor = uri => !!uri && uri === curUri && !curMap.size && !runs.has(uri) && (failedSongs.has(uri) || !usableEngines().length);
  let curUri = '';
  let curMap = new Map(); // source (normalised) → translation (current song)
  let mapUri = ''; // Song that curMap belongs to
  const emptyLyr = () => ({ uri: '', lines: null, keys: [], keySet: new Set(), alias: new Map() });
  let lyr = emptyLyr(); // Lines from the whole-song lyrics Spicy stored (all, including lines not on screen)
  const domSeen = new Set(); // Lines seen on screen (fallback when the stored lyrics can't be read)
  let cacheMiss = 0;
  let fastUntil = 0; // Until this time, checks at short intervals so as not to miss when Spicy stores the lyrics
  const runs = new Map(); // uri → { t } (each song translates separately)
  const skip = new Set(); // Songs skipped for automatic translation (failure / right after cache deletion)
  const tried = new Map(); // uri → lines tried without result (not retried automatically)
  const cool = {}; // engine → { until, msg }; a failed engine rests for a while
  let kind = 'unknown'; // Song kind: 'foreign' (has lines to translate) | 'korean' (none) | 'unknown' (not known yet)
  let kindUri = '', kindFull = false; // Song the kind belongs to / whether it was judged from the stored whole-song lyrics
  let status = { text: 'Waiting', err: false };
  const statusListeners = new Set();

  function setStatus(text, err) {
    status = { text, err: !!err };
    statusListeners.forEach(fn => { try { fn(); } catch (e) {} });
  }
  const trackUri = () => Spicetify.Player?.data?.item?.uri || '';
  // Non-songs: Spotify DJ commentary (artist "DJ" / "DJ X"), ads, podcasts; nothing to translate and not saved.
  // The artist must be exactly the DJ's, so real artists like "DJ Snake" aren't caught
  function notSong() {
    const it = Spicetify.Player?.data?.item;
    if (!it) return false;
    const u = String(it.uri || '');
    if (/^spotify:(ad|episode|show|dj|interruption)\b/.test(u)) return true;
    const md = it.metadata || {};
    if (md.is_dj === 'true' || md.isDJ === 'true' || md['is_dj'] === true) return true;
    const a = String((it.artists && it.artists[0] && it.artists[0].name) || (md.artist_name || ''));
    return /^DJ( X)?$/i.test(a.trim());
  }

  // Document (main / PiP) helpers
  function docs() {
    const arr = [document];
    try {
      const w = window.documentPictureInPicture?.window;
      if (w && !w.closed && w.document) arr.push(w.document);
    } catch (e) {}
    return arr;
  }
  // Lines attached to the screen (Spicy's virtual list attaches only visible lines plus a margin)
  function mountedLines() {
    const res = [];
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .line:not(.musical-line)').forEach(el => res.push(el)));
    return res;
  }
  const isMine = n => {
    const e = n && n.nodeType === 1 ? n : n && n.parentElement;
    return !!(e && e.closest && e.closest('.sko-box,.sko-status,.sko-note,.sko-btn'));
  };
  // After a song change the previous lines stay until Spicy draws the new lyrics. To avoid translating them as the new song, the lyrics container on screen at the moment of change is remembered.
  // Spicy creates a new .SpicyLyricsScrollContainer on every apply and discards the old one, so new lines never match it (previous-song lines the virtual list attaches later are in the same container and are filtered out)
  const SCROLL_SEL = '.SpicyLyricsScrollContainer';
  const staleC = new WeakSet();
  function markStale() {
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage ' + SCROLL_SEL).forEach(c => staleC.add(c)));
  }
  const isStale = el => { const c = el.closest && el.closest(SCROLL_SEL); return !!(c && staleC.has(c)); };

  // Translate button icon: 文 + A drawn exactly like Spicy's Line() icons (Icons.ts): 24 box, stroke 2, round caps and joins, no fill. Spicy's own CSS sizes it on every screen (grouped controls 50%, separate buttons 40%, popup dock 42%, card 18px), so its weight always matches the buttons next to it
  const TR_BODY = '<path d="M2.25 5.2H16.65"/><path d="M9.45 2.6V5.2"/><path d="M14.05 5.8C12.85 9.6 8.85 15 3.85 18.6"/><path d="M6.05 8.4C7.25 11.4 10 14 13.2 16"/><path d="M13.75 21.4L17.75 11.9L21.75 21.4"/><path d="M15.5 18.08H20"/>';
  const trIcon = (attrs, sw) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" ' + (attrs || '') + ' role="presentation" aria-hidden="true">' + TR_BODY + '</svg>';
  // The on state in a toggle's white disc (48 box), as Spicy's KnockoutDisc: the glyph punched out at half the disc
  const trKnock = id => '<mask id="' + id + '" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48"><rect width="48" height="48" fill="#fff"/><g transform="translate(12 12)" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + TR_BODY + '</g></mask><circle cx="24" cy="24" r="24" fill="#fff" mask="url(#' + id + ')"/>';
  const ICON_SVG = trIcon();

  // The on state punches the icon shape out of the white circle so the lyrics background shows as the icon colour (CSS mask)
  const GLYPH = 'url("data:image/svg+xml,' + encodeURIComponent(ICON_SVG.replace(/currentColor/g, '#000')) + '")';


  // CSS
  const CSS = `
    /* Design tokens v2 (DESIGN.md). The settings panel and its menus use only these values. Named --ds-* so they never clash with other names */
    :root {
      --ds-bg: #121212; --ds-surface: #1f1f1f; --ds-raised: #282828; --ds-menu: #282828;
      --ds-field: #2a2a2a; --ds-field-hi: #333333;
      --ds-t1: #ffffff; --ds-t2: #b3b3b3;
      --ds-accent: #ffffff; --ds-accent-hi: #e6e6e6; --ds-on: #000000;
      --ds-red: #ff8f87; --ds-red-fill: #d3352f; --ds-orange: #ffb35c; --ds-yellow: #ffd76a; --ds-mint: #86e3c6;
      --ds-fs-xs: 11px; --ds-fs-sm: 12px; --ds-fs-md: 14px; --ds-fs-lg: 16px;
      --ds-r-sm: 4px; --ds-r-md: 8px; --ds-r-lg: 8px; --ds-r-pill: 999px;
      --ds-h-field: 40px; --ds-ease: cubic-bezier(.2,.8,.2,1);
    }
    /* The translation box is drawn like Spicy draws "not yet sung lines": the glyph fill is transparent and the shape is drawn only with text-shadow. So
       - the line's --BlurAmount (blur growing with distance from the active line) applies as is
       - the seen brightness stays constant when the line activates or its opacity changes on hover (line opacity x this box's alpha = constant --sko-E)
       - isolation keeps the line's background-clip:text gradient off the translation glyphs */
    @property --sko-a { syntax: '<number>'; inherits: false; initial-value: 0.5; }
    /* Stays 1. Until 1.26.0 the fade went through it; a custom property can't run on the compositor, so every frame restyled, laid out and repainted every box. The fades are on the opacity of the glyph layer (::after) now */
    @property --sko-k { syntax: '<number>'; inherits: false; initial-value: 1; }
    /* Gap unit: translation font size of the main lyric, in px so the same value reaches translation boxes and background lyrics. Background lyrics use it too, so the gap after them equals the gap after a main lyric */
    @property --sko-u { syntax: '<length>'; inherits: true; initial-value: 0px; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line {
      --sko-u: max(0.78rem, calc(var(--DefaultLyricsSize, 1em) * var(--sko-size, 0.58)));
    }
    /* Blur radius of this line: if Spicy's --BlurAmount is 0 (active line etc.) it stays 0, above 0 it is raised to at least --sko-bfloor.
       (calc(x * 1000) passes --sko-bfloor whenever x is even slightly above 0.) At the default level --sko-bfloor is 0 */
    #SpicyLyricsPage .LyricsContainer[data-sko-blur] .LyricsContent .line {
      --sko-bl: max(var(--BlurAmount, 0px), min(var(--sko-bfloor, 0px), calc(var(--BlurAmount, 0px) * 1000)));
    }
    /* Only when the blur level is raised (lyrics container's data-sko-blur): in the same rule as Spicy's glyph text-shadow, only the blur radius changes.
       Display values are set on the lyrics container, not html, so Spotify as a whole isn't recalculated when settings change */
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.NotSung,
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.NotSung .word,
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.NotSung .letter {
      text-shadow: 0 0 var(--sko-bl) rgba(var(--gradient-color), var(--gradient-color), var(--gradient-color), var(--gradient-alpha-end));
    }
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.Sung,
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.Sung .word,
    #SpicyLyricsPage.SpicyRenderer .LyricsContainer[data-sko-blur] .LyricsContent .line.Sung .letter {
      text-shadow: 0 0 var(--sko-bl) rgba(var(--gradient-color), var(--gradient-color), var(--gradient-color), var(--gradient-alpha));
    }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box {
      --sko-o: 1;
      /* Seen brightness (E) = glyph alpha x line opacity. Default = the brightness Spicy draws "not yet sung lines" in word-synced lyrics; line-synced / Static use the same value (the original differs per type, the translation is unified).
         --sko-Em is measured on word glyphs (exists only when the view has word-synced lines) */
      --sko-E: var(--sko-Em, calc(0.5 * var(--Vocal-NotSung-opacity, 0.51)));
      /* Divides by line opacity so the seen brightness becomes --sko-E. The brightness setting (--sko-bright) applies only to the line being sung (.line.Active); not-yet-sung and past lines stay default */
      --sko-a: min(1, calc(var(--sko-E) / var(--sko-o)));
      flex: 0 0 100%; width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box;
      /* Original and translation are one set: the gap below the translation (--sko-gb) is the gap between sets, and the original↔translation gap (--sko-gt) scales with it.
         The upper gap uses this translation's font size (em), the lower gap the main lyric's translation font size (--sko-u) */
      margin: calc(1em * var(--sko-gt, -0.005)) 0 calc(var(--sko-u, 1em) * var(--sko-gb, 0.7)) !important; padding: 0 !important;
      /* Size = --sko-size × the line's lyric font size (parent em); background lyrics are small, so their translation is too */
      font-size: max(0.78rem, calc(1em * var(--sko-size, 0.58))) !important;
      font-weight: 600 !important; line-height: 1.3 !important;
      white-space: pre-wrap; text-align: inherit; overflow-wrap: anywhere; /* A very long word without spaces breaks at the edge instead of running past the window */
      unicode-bidi: plaintext; /* Keeps Korean punctuation from being mirrored on right-to-left lines (Arabic etc.) */
      color: transparent !important; -webkit-text-fill-color: transparent !important;
      background: none !important; background-image: none !important;
      -webkit-background-clip: border-box !important; background-clip: border-box !important;
      text-shadow: 0 0 var(--sko-bl, var(--BlurAmount, 0px)) rgba(255, 255, 255, calc(var(--sko-a) * var(--sko-k))) !important;
      /* A sentence-synced line has background-clip: text, which would paint the translation glyphs inside with the line's white gradient.
         The box gets its own layer (transform, will-change) and stacking context (isolation) to avoid it */
      isolation: isolate !important; will-change: transform; transform: translateZ(0); backface-visibility: hidden;
      opacity: 1; filter: none; mix-blend-mode: normal;
      /* Some browsers still catch translation glyphs in the line's text clipping, so the glyphs in the line stay invisible (only taking space)
         and the same text is overlaid with an absolute ::after; out-of-flow text isn't clipped */
      visibility: hidden !important; position: relative;
      pointer-events: none;
      transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) !important; transform-origin: left top;
    }
    /* Static lyrics have no line state, so no line-opacity correction */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer[data-lyrics-type="Static"] .line > .sko-box { --sko-o: 1; }
    /* Line opacity differs per state, so the same value is read and the alpha is corrected inversely */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.NotSung > .sko-box { --sko-o: var(--Vocal-NotSung-opacity, 0.51); }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.Sung > .sko-box { --sko-o: var(--Vocal-Sung-opacity, 0.497); }
    #SpicyLyricsPage.SpicyRenderer.Fullscreen.MinimalLyricsMode:not(.CompactMode) .LyricsContainer .LyricsContent:not(.HideLineBlur) .line.NotSung:not(.musical-line) > .sko-box { --sko-o: 0.5; }
    #SpicyLyricsPage.SpicyRenderer.Fullscreen.MinimalLyricsMode:not(.CompactMode) .LyricsContainer .LyricsContent:not(.HideLineBlur) .line.Active + .line.Sung:not(.musical-line) > .sko-box { --sko-o: 0.45; }
    /* Line being sung: the brightness of the not-yet-sung lyrics in that line (e.g. "my racks"; --sko-Ea: alpha measured on the real glyphs, ${UNSUNG_A} if it could not be measured) is multiplied by the line opacity (active = 1) and by TONE_ACT.
       At the default level this equals the brightness of the unsung original; sung glyphs of the original brighten up to white, while the translation rises only a little */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.Active > .sko-box {
      --sko-o: var(--Vocal-Active-opacity, 1);
      --sko-E: calc(var(--sko-Ea, ${UNSUNG_A}) * var(--Vocal-Active-opacity, 1) * ${TONE_ACT});
      /* Brightness of the line being sung = default x brightness setting (--sko-bright); the cap (--sko-acap) rises close to the original (white) only at 'brighter' */
      --sko-a: min(var(--sko-acap, 0.6), calc(var(--sko-E) * var(--sko-bright, 1) / var(--sko-o)));
    }
    /* Past line: TONE_SUNG × the brightness sung lyrics are actually seen at (--sko-Es: glyph alpha x line opacity) */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.Sung > .sko-box {
      --sko-E: calc(var(--sko-Es, calc(0.85 * var(--Vocal-Sung-opacity, 0.497))) * ${TONE_SUNG});
    }
    /* On hover Spicy raises line opacity to 1, so the translation lowers its alpha by that much and doesn't get brighter */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.NotSung:hover > .sko-box,
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.Sung:hover > .sko-box { --sko-o: var(--Vocal-Hover-opacity, 1) !important; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line:is(.OppositeAligned, .rtl) > .sko-box { transform-origin: right top; }
    /* Translation off (data-sko-off on the lyrics container), done like Spicy's romanization row when romanization is turned off (Mixed.css :not(.RomanizedRowsShown) .RomanizedRow):
       the box stays in its line but takes no space at once, slides back up under the line (transform 0.3s) and its glyphs fade (opacity 0.12s ease-out).
       Switched on, the same box opens again from there (the transform / opacity transitions of the box and its ::after), so on and off are one attribute and no box is made or removed */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-off] .LyricsContent .line > .sko-box.sko-box {
      height: 0 !important; min-height: 0 !important; margin: 0 !important; overflow: visible !important;
      transform: translateY(-0.6em) scale(0.8); animation: none !important; transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-off] .LyricsContent .line > .sko-box.sko-box::after { opacity: 0 !important; animation: none !important; transition: opacity 0.12s ease-out !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-off] .LyricsContent .line > .sko-box.sko-box.sko-wait { display: none !important; }
    /* The box's brightness (--sko-a) has no transition of its own (1.39.2): the line's opacity already eases, and a second ease on top made the translation light up later than the romanization row */
    /* Sentence-synced (Line) / Static: doesn't read Spicy's brightness variable; fixed alpha per state, so the translation never turns white like the original even if the variable is read differently. Seen brightness = alpha x line opacity = same as word-synced */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer:not([data-lyrics-type="Syllable"]) .line > .sko-box { --sko-a: 0.35; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer:not([data-lyrics-type="Syllable"]) .line.Active > .sko-box { --sko-a: min(var(--sko-acap, 0.6), calc(0.36 * var(--sko-bright-ls, 1.3))); }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer:not([data-lyrics-type="Syllable"]) .line.Sung > .sko-box { --sko-a: 0.604; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer:not([data-lyrics-type="Syllable"]) .line.NotSung:hover > .sko-box { --sko-a: 0.255 !important; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer:not([data-lyrics-type="Syllable"]) .line.Sung:hover > .sko-box { --sko-a: 0.3 !important; }
    /* Static lyrics have no line being sung, so every translation is fixed at the brightest value (the text-shadow cap, 0.65), independent of the brightness setting */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer[data-lyrics-type="Static"] .line > .sko-box { --sko-a: 0.65 !important; }
    /* The same rule via the line mark (sko-ls: a line without word elements), for views where the container's data-lyrics-type is missing or differs */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls > .sko-box { --sko-a: 0.35; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls.Active > .sko-box { --sko-a: min(var(--sko-acap, 0.6), calc(0.36 * var(--sko-bright-ls, 1.3))); }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls.Sung > .sko-box { --sko-a: 0.604; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls.NotSung:hover > .sko-box { --sko-a: 0.255 !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls.Sung:hover > .sko-box { --sko-a: 0.3 !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-ls:not(.NotSung):not(.Sung):not(.Active) > .sko-box { --sko-o: 1; --sko-a: min(var(--sko-acap, 0.6), calc(0.255 * var(--sko-bright-ls, 1.3))); }
    /* Brightness (1.28.4): the same as Spicy's romanization row (Mixed.css .RomanizedRow), which the translation sits beside. The row is drawn at opacity 0.65 with text-shadow alpha --gradient-alpha-end (not sung) or --gradient-alpha (being sung, sung, static), inside its line, so the line's own opacity multiplies it.
       The translation does the same: alpha = 0.65 x the line's gradient alpha, and the line's opacity comes on top (the box sits inside the line). Not sung 0.51 x 0.2275, being sung 0.5525, sung 0.497 x 0.5525 — the numbers the row has. A background vocal's row uses 0.3 / 0.6. The brightness setting still raises the line being sung. Beats every rule above (the older ones matched the unsung original's glyphs instead) */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box { --sko-a: calc(0.65 * var(--gradient-alpha-end, 0.35)) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.Sung > .sko-box.sko-box { --sko-a: calc(0.65 * var(--gradient-alpha, 0.85)) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.Active > .sko-box.sko-box { --sko-a: min(var(--sko-acap, 0.6), calc(0.65 * var(--gradient-alpha, 0.85) * var(--sko-bright, 1))) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .SpicyLyricsScrollContainer[data-lyrics-type="Static"] .line > .sko-box.sko-box { --sko-a: calc(0.65 * var(--gradient-alpha, 0.85)) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.bg-line > .sko-box.sko-box { --sko-a: calc(0.65 * 0.3) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.bg-line.Sung > .sko-box.sko-box { --sko-a: calc(0.65 * 0.6) !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.bg-line.Active > .sko-box.sko-box { --sko-a: min(var(--sko-acap, 0.6), calc(0.65 * 0.6 * var(--sko-bright, 1))) !important; }
    /* The colour is drawn with text-shadow only; applied again with a stronger selector so Spicy's other rules (glyph colour, fill of the line being sung) can't override it */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box {
      color: transparent !important; -webkit-text-fill-color: transparent !important;
      background: none !important; background-image: none !important;
      -webkit-background-clip: border-box !important; background-clip: border-box !important;
      /* Caps alpha so the translation never turns white like the original, even if the brightness variable is read wrongly in some view or lyric type */
      text-shadow: 0 0 var(--sko-bl, var(--BlurAmount, 0px)) rgba(255, 255, 255, min(calc(var(--sko-a) * var(--sko-k)), 0.65, 1)) !important;
      opacity: 1 !important; filter: none !important; mix-blend-mode: normal !important;
    }
    /* Only the line being sung has its cap raised with the brightness setting */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line.Active > .sko-box.sko-box {
      text-shadow: 0 0 var(--sko-bl, var(--BlurAmount, 0px)) rgba(255, 255, 255, min(calc(var(--sko-a) * var(--sko-k)), calc(var(--sko-acap, 0.6) + 0.05), 1)) !important;
    }
    /* Lighting up (1.39.3): the line's own opacity eases up from dim over 0.2s, which made the translation read as late. A line not yet sung carries --sko-lit 1.7; turning Active it falls to 1 with the line's timing and curve, so the translation is nearly at full brightness from the first frame. Not under Bloom, whose lines don't fade. It is a transition (not an animation), so switching on or re-attaching the line being sung doesn't flash */
    @property --sko-lit { syntax: '<number>'; inherits: false; initial-value: 1; }
    #SpicyLyricsPage#SpicyLyricsPage:not(.BloomRenderer) .LyricsContainer .LyricsContent .line.NotSung > .sko-box.sko-box { --sko-lit: 1.7; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer:not([data-sko-off]) .LyricsContent .line.Active > .sko-box.sko-box {
      text-shadow: 0 0 var(--sko-bl, var(--BlurAmount, 0px)) rgba(255, 255, 255, min(calc(min(calc(var(--sko-a) * var(--sko-k)), calc(var(--sko-acap, 0.6) + 0.05)) * var(--sko-lit)), 1)) !important;
      transition: --sko-lit 0.2s cubic-bezier(0.61, 1, 0.88, 1), transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) !important;
    }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer:not([data-sko-off]) .LyricsContent .SpicyLyricsScrollContainer[data-lyrics-type="Line"] .line.Active > .sko-box.sko-box,
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer:not([data-sko-off]) .LyricsContent .line.sko-ls.Active > .sko-box.sko-box { transition: --sko-lit 0.2s cubic-bezier(0.37, 0, 0.63, 1), transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) !important; }
    #SpicyLyricsPage#SpicyLyricsPage.SpicyRenderer.Fullscreen.MinimalLyricsMode:not(.CompactMode) .LyricsContainer:not([data-sko-off]) .LyricsContent .line.Active:not(.musical-line) > .sko-box.sko-box { transition: --sko-lit 0.4s linear, transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) !important; }
    /* The loading bar (sko-wait) isn't text, so it isn't hidden */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-wait { visibility: visible !important; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-wait { visibility: visible !important; }
    /* While Spicy loads lyrics (loading screen or indicator up, or lyrics hidden) the translation and loading bar are hidden too.
       The ::after glyphs and the bar are visibility: visible so they don't follow the lyrics' hiding and could show before the lyrics */
    #SpicyLyricsPage#SpicyLyricsPage:has(.LyricsContainer .LyricsSkeleton.active, .LyricsContainer .loaderContainer.active) .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-box,
    #SpicyLyricsPage#SpicyLyricsPage:has(.LyricsContainer .LyricsSkeleton.active, .LyricsContainer .loaderContainer.active) .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-box::after,
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent.HiddenTransitioned .line > .sko-box.sko-box.sko-box,
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent.HiddenTransitioned .line > .sko-box.sko-box.sko-box::after { visibility: hidden !important; }
    /* Released right after a whole redraw (data-sko-rel, a moment after data-sko-hold): the translation shows with the original in a short fade, as the romanization row shows with its line */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-rel] .LyricsContent .line > .sko-box.sko-box::after { transition: opacity 0.12s ease-out; }
    /* Right after the whole list is redrawn (data-sko-hold, holdFresh) the original appears late, so translation glyphs and the bar stay briefly transparent; when released they fade in with the opacity transition below */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-hold] .LyricsContent .line > .sko-box.sko-box.sko-box::after,
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer[data-sko-hold] .LyricsContent .line > .sko-box.sko-box.sko-wait > .sko-sk { opacity: 0 !important; transition: none !important; }
    /* The translation glyphs are drawn here: absolute glyphs overlaid on the box text; colour is inherited from the box (text-shadow is inherited) */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box::after {
      content: attr(data-ko); position: absolute; left: 0; top: 0; right: 0;
      visibility: visible; pointer-events: none; transition: opacity 0.35s cubic-bezier(0.22, 1, 0.36, 1); /* Opening again after switch-off: the pace of Spicy's romanization row */
      color: transparent !important; -webkit-text-fill-color: transparent !important; background: none !important;
      white-space: inherit; unicode-bidi: inherit; text-align: inherit;
    }
    /* A background (small) lyric right after a main lyric (sko-pre) stays close like a pair: SUB_R × the usual gap */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.sko-pre > .sko-box { margin-bottom: calc(var(--sko-u, 1em) * var(--sko-gs, 0.42) + ${SUB_ADD}px) !important; }
    /* Lines without a translation box (Korean, no translation needed, not arrived yet, translation off) get the same gap between sets as translated lines.
       For translated lines it is the box's bottom margin, so a box-less line gets the same size as bottom padding.
       (Spicy's virtual list zeroes line margin and measures with offsetHeight, so padding is used; --bottom is used by right-to-left lines, so it is added if present.)
       data-sko-gap: set only when gap widening is on and a usable engine exists; otherwise Spicy's gap */
    #SpicyLyricsPage .LyricsContainer[data-sko-gap] .LyricsContent .line.sko-plain:not(.musical-line) {
      padding-bottom: calc(var(--bottom, 0px) + var(--sko-u, 1em) * var(--sko-gb, 0.7)) !important;
    }
    #SpicyLyricsPage .LyricsContainer[data-sko-gap] .LyricsContent .line.sko-plain.sko-pre:not(.musical-line) {
      padding-bottom: calc(var(--bottom, 0px) + var(--sko-u, 1em) * var(--sko-gs, 0.42) + ${SUB_ADD}px) !important;
    }
    /* The gap after a background (small) lyric is wider so the main+background group reads apart from the next main lyric */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line.bg-line:not(.sko-pre) > .sko-box { margin-bottom: calc(var(--sko-u, 1em) * var(--sko-gb, 0.7) * ${SUB_AFTER}) !important; }
    #SpicyLyricsPage .LyricsContainer[data-sko-gap] .LyricsContent .line.sko-plain.bg-line:not(.sko-pre):not(.musical-line) {
      padding-bottom: calc(var(--bottom, 0px) + var(--sko-u, 1em) * var(--sko-gb, 0.7) * ${SUB_AFTER}) !important;
    }
    /* A translation opening (just arrived or switched on; not on re-attach by scrolling) moves like Spicy's romanization row (Mixed.css .RomanizedRow): it slides out from under its line, slightly smaller, while the rows below glide away
       — transform 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.1s, opacity 0.35s (same curve) 0.1s */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new { transform-origin: left top; animation: sko-open-t 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both; }
    /* Brightness fades on the glyph layer (::after) by opacity, which the compositor runs; the box's own opacity is locked to 1 above. Until 1.26.0 the fade went through --sko-k in the text-shadow colour, which restyled, laid out and repainted every box each frame */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new::after { animation: sko-open-o 0.35s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line:is(.OppositeAligned, .rtl) > .sko-box.sko-new { transform-origin: right top; }
    /* Switched on by the button: no wait before opening, as the boxes already in the lines open at once too */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new.sko-now, #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new.sko-now::after { animation-delay: 0s; }
    @keyframes sko-open-t { from { transform: translateY(-0.6em) scale(0.8); } to { transform: translateZ(0); } }
    @keyframes sko-open-o { from { opacity: 0; } to { opacity: 1; } }
    /* The awaited translation taking the place of its loading bar: the place is already open, so it only settles a little, at once */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new.sko-arr { animation: sko-arr-t 0.5s cubic-bezier(0.22, 1, 0.36, 1) both; }
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new.sko-arr::after { animation: sko-open-o 0.35s cubic-bezier(0.22, 1, 0.36, 1) both; }
    @keyframes sko-arr-t { from { transform: translateY(-0.22em); } to { transform: translateZ(0); } }
    /* A translation closing (translation switched off): no space at once, the glyphs fade over the rows gliding together (Spicy: opacity 0.12s ease-out, transform 0.3s) */
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-out {
      height: 0 !important; min-height: 0 !important; margin: 0 !important; overflow: visible !important; transform-origin: left top;
      animation: sko-out-t 0.3s cubic-bezier(0.22, 1, 0.36, 1) both; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-out::after { animation: sko-out-o 0.12s ease-out both; }
    #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line:is(.OppositeAligned, .rtl) > .sko-box.sko-box.sko-out { transform-origin: right top; }
    @keyframes sko-out-o { from { opacity: 1; } to { opacity: 0; } }
    @keyframes sko-out-t { from { transform: translateZ(0); } to { transform: translateY(-0.6em) scale(0.8); } }
    /* A line waiting for translation: a faintly flowing bar where the translation will go (the place is reserved so lines shift less when it arrives) */
    #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-wait > .sko-sk {
      display: inline-block; vertical-align: top; height: 0.9em; margin: 0.2em 0; max-width: 100%; border-radius: 0.35em;
      background: linear-gradient(90deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.07) 35%, rgba(255,255,255,0.2) 50%, rgba(255,255,255,0.07) 65%, rgba(255,255,255,0.07) 100%) !important;
      background-size: 300% 100% !important;
      opacity: 0; animation: sko-shim 1.6s ease-in-out infinite, sko-in 0.35s cubic-bezier(0.22, 1, 0.36, 1) 0.1s forwards;
    }
    @keyframes sko-shim { 0% { background-position: 100% 0; } 100% { background-position: 0% 0; } }
    @media (prefers-reduced-motion: reduce) {
      #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new, #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-new::after { animation: none; }
      #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-out { animation: none; visibility: hidden !important; }
      #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box.sko-out::after { animation: none; visibility: hidden !important; }
      #SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-wait > .sko-sk { animation: sko-in 0.2s ease-out forwards; }
      #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box { transform: none !important; }
      #SpicyLyricsPage#SpicyLyricsPage .LyricsContainer .LyricsContent .line > .sko-box.sko-box::after { transition: none !important; } /* switching on / off: no slide and no fade */
    }
    /* Translating indicator: same position and style as the status label of Spicy's loading skeleton; hidden while the skeleton / spinner is up so they don't overlap */
    #SpicyLyricsPage:has(.LyricsContainer .LyricsSkeleton.active, .LyricsContainer .loaderContainer.active) :is(.sko-status, .sko-note) { display: none !important; }
    .sko-status, .sko-note {
      position: absolute; left: 1.25rem; bottom: 1.1rem; z-index: 11; display: flex; align-items: baseline;
      max-width: calc(100% - 5.5rem); font-size: 0.8125rem; font-weight: 600; line-height: 1.35;
      letter-spacing: 0.01em; color: rgba(255,255,255,0.72); pointer-events: none;
      text-shadow: 0 1px 3px rgba(0,0,0,0.35);
      opacity: 0; animation: sko-in 0.2s ease-out forwards;
    }
    .sko-status .sko-prog { margin-left: 0.5em; font-variant-numeric: tabular-nums; opacity: 0.75; }
    .sko-status .sko-prog:empty { display: none; }
    /* Translation failure notice: for a few seconds in the translating indicator's place */
    .sko-note { display: block; color: #ffb4a8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* A failure notice opens the failure log when clicked */
    .sko-note.sko-click { pointer-events: auto; cursor: pointer; -webkit-app-region: no-drag; }
    .sko-note.sko-click:hover { text-decoration: underline; }
    /* Failure log window */
    .sko-log { display: flex; flex-direction: column; gap: 12px; color: #eee; font-size: 13px; }
    .sko-log-s { opacity: 0.7; }
    .sko-log-list { max-height: 55vh; overflow: auto; display: flex; flex-direction: column; gap: 8px; }
    .sko-log-empty { opacity: 0.6; padding: 12px 0; }
    .sko-log-item { background: rgba(255,255,255,0.06); border-radius: 8px; padding: 8px 10px; }
    .sko-log-h { font-weight: 600; }
    .sko-log-t { opacity: 0.6; margin-right: 8px; font-variant-numeric: tabular-nums; font-weight: 400; }
    .sko-log-l { opacity: 0.6; font-weight: 400; }
    .sko-log-e { margin-top: 4px; color: #ffb4a8; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
    .sko-log-lines { margin-top: 4px; display: flex; flex-direction: column; gap: 6px; }
    .sko-log-ln { padding: 4px 0 0 8px; border-left: 2px solid rgba(255,255,255,0.14); }
    .sko-log-src { word-break: break-word; }
    .sko-log-why, .sko-log-more { opacity: 0.65; font-size: 12px; }
    .sko-log-ai { opacity: 0.8; font-size: 12px; font-family: ui-monospace, Menlo, monospace; word-break: break-word; }
    .sko-log-foot { display: flex; justify-content: flex-end; gap: 8px; }
    .sko-lgs { max-height: 58vh; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
    .sko-lge { background: rgba(255,255,255,0.06); border-radius: 8px; padding: 8px 10px; }
    .sko-lge > summary { cursor: pointer; list-style: none; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
    .sko-lge > summary::-webkit-details-marker { display: none; }
    .sko-lg-t { opacity: 0.6; font-size: 12px; font-variant-numeric: tabular-nums; }
    .sko-lg-s { font-weight: 600; }
    .sko-lg-chip { font-size: 11px; padding: 1px 8px; border-radius: 99px; background: rgba(255,255,255,0.12); }
    .sko-lg-chip.ok { background: rgba(30,215,96,0.28); }
    .sko-lg-chip.warn { background: rgba(255,204,77,0.28); }
    .sko-lg-chip.bad { background: rgba(255,120,100,0.3); }
    .sko-lg-meta { opacity: 0.7; font-size: 12px; }
    .sko-lg-k { opacity: 0.65; }
    .sko-lg-body { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
    .sko-lg-req { font: 12px/1.5 ui-monospace, Menlo, monospace; opacity: 0.85; }
    .sko-lg-req.bad { color: #ffb4a8; opacity: 1; }
    .sko-lg-sec { display: flex; flex-direction: column; gap: 4px; }
    .sko-lg-h { font-weight: 600; font-size: 12.5px; cursor: default; }
    summary.sko-lg-h { cursor: pointer; }
    .sko-lg-all { max-height: 260px; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
    .sko-log-ln.diff { border-left-color: #ffcc4d; }
    .sko-status .sko-dots { display: inline-flex; gap: 0.2em; margin-left: 0.3em; }
    .sko-status .sko-dots i { display: block; width: 0.3em; height: 0.3em; border-radius: 50%; background: currentColor; opacity: 0.25; animation: sko-dot 1.2s ease-in-out infinite; }
    .sko-status .sko-dots i:nth-child(2) { animation-delay: 0.16s; }
    .sko-status .sko-dots i:nth-child(3) { animation-delay: 0.32s; }
    @keyframes sko-in { to { opacity: 1; } }
    @keyframes sko-dot { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
    /* Translate toggle (floating): lower right of the lyrics area, looking like Spicy's round view-control buttons (same background and blur variables, hover and press motion, thin ring); only the icon is ours.
       Inside the sidebar card / PiP Spotify's own button rules can override it, so those selectors repeat it with higher priority */
    /* Same look as Spicy's separate frosted round buttons (default.css .ViewControl, NPVLyrics.css .CardControl): material background and blur, 92% white glyph, the same shadows, hover and press */
    .sko-btn {
      position: absolute; right: 1rem; bottom: 1rem; z-index: 12;
      width: clamp(32px, calc(var(--ViewControlSize, 36px) * 1.1), 48px); height: clamp(32px, calc(var(--ViewControlSize, 36px) * 1.1), 48px);
      aspect-ratio: 1; padding: 0; border: 0; border-radius: 100rem; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
      background: var(--material-regular-bg, rgba(0, 0, 0, 0.1));
      -webkit-backdrop-filter: var(--material-regular-blur, blur(12px) saturate(1.6) brightness(1.05)); backdrop-filter: var(--material-regular-blur, blur(12px) saturate(1.6) brightness(1.05));
      color: var(--color-text-primary, hsla(0, 0%, 100%, 0.92));
      box-shadow: 0 10px 24px -8px rgba(8, 10, 18, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.36), inset 0 0 0 1px rgba(255, 255, 255, 0.16), inset 0 -1px 0 rgba(255, 255, 255, 0.18);
      transform-origin: center; -webkit-app-region: no-drag;
      transition: scale 0.28s cubic-bezier(0.34, 1.56, 0.64, 1), color 0.3s cubic-bezier(0.4, 0, 0.2, 1), background 0.3s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease;
    }
    #SpicyLyricsNPVCard .sko-btn, .spicy-pip-wrapper .sko-btn {
      display: inline-flex !important; align-items: center; justify-content: center; border: 0 !important; border-radius: 100rem !important; padding: 0 !important;
      background: var(--material-regular-bg, rgba(0, 0, 0, 0.1)) !important;
      -webkit-backdrop-filter: var(--material-regular-blur, blur(12px) saturate(1.6) brightness(1.05)) !important; backdrop-filter: var(--material-regular-blur, blur(12px) saturate(1.6) brightness(1.05)) !important;
      color: var(--color-text-primary, hsla(0, 0%, 100%, 0.92)) !important;
      box-shadow: 0 10px 24px -8px rgba(8, 10, 18, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.36), inset 0 0 0 1px rgba(255, 255, 255, 0.16), inset 0 -1px 0 rgba(255, 255, 255, 0.18) !important;
    }
    .sko-btn[hidden], #SpicyLyricsNPVCard .sko-btn[hidden], .spicy-pip-wrapper .sko-btn[hidden] { display: none !important; }
    .sko-btn:hover, #SpicyLyricsNPVCard .sko-btn:hover, .spicy-pip-wrapper .sko-btn:hover {
      scale: 1.015; color: #fff !important; background: rgba(255, 255, 255, 0.12) !important;
      box-shadow: 0 14px 32px -8px rgba(8, 10, 18, 0.5), 0 0 22px -4px rgba(255, 255, 255, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.48), inset 0 0 0 1px rgba(255, 255, 255, 0.22), inset 0 -1px 0 rgba(255, 255, 255, 0.24) !important;
    }
    .sko-btn:active { scale: 0.94; }
    .sko-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    /* On: the icon shape is punched out of a white circle -> the background behind shows through as the icon */
    .sko-btn.on, .sko-btn.on:hover,
    #SpicyLyricsNPVCard .sko-btn.on, #SpicyLyricsNPVCard .sko-btn.on:hover, .spicy-pip-wrapper .sko-btn.on, .spicy-pip-wrapper .sko-btn.on:hover {
      background: rgba(255,255,255,0.8) !important; box-shadow: none !important;
      -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
      -webkit-mask-image: ${GLYPH}, linear-gradient(#000, #000);
      -webkit-mask-size: 50% 50%, 100% 100%; -webkit-mask-repeat: no-repeat; -webkit-mask-position: center;
      -webkit-mask-composite: xor;
      mask-image: ${GLYPH}, linear-gradient(#000, #000);
      mask-size: 50% 50%, 100% 100%; mask-repeat: no-repeat; mask-position: center;
      mask-composite: exclude;
    }
    .sko-btn.on svg { opacity: 0; }
    .sko-btn svg { width: 50%; height: 50%; pointer-events: none; }
    /* Setting: show the button only when the mouse is over the lyrics view */
    #SpicyLyricsNPVCard .sko-btn { right: 0.6rem; bottom: 0.6rem; width: 36px; height: 36px; }
    .spicy-pip-wrapper .sko-btn { right: 0.7rem; bottom: 0.7rem; width: 38px; height: 38px; }
    /* Spicy 6.5+ puts its own buttons at the bottom right (scroll to active line, Lyrics / Queue switch), so the floating button (used only without Spicy's view controls) moves to the top right; the sidebar card keeps the bottom right */
    #SpicyLyricsPage .LyricsContainer > .sko-btn { top: 1rem; bottom: auto; }
    #SpicyLyricsNPVCard #SpicyLyricsPage .LyricsContainer > .sko-btn, #SpicyLyricsNPVCard .LyricsContainer > .sko-btn { top: auto; bottom: 0.6rem; }
    /* Spicy's "back to the line being sung" button shows in the same corner (24px in, 44px): ours steps above it meanwhile */
    #SpicyLyricsNPVCard:has(.ScrollToActive.Visible:not(.Above)) #SpicyLyricsPage .LyricsContainer > .sko-btn { bottom: calc(24px + 44px + 8px); }
    /* cardBR: the corner button shows only while the mouse is over the sidebar lyrics (or it has keyboard focus) */
    #SpicyLyricsNPVCard .LyricsContainer > .sko-btn.sko-corner { opacity: 0; }
    #SpicyLyricsNPVCard:hover .LyricsContainer > .sko-btn.sko-corner, #SpicyLyricsNPVCard .LyricsContainer > .sko-btn.sko-corner:focus-visible { opacity: 1; }
    /* The translate toggle in Spicy's view controls: Spicy's .ViewControl rules give size and shape; "on" is the white disc with the glyph cut out, like Spicy's toggles. Also covers Spicy without grouped controls */
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc { position: relative; padding: 0; }
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc[hidden] { display: none !important; }
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc > svg.sko-vg { transition: opacity 0.24s cubic-bezier(0.23, 1, 0.32, 1); }
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc > svg.sko-kd { position: absolute; inset: 0; width: 100% !important; height: 100% !important; overflow: visible; pointer-events: none;
      opacity: 0; scale: 0.8; transition: opacity 0.24s cubic-bezier(0.23, 1, 0.32, 1), scale 0.24s cubic-bezier(0.23, 1, 0.32, 1); }
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc[aria-pressed="true"] > svg.sko-kd { opacity: var(--KnockoutOpacity, 0.82); scale: 1; }
    #SpicyLyricsPage :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc[aria-pressed="true"] > svg.sko-vg { opacity: 0; }
    #SpicyLyricsPage:where(:not(.Exp_GroupedViewControls)) :is(.ViewControls, .ViewSwitch) .ViewControl.sko-vc[aria-pressed="true"] { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
    /* Fullscreen / Cinema View with Spicy's Lyrics / Queue switch (bottom corner capsule): the toggle takes a seat of its own at the corner end, after the romanization seat. The capsule's seat rules (QueueView.css) are restated for it */
    #SpicyLyricsPage .ViewSwitch .ViewSwitchSeat_Sko { justify-content: flex-end; }
    #SpicyLyricsPage.NowBarSide__Right:not(.CompactMode, .ForcedCompactMode) .ViewSwitch .ViewSwitchSeat_Sko { justify-content: flex-start; }
    #SpicyLyricsPage .ViewSwitch .ViewSwitchSeat_Sko.sko-open { width: calc(var(--ViewSwitchSize) * 1.2); transition-delay: 0s; }
    #SpicyLyricsPage .ViewSwitch .ViewSwitchSeat_Sko > .ViewControl.sko-vc { flex: none; display: grid; place-items: center; width: var(--ViewSwitchSize); height: var(--ViewSwitchSize); margin: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; color: rgba(255,255,255,0.92); cursor: pointer; }
    #SpicyLyricsPage:not(.Exp_GroupedViewControls) .ViewSwitch .ViewSwitchSeat_Sko > .ViewControl > svg.sko-vg { width: 50%; height: 50%; }
    #SpicyLyricsPage .ViewSwitch .ViewSwitchSeat_Sko > .ViewControl.sko-vc:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    /* Sidebar card (and the sidebar view of it): the toggle is one more round button in the card's button row (first in the card header, last in the expanded row). Same on state as the floating button: the glyph punched out of a white circle */
    #SpicyLyricsNPVCard .CardControl.sko-cc[hidden] { display: none !important; }
    #SpicyLyricsNPVCard .CardControl.sko-cc svg { pointer-events: none; }
    #SpicyLyricsNPVCard .CardControl.sko-cc.on, #SpicyLyricsNPVCard .CardControl.sko-cc.on:hover {
      background: rgba(255,255,255,0.8) !important; box-shadow: none !important;
      -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
      -webkit-mask-image: ${GLYPH}, linear-gradient(#000, #000);
      -webkit-mask-size: 18px 18px, 100% 100%; -webkit-mask-repeat: no-repeat; -webkit-mask-position: center;
      -webkit-mask-composite: xor;
      mask-image: ${GLYPH}, linear-gradient(#000, #000);
      mask-size: 18px 18px, 100% 100%; mask-repeat: no-repeat; mask-position: center;
      mask-composite: exclude;
    }
    #SpicyLyricsNPVCard .CardControl.sko-cc.on svg { opacity: 0; }
    /* Fullscreen / Cinema View: at the bottom like everywhere else (1.38.0), but just above Spicy's pinned credits and "Up Next" while they are there.
       Spicy measures both on .LyricsContainer: --SL-PinnedCreditsHeight (the rows sit 24px up) and, with .NextUpRoom, --SL-NextUpRoom.
       NextUp.ts: room = height of Up Next's top + 24 - 16 (or + 24 - (credits + 32) with pinned credits); the sums below undo that and leave a 12px gap */
    #SpicyLyricsPage .LyricsContainer.HasPinnedCredits > :is(.sko-status, .sko-note) { bottom: calc(var(--SL-PinnedCreditsHeight, 0px) + 36px); }
    #SpicyLyricsPage.Fullscreen .LyricsContainer.NextUpRoom > :is(.sko-status, .sko-note) { bottom: calc(var(--SL-NextUpRoom, 0px) + 4px); }
    #SpicyLyricsPage.Fullscreen .LyricsContainer.NextUpRoom.HasPinnedCredits > :is(.sko-status, .sko-note) { bottom: calc(var(--SL-NextUpRoom, 0px) + var(--SL-PinnedCreditsHeight, 0px) + 20px); }
    /* Now Bar on the right: Spicy's Lyrics / Queue switch and "scroll to active" button use the bottom left corner */
    #SpicyLyricsPage.Fullscreen.NowBarSide__Right:not(.CompactMode, .ForcedCompactMode) .LyricsContainer > :is(.sko-status, .sko-note) { left: auto; right: 1.25rem; }
    /* PiP: Spicy's PiP layers (controls, drag area) can sit over the button; keep it on top, clickable and out of the window drag area */
    .spicy-pip-wrapper .sko-btn, .spicy-pip-wrapper .sko-note.sko-click { z-index: 1000 !important; pointer-events: auto !important; -webkit-app-region: no-drag !important; }
    /* New PiP with Spicy's bottom player dock (Exp_PopupDock): on mouse move the dock rises over the bottom of the lyrics area by --PD_Reserve and takes the clicks there.
       The button lives on the ContentBox (above the dock) at its usual bottom-right spot.
       The notices stay in the lyrics area and rise with the dock: --sko-lift (0..1) is copied from Spicy's --DockLift by syncDockLift */
    .spicy-pip-wrapper #SpicyLyricsPage.Exp_PopupDock .ContentBox > .sko-btn { bottom: calc(var(--PD_IdleH, 0px) + 0.7rem); z-index: 100000 !important; }
    .spicy-pip-wrapper #SpicyLyricsPage.Exp_PopupDock :is(.sko-status, .sko-note) { bottom: calc(var(--sko-lift, 1) * var(--PD_Reserve, 0px) + 1.1rem); }

    /* ═══ Settings panel (1.29.0, DESIGN.md v2): one layer of rules on the --ds-* tokens ═══ */
    .sko-set, .sko-set * { box-sizing: border-box; }
    .sko-set [hidden], .sko-log [hidden] { display: none !important; }
    .sko-set { position: fixed; right: 8px; z-index: 9999; width: min(340px, calc(100vw - 16px)); min-height: 0; display: flex; flex-direction: column; overflow: hidden; overflow: clip;
      border-radius: var(--ds-r-lg); background: var(--ds-bg); color: var(--ds-t1); font-size: var(--ds-fs-md); font-weight: 400; line-height: 1.45; word-break: keep-all; color-scheme: dark; text-align: left;
      box-shadow: 0 0 0 1px rgba(255,255,255,0.06), 0 12px 32px rgba(0,0,0,0.5); animation: sko-panel 0.26s var(--ds-ease); }
    @keyframes sko-panel { from { opacity: 0; transform: translateX(16px); } }
    @keyframes sko-fade { from { opacity: 0; } }
    @keyframes sko-pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
    .sko-set :where(button, input, select, textarea) { margin: 0; font-family: inherit; letter-spacing: inherit; }
    .sko-set :where(h1, h2) { margin: 0; color: var(--ds-t1); }
    .sko-set :focus { outline: none; }
    .sko-set :focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .sko-set:focus, .sko-set:not(.sko-kbd) :focus-visible, .sko-set:not(.sko-kbd) .sko-sw input:focus-visible + span { outline: none; }
    /* Header, shared by the panel and the engine screen: ‹ title ⋯ ✕ */
    .sko-hd, .sko-edwin-h { flex: none; display: flex; align-items: center; gap: 4px; height: 56px; padding: 0 8px 0 16px; }
    .sko-ph, .sko-edwin-t { flex: 1; min-width: 0; font-size: var(--ds-fs-lg); font-weight: 700; line-height: 1.4; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-hact { flex: none; display: flex; }
    .sko-ib, .sko-more, .sko-edx { flex: none; width: 32px; height: 32px; display: inline-grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ds-t2); cursor: pointer; }
    .sko-ib:hover, .sko-more:hover:not(:disabled), .sko-more[aria-expanded="true"], .sko-edx:hover { background: var(--ds-field); color: var(--ds-t1); }
    .sko-more:disabled { opacity: 0.4; cursor: default; }
    .sko-hback, .sko-edwin:not(.sko-bk) .sko-edx { margin-left: -10px; }
    /* Main screen and inner screens: the inner one slides in over the main one */
    .sko-body { position: relative; flex: 1; min-height: 0; overflow: hidden; overflow: clip; }
    .sko-main, .sko-panes { position: absolute; inset: 0; overflow: hidden auto; overscroll-behavior: contain; padding: 0 16px 16px; background: var(--ds-bg); scrollbar-width: thin; scrollbar-color: #4d4d4d transparent; transition: transform 0.32s var(--ds-ease), visibility 0s; }
    .sko-panes { visibility: hidden; transform: translateX(100%); transition-delay: 0s, 0.32s; }
    .sko-set.sko-inner .sko-panes { visibility: visible; transform: none; transition-delay: 0s; }
    .sko-set.sko-inner .sko-main { transform: translateX(-60px); }
    .sko-col, .sko-sec { display: flex; flex-direction: column; }
    /* Icons (1.23.0) */
    .sko-ic { display: inline-grid; place-items: center; flex: none; width: 18px; height: 18px; line-height: 0; }
    .sko-ic svg { display: block; width: 100%; height: 100%; }
    .sko-extic.sko-ic { width: 13px; height: 13px; margin-left: 3px; vertical-align: -2px; }
    /* Rows */
    .sko-r, .sko-row { display: flex; align-items: center; gap: 12px; min-height: 42px; }
    .sko-row { padding: 6px 0; min-height: 52px; }
    .sko-rn, .sko-txt { flex: 1; min-width: 0; }
    .sko-name { display: flex; align-items: center; gap: 6px; }
    .sko-sub, .sko-hint { font-size: var(--ds-fs-sm); line-height: 1.45; color: var(--ds-t2); overflow-wrap: anywhere; }
    .sko-beta { font-size: var(--ds-fs-xs); color: var(--ds-t2); }
    .sko-set h2 { display: flex; align-items: center; justify-content: space-between; height: 32px; margin-top: 20px; font-size: var(--ds-fs-md); font-weight: 700; }
    .sko-dis, .sko-off, .sko-qoff { opacity: 0.45; }
    .sko-dis .sko-sw, .sko-qoff { pointer-events: none; }
    .sko-go, .sko-addeng { display: flex; align-items: center; gap: 12px; width: calc(100% + 16px); min-height: 42px; margin: 0 -8px; padding: 0 8px; border: 0; border-radius: var(--ds-r-sm); background: none; color: var(--ds-t1); font-size: var(--ds-fs-md); text-align: left; cursor: pointer; }
    .sko-go:hover, .sko-addeng:hover:not(:disabled) { background: var(--ds-surface); }
    .sko-go-n { flex: 1; min-width: 0; }
    .sko-go-v { min-width: 0; max-width: 60%; color: var(--ds-t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-go .sko-ic { width: 16px; height: 16px; margin-left: -8px; color: var(--ds-t2); }
    .sko-navs { margin-top: 20px; }
    .sko-ver { margin-top: 20px; font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    /* Switch */
    .sko-sw { position: relative; flex: none; width: 40px; height: 22px; cursor: pointer; }
    .sko-sw::before { content: ''; position: absolute; inset: -10px; } /* Larger press area, under the switch */
    .sko-sw input { position: absolute; width: 0; height: 0; opacity: 0; }
    .sko-sw span { position: absolute; inset: 0; border-radius: 11px; background: #535353; transition: background-color 0.2s ease; }
    .sko-sw span::before { content: ''; position: absolute; left: 2px; top: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform 0.26s var(--ds-ease); }
    .sko-sw input:checked + span { background: var(--ds-accent); }
    .sko-sw input:checked + span::before { transform: translateX(18px); background: var(--ds-on); }
    .sko-set.sko-kbd .sko-sw input:focus-visible + span { outline: 2px solid #fff; outline-offset: 2px; }
    /* Buttons, links, fields */
    .sko-b { flex: none; height: 32px; padding: 0 16px; border: 0; border-radius: var(--ds-r-pill); background: none; box-shadow: inset 0 0 0 1px #7c7c7c; color: var(--ds-t1); font-size: var(--ds-fs-md); font-weight: 700; line-height: 1; white-space: nowrap; cursor: pointer; transition: transform 0.2s var(--ds-ease); }
    .sko-b:hover:not(:disabled) { box-shadow: inset 0 0 0 1px #fff; }
    .sko-b:active:not(:disabled) { transform: scale(0.96); }
    .sko-b:disabled { opacity: 0.4; cursor: default; }
    .sko-b:is(.primary, .main) { background: var(--ds-accent); box-shadow: none; color: var(--ds-on); }
    .sko-b:is(.primary, .main):hover:not(:disabled) { background: var(--ds-accent-hi); box-shadow: none; }
    .sko-b.sko-cfdanger { background: var(--ds-red-fill); box-shadow: none; }
    .sko-b.sko-cfdanger:hover:not(:disabled) { background: #e04a43; box-shadow: none; }
    .sko-b.sm { height: 28px; padding: 0 12px; font-size: var(--ds-fs-sm); }
    .sko-link { padding: 0; border: 0; background: none; color: var(--ds-t2); font-size: var(--ds-fs-sm); font-weight: 700; text-align: left; cursor: pointer; }
    .sko-link:hover:not(:disabled) { color: var(--ds-t1); text-decoration: underline; }
    .sko-link:disabled { opacity: 0.5; cursor: default; }
    .sko-in, .sko-sel { min-width: 0; height: var(--ds-h-field); padding: 0 12px; border: 0; border-radius: var(--ds-r-sm); background-color: var(--ds-field); color: var(--ds-t1); font-size: var(--ds-fs-md); }
    .sko-in { flex: 1; width: 100%; }
    .sko-in:hover, .sko-sel:hover, .sko-in:focus { background-color: var(--ds-field-hi); }
    .sko-in::placeholder { color: #9a9a9a; opacity: 1; }
    .sko-sel { appearance: none; -webkit-appearance: none; padding-right: 32px; cursor: pointer; text-overflow: ellipsis; background-repeat: no-repeat; background-position: right 12px center; background-size: 14px;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23b3b3b3' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 6l4 4 4-4'/%3E%3C/svg%3E"); }
    .sko-sel:disabled { opacity: 0.5; cursor: default; }
    .sko-sel option { background: #282828; color: #fff; }
    .sko-sel.sko-se { flex: none; height: 32px; padding: 0 22px 0 8px; background-color: transparent; background-position: right 2px center; color: var(--ds-t2); text-align: right; }
    .sko-sel.sko-se:hover { color: var(--ds-t1); }
    .sko-grow { flex: 1; }
    .sko-hint.err, .sko-pmsg.err, .sko-st.err { color: var(--ds-red); }
    .sko-hint.warn, .sko-warnline { color: var(--ds-orange); }
    /* Notices at the top of the main screen */
    .sko-banner { margin-bottom: 8px; font-size: var(--ds-fs-sm); color: var(--ds-orange); }
    .sko-nfold { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 0.28s var(--ds-ease), opacity 0.2s ease; }
    .sko-nfold.gone { grid-template-rows: 0fr; opacity: 0; }
    .sko-fold-in { min-height: 0; overflow: hidden; }
    .sko-langnote { margin-bottom: 8px; padding: 4px 4px 4px 12px; border-radius: var(--ds-r-md); background: var(--ds-surface); font-size: var(--ds-fs-sm); }
    .sko-ln-h { display: flex; align-items: center; gap: 8px; min-height: 32px; }
    .sko-ln-t { flex: 1; min-width: 0; }
    .sko-langbar { padding: 4px 8px 8px 0; }
    .sko-langrow { display: flex; flex-direction: column; gap: 4px; }
    .sko-lcell { display: flex; align-items: center; gap: 8px; }
    .sko-lcell .sko-lcap { flex: 1; }
    .sko-lcell .sko-sel { width: 150px; height: 32px; }
    .sko-lval, .sko-lchev { display: none; }
    .sko-lnote { margin-top: 6px; color: var(--ds-t2); }
    /* Current song: state, main button, ⋯ (hidden while it has nothing to offer) */
    .sko-now { display: flex; align-items: center; gap: 12px; min-height: 48px; margin-bottom: 8px; }
    .sko-song { flex: 1; min-width: 0; }
    .sko-st { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow-wrap: anywhere; }
    .sko-warnline { font-size: var(--ds-fs-sm); }
    .sko-nowb { flex: none; display: flex; align-items: center; gap: 4px; margin-right: -8px; }
    .sko-nowb .sko-mwrap:has(> .sko-more:disabled) { display: none; }
    .sko-nowb:has(.sko-more:disabled) { margin-right: 0; }
    /* Translation style: segmented control with a sliding mark */
    .sko-styles { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); height: 32px; margin-bottom: 8px; border-radius: 16px; background: var(--ds-field); }
    .sko-ind { position: absolute; left: 0; top: 0; bottom: 0; width: 33.3333%; border-radius: 16px; background: var(--ds-accent); transition: transform 0.32s var(--ds-ease), opacity 0.2s ease; }
    .sko-style { position: relative; display: grid; place-items: center; border-radius: 16px; font-weight: 700; color: var(--ds-t2); cursor: pointer; }
    .sko-style:hover { color: var(--ds-t1); }
    .sko-style.on { color: var(--ds-on); }
    /* Name of the translate button on hover: the values of Spotify's tooltip (Spicy's default.css .SpicyLyrics_Tooltip) */
    .sko-tip { position: fixed; z-index: 2147483000; left: 0; top: 0; width: max-content; max-width: min(50ch, calc(100vw - 16px)); padding: 4px 8px; border-radius: 4px; background: var(--spice-card, #282828); color: var(--spice-text, #fff); font-size: 14px; line-height: 1.45; text-align: center; word-break: keep-all; pointer-events: none;
      box-shadow: 0 16px 24px #0000004d, 0 6px 8px #0003; animation: sko-fade 0.12s ease-out; }
    .sko-tip-s { font-size: 12px; opacity: 0.7; }
    /* A bar in use: only that bar stays, the lyrics under the panel show (1.30.0). A hidden button can't be pressed by mistake; the other bars can */
    .sko-set { transition: background-color 0.2s ease, box-shadow 0.2s ease; }
    .sko-main { transition: transform 0.32s var(--ds-ease), background-color 0.2s ease, visibility 0s; }
    .sko-hd, .sko-main > *, .sko-disp > * { transition: opacity 0.2s ease; }
    .sko-set.sko-peek { background-color: transparent; box-shadow: none; }
    .sko-set.sko-peek .sko-main { background-color: transparent; }
    .sko-set.sko-peek :is(.sko-hd, .sko-main > :not(.sko-disp), .sko-disp > :not(.sko-peeked)) { opacity: 0; }
    .sko-set.sko-peek :is(.sko-hd, .sko-main > :not(.sko-disp), .sko-disp > :not(.sko-sl)) { pointer-events: none; }
    /* Level sliders: the whole row is the handle */
    .sko-sl { position: relative; display: flex; align-items: center; justify-content: space-between; height: 38px; margin-bottom: 6px; padding: 0 14px 0 12px; border-radius: var(--ds-r-md); background: var(--ds-field); overflow: hidden; }
    .sko-sl:hover { background: var(--ds-field-hi); }
    .sko-kbd .sko-sl:has(:focus-visible) { outline: 2px solid #fff; outline-offset: 2px; }
    .sko-sl-n, .sko-sl-v { position: relative; pointer-events: none; }
    .sko-sl-v { font-size: 13px; color: #d6d6d6; }
    /* On the white fill: the words turn dark exactly where the fill is under them, the knob is dark */
    .sko-sl:is(.chg, .drag) { isolation: isolate; }
    .sko-sl:is(.chg, .drag) :is(.sko-sl-n, .sko-sl-v) { color: #fff; mix-blend-mode: difference; }
    .sko-sl:is(.chg, .drag) .sko-sl-tr b::after { background: var(--ds-on); }
    .sko-sl-tr { position: absolute; inset: 0; cursor: ew-resize; touch-action: none; }
    .sko-set.sko-kbd .sko-sl-tr:focus-visible { outline: none; }
    .sko-sl-tr u { position: absolute; inset: 0; background: #484848; transition: transform 0.3s var(--ds-ease), background-color 0.2s ease; }
    .sko-sl:hover .sko-sl-tr u { background: #525252; }
    .sko-sl:is(.chg, .drag) .sko-sl-tr u { background: var(--ds-accent); }
    .sko-sl-tr b { position: absolute; inset: 0; transition: transform 0.3s var(--ds-ease); }
    .sko-sl-tr b::after { content: ""; position: absolute; right: 4px; top: 11px; width: 3px; height: 16px; border-radius: 2px; background: #fff; opacity: 0.75; transition: opacity 0.15s ease, scale 0.25s var(--ds-ease); }
    .sko-sl:is(:hover, .drag) .sko-sl-tr b::after { opacity: 1; }
    .sko-sl.drag .sko-sl-tr b::after { scale: 1 1.35; }
    .sko-sl.drag .sko-sl-tr :is(u, b) { transition-duration: 0s, 0.2s; }
    .sko-sl-tr em { position: absolute; top: 50%; width: 3px; height: 3px; margin: -1.5px 0 0 -8px; border-radius: 50%; background: #fff; opacity: 0.28; }
    /* Engines */
    .sko-edesc { margin-bottom: 8px; }
    .sko-empty1 { margin-bottom: 8px; padding: 12px; border-radius: var(--ds-r-md); background: var(--ds-surface); }
    .sko-e1t { font-weight: 700; }
    .sko-e1s { font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    .sko-e1b { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .sko-elist .sko-erow { position: relative; gap: 8px; min-height: 60px; margin: 0 -8px; padding: 0 2px 0 0; border-radius: var(--ds-r-sm); background: var(--ds-bg); cursor: pointer; user-select: none; }
    .sko-elist .sko-erow:is(:hover, .drag) { background: var(--ds-surface); }
    .sko-elist .sko-erow.drag { z-index: 3; box-shadow: 0 8px 24px rgba(0,0,0,0.65); cursor: grabbing; will-change: transform; }
    .sko-elist.dragging .sko-erow:not(.drag) { transition: transform 0.24s var(--ds-ease); will-change: transform; }
    .sko-grip { flex: none; width: 28px; height: 44px; display: grid; place-items: center; color: #7a7a7a; cursor: grab; touch-action: none; border-radius: var(--ds-r-sm); }
    .sko-grip svg { width: 18px; height: 18px; pointer-events: none; }
    .sko-grip:hover, .sko-erow.drag .sko-grip { color: var(--ds-t1); }
    .sko-num { display: none; }
    .sko-erow .sko-nm { flex: none; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-erow:first-child:not(.off) .sko-nm { font-weight: 700; }
    .sko-erow .sko-mdl { min-width: 0; font-size: var(--ds-fs-xs); color: var(--ds-t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-erow.off :is(.sko-nm, .sko-sub) { color: var(--ds-t2); }
    .sko-dotst { display: none; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
    .sko-dotst:is(.warn, .err) { display: inline-block; }
    .sko-stt { font-weight: 400; }
    .sko-dotst.warn, .sko-stt.warn { color: var(--ds-orange); }
    .sko-dotst.err, .sko-stt.err { color: var(--ds-red); }
    .sko-echev { flex: none; width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ds-t2); cursor: pointer; }
    .sko-echev:hover { background: var(--ds-field); color: var(--ds-t1); }
    .sko-echev svg { width: 16px; height: 16px; }
    .sko-addeng { min-height: 52px; gap: 8px; }
    .sko-addeng .sko-ic { width: 20px; margin-left: -4px; }
    .sko-addeng:disabled { opacity: 0.4; cursor: default; }
    /* Engine screen (over the whole panel) and the backup window (a small dialog) */
    .sko-edback { position: absolute; inset: 0; z-index: 30; display: flex; background: var(--ds-bg); }
    .sko-edback:not(.sko-redraw) > .sko-edwin:not(.sko-bk) { animation: sko-slide 0.28s var(--ds-ease); }
    @keyframes sko-slide { from { opacity: 0.3; transform: translateX(40px); } }
    .sko-edwin { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
    .sko-edwin-b { flex: 0 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; padding: 4px 16px 0; scrollbar-width: thin; scrollbar-color: #4d4d4d transparent; }
    .sko-edwin-f { flex: none; display: flex; align-items: center; gap: 12px; padding: 16px; }
    .sko-edwin:not(.sko-bk) .sko-edwin-f { flex-direction: row-reverse; justify-content: flex-end; }
    .sko-edwin:not(.sko-bk) .sko-edwin-f > .sko-grow { display: none; }
    .sko-eduse1 { min-width: 0; font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    .sko-eduse1 .warn { color: var(--ds-orange); }
    .sko-edback:has(> .sko-bk) { align-items: center; justify-content: center; padding: 16px; background: rgba(0,0,0,0.6); animation: sko-fade 0.16s ease; }
    .sko-edwin.sko-bk, .sko-cfwin { flex: 0 1 auto; width: 100%; border-radius: var(--ds-r-lg); background: var(--ds-raised); box-shadow: 0 16px 40px rgba(0,0,0,0.5); animation: sko-pop 0.2s var(--ds-ease); }
    .sko-bk .sko-edwin-b { gap: 8px; }
    .sko-bk .sko-edwin-f { gap: 8px; }
    .sko-fsp { flex: 1; }
    .sko-fl { display: flex; flex-direction: column; }
    .sko-fh { display: flex; align-items: center; justify-content: space-between; min-height: 30px; font-weight: 700; }
    .sko-fhr { display: inline-flex; gap: 14px; }
    .sko-fl > .sko-hint { margin-top: 6px; }
    .sko-tnote, .sko-mnote { min-height: 1.45em; }
    .sko-ctl { display: flex; align-items: center; gap: 8px; }
    .sko-keyrow { position: relative; }
    .sko-key { padding: 10px 40px 10px 12px; line-height: 20px; resize: none; overflow: hidden; white-space: pre; -webkit-text-security: disc; }
    .sko-key.show { -webkit-text-security: none; }
    .sko-keyeye, .sko-cchev { position: absolute; right: 5px; top: 50%; width: 30px; height: 30px; margin-top: -15px; padding: 6px; border: 0; border-radius: var(--ds-r-sm); background: var(--ds-field); color: var(--ds-t2); cursor: pointer; }
    :is(.sko-keyrow, .sko-cwrap):hover :is(.sko-keyeye, .sko-cchev), .sko-in:focus ~ :is(.sko-keyeye, .sko-cchev) { background: var(--ds-field-hi); }
    .sko-keyeye:hover, .sko-cchev:hover { color: var(--ds-t1); }
    .sko-keyeye svg, .sko-cchev svg { display: block; width: 18px; height: 18px; }
    .sko-mpick, .sko-cwrap { flex: 1; min-width: 0; display: flex; position: relative; }
    .sko-cwrap > .sko-in { padding-right: 40px; }
    .sko-trow { display: flex; }
    .sko-tn { min-width: 0; margin-left: -8px; padding: 3px 8px; border-radius: var(--ds-r-sm); cursor: text; overflow: hidden; text-overflow: ellipsis; }
    .sko-tn:hover { background: var(--ds-surface); }
    .sko-tname.sko-in { height: 32px; margin-left: -8px; padding: 0 8px; font-size: inherit; font-weight: 700; }
    .sko-agree { display: flex; align-items: flex-start; gap: 10px; font-size: var(--ds-fs-sm); line-height: 1.45; cursor: pointer; }
    .sko-agree input { flex: none; width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--ds-accent); cursor: pointer; }
    .sko-relaylink { align-self: flex-start; }
    .sko-xfer { flex: none; width: 100%; height: auto; margin: 8px 0; padding: 10px 12px; resize: vertical; font: 12px/1.5 ui-monospace, Consolas, monospace; }
    /* ⋯ menu */
    .sko-mwrap { position: relative; flex: none; }
    .sko-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 40; width: max-content; min-width: 196px; max-width: 290px; padding: 4px; border-radius: var(--ds-r-md); background: var(--ds-menu); box-shadow: 0 16px 24px rgba(0,0,0,0.3), 0 6px 8px rgba(0,0,0,0.2); }
    .sko-menu.up { top: auto; bottom: calc(100% + 4px); }
    .sko-mi { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 40px; padding: 0 12px; border: 0; border-radius: var(--ds-r-sm); background: none; color: var(--ds-t1); font-size: var(--ds-fs-md); text-align: left; cursor: pointer; }
    .sko-mi:hover, .sko-mi:focus-visible { background: #3e3e3e; }
    .sko-mi.danger { color: var(--ds-red); }
    .sko-mi.sko-div { position: relative; margin-top: 9px; }
    .sko-mi.sko-div::before { content: ''; position: absolute; left: 8px; right: 8px; top: -5px; height: 1px; background: rgba(255,255,255,0.1); }
    .sko-micon { flex: none; width: 16px; height: 16px; }
    .sko-hd { position: relative; z-index: 5; } /* Its ⋯ menu opens over the screen below */
    /* Confirm window */
    .sko-cfback { position: absolute; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0,0,0,0.6); animation: sko-fade 0.16s ease; }
    .sko-cfwin { padding: 20px; }
    .sko-cft { font-size: var(--ds-fs-lg); font-weight: 700; line-height: 1.4; }
    .sko-cfb { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
    /* Saved translations */
    .sko-stats { display: flex; gap: 16px; margin-bottom: 8px; font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    .sko-stat { display: flex; flex-direction: row-reverse; justify-content: flex-end; gap: 6px; }
    .sko-stat b { color: var(--ds-t1); font-variant-numeric: tabular-nums; }
    .sko-srow { margin-bottom: 8px; }
    .sko-lhead { display: none; }
    .sko-lw { display: flex; flex-direction: column; }
    .sko-lw > .sko-b { align-self: center; margin-top: 8px; }
    .sko-lopen { display: flex; align-items: center; gap: 12px; width: calc(100% + 16px); min-height: 60px; margin: 0 -8px; padding: 0 8px; border: 0; border-radius: var(--ds-r-sm); background: none; color: var(--ds-t1); text-align: left; cursor: pointer; }
    .sko-lopen:hover { background: var(--ds-surface); }
    .sko-lcov, .sko-dcov { flex: none; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; border-radius: var(--ds-r-sm); background: var(--ds-field) center / cover no-repeat; color: var(--ds-t2); font-size: 18px; }
    .sko-ltxt, .sko-ttl { flex: 1; min-width: 0; }
    .sko-lt { font-size: var(--ds-fs-md); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-lt .now { margin-left: 6px; font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    .sko-la, .sko-dsub { font-size: var(--ds-fs-sm); color: var(--ds-t2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sko-ldate { flex: none; font-size: var(--ds-fs-sm); color: var(--ds-t2); font-variant-numeric: tabular-nums; }
    .sko-lgo { display: none; }
    .sko-empty { padding: 48px 8px; text-align: center; color: var(--ds-t2); white-space: pre-line; }
    /* Song detail: the cover is a play button; the title is in the panel header */
    .sko-dtop { display: flex; align-items: center; gap: 12px; min-height: 52px; margin-bottom: 8px; }
    .sko-dtitle { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .sko-dnow { display: block; font-size: var(--ds-fs-sm); color: var(--ds-t2); }
    .sko-dplay { position: relative; overflow: hidden; padding: 0; border: 0; cursor: pointer; }
    .sko-pov { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,0.45); color: #fff; opacity: 0; transition: opacity 0.15s ease; }
    .sko-pov > * { grid-area: 1 / 1; display: none; }
    .sko-pov .sko-ic { width: 24px; height: 24px; }
    .pv-ring svg { display: block; width: 28px; height: 28px; }
    .sko-dplay:is(:hover, :focus-visible, .current) .sko-pov { opacity: 1; }
    .sko-dplay:not(.current):is(:hover, :focus-visible) .pv-play, .sko-dplay.current .pv-ring, .sko-dplay.current.playing:is(:hover, :focus-visible) .pv-pause, .sko-dplay.current:not(.playing):is(:hover, :focus-visible) .pv-play { display: grid; }
    .sko-dplay.current:is(:hover, :focus-visible) .pv-ring { display: none; }
    .sko-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
    .sko-sums { display: flex; flex-wrap: wrap; gap: 8px; }
    .sko-sum { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 12px; border: 0; border-radius: 14px; background: var(--ds-field); color: var(--ds-t1); font-size: var(--ds-fs-sm); cursor: pointer; }
    .sko-sum:hover { background: var(--ds-field-hi); }
    .sko-sum b { order: 1; font-weight: 400; }
    .sko-sum.on { background: #fff; color: #000; }
    .sko-b.sko-chiplink { height: 28px; padding: 0; box-shadow: none; color: var(--ds-t2); font-size: var(--ds-fs-sm); }
    .sko-b.sko-chiplink:hover:not(:disabled) { box-shadow: none; color: var(--ds-t1); text-decoration: underline; }
    .sko-pair { padding: 6px 0; cursor: text; }
    .sko-pair :is(.n, .st) { display: none; }
    .sko-pair .o { font-size: var(--ds-fs-sm); color: var(--ds-t2); overflow-wrap: anywhere; }
    .sko-pair .kb { display: block; width: calc(100% + 16px); min-height: 30px; margin: 0 -8px; padding: 3px 8px; border: 0; border-radius: var(--ds-r-sm); background: none; color: var(--ds-t1); font-size: var(--ds-fs-lg); font-weight: 700; line-height: 1.45; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; cursor: text; }
    .sko-pair:hover .kb { background: var(--ds-surface); }
    .sko-pair.edited .kb { color: var(--ds-yellow); }
    .sko-pair.fixed .kb { color: var(--ds-mint); }
    .sko-pedit { display: block; min-height: 38px; max-height: 160px; margin-top: 4px; padding: 7px 12px; line-height: 1.45; resize: none; font-size: var(--ds-fs-lg); font-weight: 700; }
    .sko-pmsg { font-size: var(--ds-fs-sm); color: var(--ds-t2); overflow-wrap: anywhere; }
    .sko-pair .bd > .sko-pmsg { margin-top: 6px; }
    .sko-before { display: flex; align-items: baseline; gap: 8px; margin-top: 8px; font-size: var(--ds-fs-sm); overflow-wrap: anywhere; }
    .sko-before .tag, .sko-rtl .tag { flex: none; color: var(--ds-t2); font-size: var(--ds-fs-xs); }
    .sko-before.ed .tag { color: var(--ds-yellow); }
    .sko-before.fx .tag { color: var(--ds-mint); }
    .sko-pact { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 10px; }
    .sko-plinks { display: flex; flex-wrap: wrap; gap: 4px 14px; }
    .sko-rt { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding: 10px 12px; border-radius: var(--ds-r-md); background: var(--ds-surface); }
    .sko-rtrow, .sko-rtpick { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .sko-rtrow .sko-pmsg { flex: 1; }
    .sko-rtpick .sko-sel { flex: 1 1 100px; height: 32px; }
    .sko-rtout { display: flex; flex-direction: column; gap: 8px; }
    .sko-rtl { display: flex; flex-direction: column; overflow-wrap: anywhere; }
    .sko-rtl .cur { color: var(--ds-t2); }
    .sko-rtl .ko { font-weight: 700; }
    .sko-rtout .sko-pact { margin-top: 0; }
    @media (prefers-reduced-motion: reduce) { .sko-set, .sko-set * { animation: none !important; transition: none !important; } }
    @media (prefers-contrast: more) { .sko-set { --ds-t2: #e6e6e6; } }
  `;


  // Order handle icon (6 dots)
  // Icons (1.23.0, DESIGN.md): 20×20 grid, 1.6 line, round ends and corners, no fill (only the dots of ⋯ and ⠿ are filled); colour = text colour
  const ICON_ST = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  const EYE_D = 'M1.6 10c2.3-3.6 5.1-5.4 8.4-5.4s6.1 1.8 8.4 5.4c-2.3 3.6-5.1 5.4-8.4 5.4s-6.1-1.8-8.4-5.4z';
  const ICON_BODY = {
    more: '<g fill="currentColor"><circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="15.5" cy="10" r="1.5"/></g>',
    close: `<path d="M5 5l10 10M15 5L5 15" ${ICON_ST}/>`,
    plus: `<path d="M10 4.5v11M4.5 10h11" ${ICON_ST}/>`,
    eye: `<path d="${EYE_D}" ${ICON_ST}/><circle cx="10" cy="10" r="2.5" ${ICON_ST}/>`,
    grip: '<g fill="currentColor"><circle cx="7.5" cy="5" r="1.3"/><circle cx="12.5" cy="5" r="1.3"/><circle cx="7.5" cy="10" r="1.3"/><circle cx="12.5" cy="10" r="1.3"/><circle cx="7.5" cy="15" r="1.3"/><circle cx="12.5" cy="15" r="1.3"/></g>',
    export: `<path d="M10 12.5V3.5M6.5 7L10 3.5 13.5 7M3.5 12.5v2.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2.5" ${ICON_ST}/>`,
    import: `<path d="M10 3.5v9M6.5 9l3.5 3.5L13.5 9M3.5 12.5v2.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2.5" ${ICON_ST}/>`,
    check: `<path d="M4 10.5l4 4 8-9" ${ICON_ST}/>`,
    doc: `<path d="M11.5 2.5H6A1.5 1.5 0 0 0 4.5 4v12A1.5 1.5 0 0 0 6 17.5h8a1.5 1.5 0 0 0 1.5-1.5V6.5zM11.5 2.5v4h4M7.5 10.5h5M7.5 13.5h5" ${ICON_ST}/>`,
    copy: `<rect x="7" y="7" width="9.5" height="9.5" rx="2" ${ICON_ST}/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 5v6.5A1.5 1.5 0 0 0 5 13h2" ${ICON_ST}/>`,
    trash: `<path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.7 10a1.5 1.5 0 0 0 1.5 1.4h4.6a1.5 1.5 0 0 0 1.5-1.4l.7-10M8.5 9v4.5M11.5 9v4.5" ${ICON_ST}/>`,
    right: `<path d="M8 5l5 5-5 5" ${ICON_ST}/>`,
    left: `<path d="M12 5l-5 5 5 5" ${ICON_ST}/>`,
    down: `<path d="M5 8l5 5 5-5" ${ICON_ST}/>`,
    ext: `<path d="M11.5 3.5h5v5M16.5 3.5L10 10M14.5 11.5v3a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" ${ICON_ST}/>`,
    play: '<path d="M6.5 5.6v8.8a1.6 1.6 0 0 0 2.4 1.4l7-4.4a1.6 1.6 0 0 0 0-2.8l-7-4.4a1.6 1.6 0 0 0-2.4 1.4z" fill="currentColor"/>',
    pause: '<g fill="currentColor"><rect x="5.5" y="4.5" width="3.2" height="11" rx="1.2"/><rect x="11.3" y="4.5" width="3.2" height="11" rx="1.2"/></g>'
  };
  let iconSeq = 0;
  // eyeOff: an eye with a slash, cut on both sides of the slash by the same width (a mask) so the gaps stay even at any size
  function iconSvg(name) {
    if (name === 'eyeOff') {
      const id = 'sko-eo' + (++iconSeq);
      return `<svg viewBox="0 0 20 20" aria-hidden="true"><defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="20" height="20"><rect width="20" height="20" fill="#fff"/><path d="M3 3L17 17" stroke="#000" stroke-width="4.2" stroke-linecap="round"/></mask></defs><g mask="url(#${id})">${ICON_BODY.eye}</g><path d="M3 3L17 17" ${ICON_ST}/></svg>`;
    }
    return `<svg viewBox="0 0 20 20" aria-hidden="true">${ICON_BODY[name] || ''}</svg>`;
  }
  // Span holding the icon (size from CSS: .sko-ic is 18px, smaller where needed)
  function icon(name, cls) {
    const el = document.createElement('span');
    el.className = 'sko-ic' + (cls ? ' ' + cls : '');
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = iconSvg(name);
    return el;
  }
  const GRIP_SVG = iconSvg('grip');

  const observed = new WeakSet();
  const observers = [];
  const ros = [];
  const watched = new WeakSet();

  // Attaches the translation the moment Spicy's virtual list attaches lines (before the first paint). A MutationObserver callback runs right after attach and before rendering, so the translation never shows late after scrolling.
  // Also notifies once per kind on this computer if another lyrics translation extension is on (translation may show twice or spacing may be off); the detected kind appears in diagnostics
  const LS_WARNED = 'spicy_ko2_warned_others';
  const OTHER_TR = [
    { id: 'tr', sel: ['.spicy-tr-box', '#spicy-tr-toggle-btn'] },
    { id: 'slt', sel: ['[class^="slt-"]', '[class*=" slt-"]', '.spicy-translate-overlay'] }
  ];
  function otherTranslators() {
    const found = [];
    docs().forEach(d => OTHER_TR.forEach(o => {
      if (found.includes(o.id)) return;
      try { if (d.querySelector(o.sel.map(x => '#SpicyLyricsPage ' + x).join(', '))) found.push(o.id); } catch (e) {}
    }));
    return found;
  }
  let warnedOthers = null, othersAt = 0;
  function noteOthers() {
    if (!enabled || Date.now() - othersAt < 2000) return;
    othersAt = Date.now();
    if (!warnedOthers) {
      warnedOthers = new Set();
      try { String(localStorage.getItem(LS_WARNED) || '').split(',').filter(Boolean).forEach(x => warnedOthers.add(x)); } catch (e) {}
    }
    if (OTHER_TR.every(o => warnedOthers.has(o.id))) return;
    const fresh = otherTranslators().filter(x => !warnedOthers.has(x));
    if (!fresh.length) return;
    fresh.forEach(x => warnedOthers.add(x));
    try { localStorage.setItem(LS_WARNED, Array.from(warnedOthers).join(',')); } catch (e) {}
    toast('spicy-ko2 translate: another lyrics-translation extension is also on. Translations may show twice, or the line spacing may be off.');
  }
  let seatRaf = 0;
  function queueSeats(d) {
    if (seatRaf) return;
    const v = (d && d.defaultView) || window;
    const run = () => { seatRaf = 0; try { ensureUi(); } catch (e) {} };
    try { seatRaf = v.requestAnimationFrame(run); } catch (e) { seatRaf = setTimeout(run, 16); }
  }
  function onMutations(d, muts) {
    if (!d.getElementById('SpicyLyricsPage')) return;
    let lines = null, newLines = false;
    let other = false, foreign = false;
    let seatsChanged = false;
    for (const m of muts) {
      if (m.type === 'childList' && (m.addedNodes.length || m.removedNodes.length) && !seatsChanged) {
        const hit = n => n.nodeType === 1 && !isMine(n) && (n.classList.contains('ViewSwitch') || n.classList.contains('CardControls') || n.id === 'SpicyLyricsNPVCard' || n.classList.contains('ViewControls'));
        for (const n of m.addedNodes) if (hit(n)) { seatsChanged = true; break; }
        if (!seatsChanged) for (const n of m.removedNodes) if (hit(n)) { seatsChanged = true; break; }
      }
      if (m.type !== 'childList' || !m.addedNodes.length) continue;
      const t = m.target;
      if (!(t && t.nodeType === 1 && (t.id === 'SpicyLyricsPage' || (t.closest && t.closest('#SpicyLyricsPage'))))) continue;
      for (const n of m.addedNodes) {
        if (n.nodeType === 3) { if (!(t.closest && t.closest('.line'))) other = true; continue; } // The credits text may have changed
        if (n.nodeType !== 1 || isMine(n)) continue;
        if (foreignEl(n)) { foreign = true; continue; } // Element put in by another extension
        if (n.classList.contains('line')) (lines || (lines = new Set())).add(n);
        else {
          if (!(n.closest && n.closest('.line'))) other = true; // Something other than a line (credits etc.) attached
          if (n.firstElementChild) n.querySelectorAll('.line').forEach(l => (lines || (lines = new Set())).add(l));
        }
      }
    }
    if (seatsChanged) queueSeats(d);
    if (other && enabled) queueCredits();
    if (foreign) noteOthers();
    if (!lines) return;
    // On a newly attached lyrics view, display settings (size, gap, blur) are applied before the first line is drawn
    const boxes = new Set();
    lines.forEach(l => { const c = l.isConnected && l.closest('.LyricsContainer'); if (c) boxes.add(c); });
    boxes.forEach(applyPrefsEl);
    // If every line in the container is newly attached, the list was redrawn whole (not a few lines attaching by scrolling)
    boxes.forEach(c => {
      let mine = 0;
      lines.forEach(l => { if (l.isConnected && c.contains(l)) mine++; });
      if (mine >= 3 && mine >= c.querySelectorAll('.LyricsContent .line').length) holdFresh(c);
    });
    lines.forEach(l => { if (l.isConnected) { newLines = true; renderLine(l); } });
    // Whether "the next line is a background lyric" (sko-pre) is only known once the next line is attached, so the previous line is adjusted now and once more next frame in case the virtual list sets the wrapper gap late
    lines.forEach(l => { const p = l.isConnected && prevLine(l); if (p && !lines.has(p)) syncPre(p); });
    queuePre(lines, d);
    if (newLines && !lyr.lines) schedule(0); // If lyrics were just drawn but stored lyrics could not be read yet, check immediately
  }
  // Previous (dir -1) / next (dir 1) sibling of el, skipping elements other extensions put between lines (translation lines etc.)
  function sibOf(el, dir) {
    let n = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    while (n && foreignEl(n)) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
    return n;
  }
  function prevLine(el) {
    const p = sibOf(el, -1);
    if (p) return p.classList && p.classList.contains('line') ? p : null;
    const w = el.parentElement, pw = w && !w.classList.contains('VirtualLyricsContainer') && sibOf(w, -1);
    const l = pw && pw.firstElementChild;
    return l && l.classList && l.classList.contains('line') ? l : null;
  }
  const syncPre = el => { const pre = preBg(el); if (el.classList.contains('sko-pre') !== pre) el.classList.toggle('sko-pre', pre); };
  function queuePre(lines, d) {
    const v = (d && d.defaultView) || window;
    const run = () => lines.forEach(l => { if (l.isConnected) { syncPre(l); const p = prevLine(l); if (p) syncPre(p); } });
    try { v.requestAnimationFrame(run); } catch (e) { setTimeout(run, 16); }
  }

  // Clicking the translation also seeks to that line. Spicy seeks only when a lyric glyph (word) is clicked, and the translation box lets clicks through (pointer-events:none), so the click lands on the line itself;
  // here the line's first glyph is clicked instead to reuse Spicy's seek. (For line-synced lyrics Spicy handles the line click itself)
  const unhooks = [];
  function onLineClick(e) {
    try {
      const line = e.target;
      if (!enabled || !e.isTrusted || !line || line.nodeType !== 1 || !line.classList.contains('line')) return;
      const box = boxOf(line);
      if (!box) return;
      const r = box.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return; // Only when clicked on the translation
      const sel = line.ownerDocument.defaultView.getSelection && line.ownerDocument.defaultView.getSelection();
      if (sel && !sel.isCollapsed) return; // No move while selecting text by dragging
      const w = Array.from(line.querySelectorAll('.word')).find(x => !x.closest('.sko-box'));
      if (w) w.click();
    } catch (err) {}
  }

  // A box's opening classes go once its opening has played: re-attached by the virtual list (or opened again after switch-off) it must not replay it
  function onBoxOpened(e) {
    const b = e.target;
    if (e.pseudoElement || !b || !b.classList || !b.classList.contains('sko-box')) return;
    if (e.animationName === 'sko-open-t' || e.animationName === 'sko-arr-t') b.classList.remove('sko-new', 'sko-now', 'sko-arr');
  }
  function attachDoc(d) {
    if (!d.head || !d.body) return;
    if (!d.getElementById('sko-style')) {
      const st = d.createElement('style');
      st.id = 'sko-style';
      st.textContent = CSS;
      d.head.appendChild(st);
    }
    applyPrefsDoc(d);
    if (observed.has(d)) return;
    observed.add(d);
    d.addEventListener('click', onLineClick);
    unhooks.push(() => { try { d.removeEventListener('click', onLineClick); } catch (e) {} });
    d.addEventListener('animationend', onBoxOpened);
    unhooks.push(() => { try { d.removeEventListener('animationend', onBoxOpened); } catch (e) {} });
    const mo = new MutationObserver(muts => { try { onMutations(d, muts); } catch (e) { console.warn('Spicy KO', e); } });
    mo.observe(d.body, { childList: true, subtree: true });
    observers.push(mo);
  }

  // Display settings (translation size, gap, brightness, blur, button hover) are CSS variables set on the lyrics container (.LyricsContainer), not html: setting them on all of Spotify recomputes the whole screen's style on every change and stutters
  const prefSig = new WeakMap();
  let offFlag = false; // State with translation off (translation boxes arriving late while on are hidden too)
  const togAttr = (el, a, on) => { if (on) { if (!el.hasAttribute(a)) el.setAttribute(a, ''); } else if (el.hasAttribute(a)) el.removeAttribute(a); };
  function applyPrefsEl(c) {
    try {
      const gapOn = gapActive(), g = gapVals();
      const sig = [S.sizeLv, S.gapOn ? 1 : 0, S.gapLv, gapOn ? 1 : 0, S.blurLv, S.brightLv, offFlag ? 1 : 0].join();
      const st = c.style;
      const prev = prefSig.get(c);
      if (prev === sig && st.getPropertyValue('--sko-size') !== '') return; // The same value is already applied
      // If size/gap changed on a container that already has values, moves the translation glyphs from the old look to the new (a first value is immediate)
      const lay = s => s.split(',').slice(0, 4).join();
      const moved = prev !== undefined && lay(prev) !== lay(sig) && st.getPropertyValue('--sko-size') !== '';
      const flip = moved ? flipStart(c) : null;
      // The line being sung stays where it is and the other rows glide, as when translation is switched (1.29.2; before, Spicy's re-centering a frame later moved all lyrics at once)
      const batch = moved ? moveBegin() : null;
      if (batch) moveCapture(c);
      const holds = !!(batch && batch.get(c));
      prefSig.set(c, sig);
      const set = (k, v) => { if (st.getPropertyValue(k) !== v) st.setProperty(k, v); };
      set('--sko-size', String(SIZE_LV[S.sizeLv] / 100));
      set('--sko-gb', g.gb.toFixed(3));
      set('--sko-gt', g.gt.toFixed(3));
      set('--sko-gs', g.gs.toFixed(3));
      togAttr(c, 'data-sko-gap', gapOn);
      set('--sko-bfloor', BLUR_LV[S.blurLv] + 'px');
      set('--sko-bright', String(BRIGHT_LV[S.brightLv]));
      set('--sko-bright-ls', String(BRIGHT_LV_LS[S.brightLv]));
      set('--sko-acap', String(BRIGHT_CAP[S.brightLv]));
      togAttr(c, 'data-sko-blur', S.blurLv > 0);
      togAttr(c, 'data-sko-off', offFlag);
      moveEnd(batch);
      if (flip) flipPlay(flip, holds);
    } catch (e) {}
  }
  // On a size/gap change the value (layout) changes at once and motion is shown only with GPU transforms; changing the value every frame reruns style, layout and Spicy's line-height measuring for the whole lyrics and stutters in real Spotify.
  // - Translation glyphs (::after): measure size and in-line position before the change, then start from that look and shrink or grow to the new one (FLIP)
  // - Line position: Spicy moves the wrapper ([data-index]) transform to the new position; with its 'smooth scroll' on it glides itself (data-glide), off it jumps, so then an additive animation from the old position is layered on
  function flipStart(c) {
    const win = c.ownerDocument.defaultView;
    if (!win || (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches)) return null;
    const vh = win.innerHeight, out = [], rows = [];
    c.querySelectorAll('.LyricsContent .line > .sko-box[data-ko]:not(.sko-wait)').forEach(box => {
      const br = box.getBoundingClientRect();
      if (!br.height || br.bottom < 0 || br.top > vh) return; // Only what is visible on screen
      // Changed again while still moving: start from the look of this moment, not from the end of the last move
      let k = 1, ty = 0;
      const tf = win.getComputedStyle(box, '::after').transform;
      if (tf && tf !== 'none') { const m = /^matrix\(([^)]+)\)/.exec(tf); if (m) { const v = m[1].split(',').map(Number); k = v[0] || 1; ty = v[5] || 0; } }
      out.push({ box, fs: parseFloat(win.getComputedStyle(box).fontSize) * k, dy: br.top - box.parentElement.getBoundingClientRect().top + ty });
    });
    if (win.KeyframeEffect && 'composite' in win.KeyframeEffect.prototype) {
      c.querySelectorAll('.LyricsContent .line').forEach(l => {
        const w = l.parentElement && l.parentElement.hasAttribute('data-index') ? l.parentElement : l;
        const top = w.getBoundingClientRect().top;
        if (top > -vh && top < vh * 2) rows.push({ w, top });
      });
    }
    return out.length || rows.length ? { win, out, rows } : null;
  }
  function flipRows(win, rows) {
    if (!rows.length) return;
    const run = () => rows.forEach(r => {
      try {
        if (r.ran || !r.w.isConnected || r.w.dataset.glide === '1') return;
        const d = r.top - r.w.getBoundingClientRect().top;
        if (Math.abs(d) < 0.5) return;
        r.ran = true;
        r.w.animate([{ transform: `translateY(${d.toFixed(2)}px)` }, { transform: 'translateY(0px)' }],
          { duration: PREF_ANIM_MS, easing: PREF_ANIM_EASE, composite: 'add' });
      } catch (e) {}
    });
    // Spicy changes the position on the frame after measuring line height; right after (before painting) start from the old position
    const mo = new win.MutationObserver(run);
    rows.forEach(r => mo.observe(r.w, { attributes: true, attributeFilter: ['style'] }));
    setTimeout(() => mo.disconnect(), 300);
  }
  function flipPlay({ win, out, rows }, holds) {
    if (!holds) flipRows(win, rows); // Only when the rows can't be held (a scroll is running)
    out.forEach(({ box, fs, dy }) => {
      try {
        if (!box.isConnected || typeof box.animate !== 'function') return;
        const cs = win.getComputedStyle(box);
        const r = fs / parseFloat(cs.fontSize), d = dy - (box.getBoundingClientRect().top - box.parentElement.getBoundingClientRect().top);
        if (!isFinite(r) || (Math.abs(r - 1) < 0.01 && Math.abs(d) < 0.5)) return;
        // The grow/shrink anchor is the top corner on the text-alignment side (left, centre or right)
        const ta = cs.textAlign, rtl = cs.direction === 'rtl';
        const ox = ta === 'center' ? '50%' : (ta === 'right' || (ta === 'end' && !rtl) || (ta === 'start' && rtl)) ? '100%' : '0%';
        box.animate([
          { transform: `translateY(${d.toFixed(2)}px) scale(${r.toFixed(4)})`, transformOrigin: `${ox} 0` },
          { transform: 'none', transformOrigin: `${ox} 0` }
        ], { duration: PREF_ANIM_MS, easing: PREF_ANIM_EASE, pseudoElement: '::after' });
      } catch (e) {}
    });
  }
  function applyPrefsDoc(d) {
    try { d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(applyPrefsEl); } catch (e) {}
  }
  // When the list is redrawn whole (song change, fullscreen ↔ sidebar): Spicy uses a GPU layer per original word, so with many new lines the original shows late (about 0.17s after lyrics start showing in the real sidebar).
  // The translation glyphs are drawn with the line and would show before the original, so they stay transparent for HOLD_MS after the lyrics show, then fade in
  const HOLD_MS = 150; // 1.26.0: 350 → 100, 1.28.1: 100 → 0 (the translation showed before the original in the real Spotify), 1.28.2: 150. Where the browser can say when the original was really painted (Element Timing, 1.28.3) the hold ends then instead; this fixed wait is the fallback
  const HOLD_ET_MAX_MS = 250; // With Element Timing: the longest wait after the lyrics show when no paint report arrives (e.g. everything was already painted)
  const holdTimers = new WeakMap();
  const holdWatch = new WeakMap(); // lyrics container -> { stop }: the paint watch of the hold running now
  // Tells the browser to report when the first few lines of the original are painted (elementtiming attribute on the line and its first words / letters). Returns a stop function, or null where Element Timing isn't available
  function watchOriginalPaint(c, onPaint) {
    const win = c.ownerDocument.defaultView;
    try {
      if (!win || !win.PerformanceObserver || !(win.PerformanceObserver.supportedEntryTypes || []).includes('element')) return null;
      const ID = 'sko-orig', tagged = [];
      const since = win.performance.now(); // A report counts only when the paint it tells of came after the elements were tagged (below)
      let po = null, done = false;
      const stop = () => {
        done = true;
        try { if (po) po.disconnect(); } catch (e) {}
        tagged.forEach(e => { try { e.removeAttribute('elementtiming'); } catch (err) {} });
      };
      po = new win.PerformanceObserver(list => {
        if (done) return;
        if (list.getEntries().some(e => e.identifier === ID && e.startTime >= since)) { stop(); onPaint(); }
      });
      // Not buffered (1.28.7): a buffered observer is handed the reports of every earlier redraw at once (their elements are long gone), which ended the hold within a few ms, before the new original was painted (1.28.3-1.28.6)
      po.observe({ type: 'element' });
      c.querySelectorAll('.LyricsContent .line:not(.musical-line)').forEach((l, i) => {
        if (i >= 4) return;
        [l, ...Array.from(l.querySelectorAll('.word, .letter')).slice(0, 6)].forEach(e => {
          if (e.closest('.sko-box') || e.hasAttribute('elementtiming')) return;
          e.setAttribute('elementtiming', ID);
          tagged.push(e);
        });
      });
      return stop;
    } catch (e) { return null; }
  }
  function holdFresh(c) {
    clearTimeout(holdTimers.get(c));
    const prevWatch = holdWatch.get(c);
    if (prevWatch) { prevWatch(); holdWatch.delete(c); }
    togAttr(c, 'data-sko-hold', true);
    const t0 = Date.now();
    let shownAt = 0, painted = false;
    const release = () => {
      clearTimeout(holdTimers.get(c)); holdTimers.delete(c);
      const w = holdWatch.get(c); if (w) { w(); holdWatch.delete(c); }
      togAttr(c, 'data-sko-hold', false); togAttr(c, 'data-sko-rel', true); setTimeout(() => togAttr(c, 'data-sko-rel', false), 450);
    };
    // The original's own paint ends the hold (it can come while Spicy's loading screen is still up; CSS keeps the translation hidden then)
    const stopWatch = watchOriginalPaint(c, () => { painted = true; if (c.isConnected) release(); });
    if (stopWatch) holdWatch.set(c, stopWatch);
    const limit = stopWatch ? HOLD_ET_MAX_MS : HOLD_MS;
    const step = () => {
      if (!c.isConnected) { holdTimers.delete(c); const w = holdWatch.get(c); if (w) { w(); holdWatch.delete(c); } return; }
      if (painted) return;
      const lc = c.querySelector('.LyricsContent');
      const hidden = (lc && lc.classList.contains('HiddenTransitioned')) || !!c.querySelector('.LyricsSkeleton.active, .loaderContainer.active');
      const now = Date.now();
      if (hidden) shownAt = 0; else if (!shownAt) shownAt = now;
      // Released when the original is painted; else a moment after the lyrics show (limit), or after 5 seconds even if loading doesn't finish
      if ((shownAt && now - shownAt >= limit) || now - t0 > 5000) { release(); return; }
      holdTimers.set(c, setTimeout(step, 25));
    };
    step();
  }
  function applyPrefs() { docs().forEach(applyPrefsDoc); queueMetrics(); }
  // Whether gap widening applies: it is on and an engine that can translate exists (a fresh install without one keeps Spicy's gap)
  const gapActive = () => S.gapOn && usableEngines().length > 0;

  const posDone = new WeakSet();
  // New PiP (Spicy's bottom player dock): Spicy writes how far the transport row has risen (0..1, --DockLift) on the dock Header every frame; it is copied onto the lyrics area so notices rise with the dock instead of being covered
  const dockLift = new WeakMap(); // lyrics container -> { header, obs }
  const btnOf = new WeakMap(); // lyrics container -> its translate button (in the new PiP the button sits on the ContentBox, above the dock)
  // Spicy 6.5+: the toggle sits in Spicy's view controls, right after the romanization toggle. Spicy rebuilds that row (innerHTML) on every view change, so a watcher seats the button again.
  // No row (sidebar card, older or changed Spicy): the floating button is used (top right; bottom right in the card)
  const vcBtnOf = new WeakMap(); // page -> its toggle in the view controls
  const vcWatched = new WeakSet();
  let vcSeq = 0;
  // Every translate button (Spicy's rows, sidebar card, floating): press = translation on / off, Shift + press = settings, hover = its name (1.31.0)
  function wireToggle(b) {
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      hideTip();
      if (!e.shiftKey) { onToggle(); return; }
      if (panel && panel.isConnected) { closeSettings(); return; }
      openSettings();
      if (b.ownerDocument !== document) { try { window.focus(); } catch (x) {} } // Pressed in PiP: the panel opens in the main window
    });
    // Keeps the press from reaching Spicy's PiP / lyrics handlers underneath (a drag or seek started there can swallow the click)
    ['pointerdown', 'mousedown'].forEach(t => b.addEventListener(t, e => { e.stopPropagation(); hideTip(); if (e.shiftKey && t === 'mousedown') e.preventDefault(); })); // Shift + press would select text
    b.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') showTip(b); });
    b.addEventListener('pointerleave', hideTip);
    b.addEventListener('focus', () => { try { if (b.matches(':focus-visible')) showTip(b); } catch (e) {} });
    b.addEventListener('blur', hideTip);
  }
  // Drawn here instead of with Spicetify.Tippy: that one always lands in the main window's body (not in PiP). Same look and delay as Spicy's own
  // Where floating parts go: with one element in browser fullscreen nothing outside it is painted
  const topHost = d => { const f = d.fullscreenElement; return f && f !== d.documentElement && f !== d.body ? f : d.body; };
  let tip = null, tipT = 0, tipW = 0;
  function hideTip() { clearTimeout(tipT); clearInterval(tipW); if (tip) { tip.remove(); tip = null; } }
  function showTip(b) {
    hideTip();
    tipT = setTimeout(() => {
      if (!b.isConnected || b.hidden) return;
      const d = b.ownerDocument, win = d.defaultView;
      const name = d.createElement('div'), sub = d.createElement('div');
      tip = d.createElement('div');
      tip.className = 'sko-tip'; tip.setAttribute('aria-hidden', 'true'); // Screen readers have the button's label
      sub.className = 'sko-tip-s'; sub.textContent = ut('Shift + click: settings');
      tip.append(name, sub);
      const place = () => {
        const t = b.getAttribute('aria-label') || '';
        if (name.textContent !== t) name.textContent = t;
        const r = b.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
        const y = r.top - hh - 8 >= 8 ? r.top - hh - 8 : r.bottom + 8;
        tip.style.left = `${Math.round(Math.max(8, Math.min(win.innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
        tip.style.top = `${Math.round(y)}px`;
      };
      topHost(d).append(tip);
      place();
      // Spicy can redraw its buttons under a still mouse: no leave event comes then
      tipW = setInterval(() => { if (!b.isConnected || b.hidden || !b.matches('button:hover, button:focus-visible')) hideTip(); else place(); }, 250); // "button": in a quirks mode document (PiP can be one) a bare :hover only matches links
    }, 200);
  }
  function vcButton(d, page) {
    let b = vcBtnOf.get(page);
    if (b && b.ownerDocument === d) return b;
    b = d.createElement('button');
    b.type = 'button';
    b.id = 'SkoTranslateToggle';
    b.className = 'ViewControl ViewToggle sko-vc';
    const mask = 'sko-vcm' + (++vcSeq);
    b.innerHTML = trIcon('class="sko-vg NoFill"')
      + `<svg class="SL_KnockoutDisc sko-kd NoFill" viewBox="0 0 48 48" aria-hidden="true">${trKnock(mask)}</svg>`;
    wireToggle(b);
    vcBtnOf.set(page, b);
    return b;
  }
  // Sidebar card: one more round button in the card's button row. Its own element per card, seated by seatCc
  const ccBtnOf = new WeakMap(); // card -> its toggle in the card's button row
  const ccWatched = new WeakSet();
  function cardButton(d, card) {
    let b = ccBtnOf.get(card);
    if (b && b.ownerDocument === d) return b;
    b = d.createElement('button');
    b.type = 'button';
    b.id = 'SkoCardToggle';
    b.className = 'CardControl sko-cc';
    b.innerHTML = trIcon();
    wireToggle(b);
    ccBtnOf.set(card, b);
    return b;
  }
  // First (leftmost) of Spicy's round buttons: in the card header and in the sidebar view (expanded card) alike
  function seatCc(row, b) {
    if (b.parentElement !== row || row.firstElementChild !== b) row.insertBefore(b, row.firstChild);
  }
  function watchCc(d, card, row) {
    if (ccWatched.has(row)) return;
    ccWatched.add(row);
    try {
      const reseat = () => { const b = ccBtnOf.get(card); if (b && row.isConnected && b.dataset.want === '1') seatCc(row, b); };
      const V = d.defaultView;
      new V.MutationObserver(reseat).observe(row, { childList: true });
      new V.MutationObserver(reseat).observe(card, { attributes: true, attributeFilter: ['class'] }); // Expanded <-> collapsed moves the button
    } catch (e) {}
  }
  // Fullscreen / Cinema View: Spicy's Lyrics / Queue switch (bottom corner capsule, QueueView.ts) is rebuilt with the view controls; the toggle gets a seat of its own after the romanization seat
  const swRootOf = page => page && page.querySelector(':scope .ContentBox > .ViewSwitch');
  function swSeat(root) {
    let s = root.querySelector(':scope > .ViewSwitchSeat_Sko');
    if (!s) { s = root.ownerDocument.createElement('div'); s.className = 'ViewSwitchSeat ViewSwitchSeat_Sko'; root.appendChild(s); }
    return s;
  }
  // Right after Spicy's romanization toggle; when that is elsewhere (fullscreen seats it in the Lyrics / Queue switch), before Settings / Close
  function seatVc(row, b) {
    const rom = row.querySelector(':scope > #RomanizationToggle');
    if (rom) { if (b.parentElement !== row || b.previousElementSibling !== rom) row.insertBefore(b, rom.nextSibling); return; }
    const ref = row.querySelector(':scope > #SettingsToggle') || row.querySelector(':scope > #Close');
    if (b.parentElement !== row || (ref && b.nextElementSibling !== ref)) row.insertBefore(b, ref || null);
  }
  function watchVc(d, page, row) {
    if (vcWatched.has(row)) return;
    vcWatched.add(row);
    try {
      new d.defaultView.MutationObserver(() => { const b = vcBtnOf.get(page); if (b && row.isConnected && b.dataset.want === '1' && !swRootOf(page)) seatVc(row, b); })
        .observe(row, { childList: true });
    } catch (e) {}
  }
  function syncDockLift(d, c) {
    const page = c.closest('#SpicyLyricsPage');
    const header = d !== document && page && page.classList.contains('Exp_PopupDock') ? page.querySelector('.NowBar .CenteredView .Header') : null;
    const cur = dockLift.get(c);
    if (cur && header && cur.header === header) return;
    if (cur) { cur.obs.disconnect(); dockLift.delete(c); }
    if (!header) { c.style.removeProperty('--sko-lift'); return; }
    const copy = () => { const v = header.style.getPropertyValue('--DockLift').trim() || '0'; if (c.style.getPropertyValue('--sko-lift') !== v) c.style.setProperty('--sko-lift', v); };
    const obs = new d.defaultView.MutationObserver(copy);
    obs.observe(header, { attributes: true, attributeFilter: ['style'] });
    dockLift.set(c, { header, obs });
    copy();
  }
  function ensureUi() {
    queuePlace(); // The lyrics may have moved into or out of the sidebar
    // The translating indicator stays until translation finishes and is fully drawn (not shown for songs with nothing to translate, since translation doesn't start)
    const busy = !!(enabled && runs.has(trackUri()) && kind !== 'korean');
    // The translate button shows only for songs with lines to translate (hidden for pure Korean songs)
    const showBtn = kind === 'foreign';
    docs().forEach(d => {
      attachDoc(d); // Display settings are applied here too
      d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(c => {
        // getComputedStyle forces layout, so it is used once per container
        if (!posDone.has(c)) { posDone.add(c); try { if (d.defaultView.getComputedStyle(c).position === 'static') c.style.position = 'relative'; } catch (e) {} }
        try { syncDockLift(d, c); } catch (e) {}
        const page = c.closest('#SpicyLyricsPage');
        const shownOn = enabled && songOffUri !== curUri && !nothingFor(curUri);
        const ln = langName(S.lang);
        const btnLabel = S.ui === 'ko' ? ln + (shownOn ? ' 번역 끄기' : ' 번역 켜기') : S.ui === 'ja' ? `${ln}への翻訳を${shownOn ? 'オフ' : 'オン'}にする` : S.ui === 'es' ? `${shownOn ? 'Desactivar' : 'Activar'} traducción al ${ln}` : S.ui === 'pt-BR' ? `${shownOn ? 'Desligar' : 'Ligar'} tradução para ${ln}` : `Turn ${shownOn ? 'off' : 'on'} ${ln} translation`;
        const btnWanted = showBtn;
        // Spicy 6.5+: the toggle takes a seat in Spicy's own controls and the floating button isn't used. Where: the Lyrics / Queue switch (fullscreen, Cinema View) at its far end, the sidebar card's round buttons, else the view controls row (page, PiP)
        const card = c.closest('#SpicyLyricsNPVCard');
        const swRoot = page && !card ? swRootOf(page) : null;
        const ccRow = card && !S.cardBR ? card.querySelector('.CardControls') : null; // cardBR: the floating button, at the card's bottom right
        const vcRow = page && !card && !page.classList.contains('CardMode') ? page.querySelector('.ViewControls') : null;
        const home = swRoot ? 'sw' : ccRow ? 'cc' : vcRow ? 'vc' : '';
        const vb0 = page ? vcBtnOf.get(page) : null;
        if (home === 'sw' || home === 'vc') {
          const vb = vcButton(d, page);
          vb.dataset.want = btnWanted ? '1' : '0';
          vb.hidden = !btnWanted;
          vb.setAttribute('aria-pressed', String(shownOn));
          vb.setAttribute('aria-label', btnLabel);
          if (home === 'sw') {
            const seat = swSeat(swRoot);
            seat.classList.toggle('sko-open', btnWanted);
            if (vb.parentElement !== seat) seat.appendChild(vb);
          } else {
            if (btnWanted) seatVc(vcRow, vb);
            else if (vb.parentElement && vb.parentElement.classList.contains('ViewSwitchSeat_Sko')) vb.remove();
            watchVc(d, page, vcRow);
          }
        } else if (vb0) { vb0.dataset.want = '0'; vb0.remove(); }
        if (home !== 'sw' && page && !card) { const s0 = swRootOf(page); const os = s0 && s0.querySelector(':scope > .ViewSwitchSeat_Sko'); if (os) os.classList.remove('sko-open'); }
        const cb = card ? ccBtnOf.get(card) : null;
        if (home === 'cc') {
          const b2 = cardButton(d, card);
          b2.dataset.want = btnWanted ? '1' : '0';
          b2.hidden = !btnWanted;
          b2.classList.toggle('on', shownOn);
          b2.setAttribute('aria-pressed', String(shownOn));
          b2.setAttribute('aria-label', btnLabel);
          if (btnWanted) { seatCc(ccRow, b2); watchCc(d, card, ccRow); }
        } else if (cb) { cb.dataset.want = '0'; cb.remove(); }
        const host = (d !== document && page && page.classList.contains('Exp_PopupDock') && c.closest('.ContentBox')) || c;
        let btn = btnOf.get(c) || c.querySelector(':scope > .sko-btn');
        if (!btn) {
          btn = d.createElement('button');
          btn.className = 'sko-btn';
          btn.type = 'button';
          btn.innerHTML = trIcon();
          wireToggle(btn);
          btnOf.set(c, btn);
        }
        if (btn.parentElement !== host) host.appendChild(btn);
        if (host !== c) host.querySelectorAll(':scope > .sko-btn').forEach(b => { if (b !== btn) b.remove(); }); // A button left by a lyrics area Spicy has replaced
        btn.classList.toggle('on', shownOn);
        btn.setAttribute('aria-pressed', String(shownOn));
        btn.setAttribute('aria-label', btnLabel); // Shown on hover by wireToggle
        btn.hidden = !btnWanted || !!home; // Seated in Spicy's own controls: the floating one is not shown
        btn.classList.toggle('sko-corner', !!(card && S.cardBR));
        const wantSt = busy;
        let st = c.querySelector(':scope > .sko-status');
        if (wantSt && !st) {
          st = d.createElement('div');
          st.className = 'sko-status';
          st.setAttribute('role', 'status');
          st.innerHTML = '<span>' + ut('Translating') + '</span><span class="sko-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="sko-prog"></span>';
          c.appendChild(st);
        } else if (!wantSt && st) st.remove();
        if (st && wantSt) { const lab = st.firstElementChild, lt = ut('Translating'); if (lab && lab.textContent !== lt) lab.textContent = lt; }
        if (st && wantSt) { const p = st.querySelector('.sko-prog'); const t = progressText(trackUri()); if (p && p.textContent !== t) p.textContent = t; }
        // On failure, briefly tells in the lyrics view too (details in the status line at the bottom of the settings window)
        const wantNote = !busy && failNote && failNote.uri === trackUri() && failNote.until > Date.now() && enabled;
        let nt = c.querySelector(':scope > .sko-note');
        if (wantNote) {
          if (!nt) {
            nt = d.createElement('div'); nt.className = 'sko-note'; nt.setAttribute('role', 'status');
            nt.addEventListener('click', e => { if (!nt.classList.contains('sko-click')) return; e.preventDefault(); e.stopPropagation(); openRunLog(); });
            ['pointerdown', 'mousedown'].forEach(t => nt.addEventListener(t, e => { if (nt.classList.contains('sko-click')) e.stopPropagation(); }));
            c.appendChild(nt);
          }
          const ft = ut(failNote.text); if (nt.textContent !== ft) nt.textContent = ft;
          nt.classList.toggle('sko-click', !!failNote.log);
        } else if (nt) nt.remove();
      });
    });
  }
  // Progress next to the translating indicator (translated / to translate)
  function progressText(uri) {
    const r = runs.get(uri);
    if (!r || !r.total || r.total < 2) return '';
    return `${Math.min(r.done.size, r.total)}/${r.total}`;
  }
  let progRaf = 0;
  function queueProgress() {
    if (progRaf) return;
    progRaf = (window.requestAnimationFrame || (f => setTimeout(f, 16)))(() => {
      progRaf = 0;
      const t = progressText(trackUri());
      docs().forEach(d => d.querySelectorAll('.sko-status .sko-prog').forEach(p => { if (p.textContent !== t) p.textContent = t; }));
    });
  }
  // Translate only on the playing computer: when one computer merely controls another device via Spotify Connect, the same song isn't translated twice and tokens aren't wasted.
  // Stored on this computer only, not exported. How Spotify reports the playing device isn't confirmed, so if it can't be told it translates as usual
  const LS_ONLYHERE = 'spicy_ko2_only_here';
  let onlyHere = false;
  try { onlyHere = localStorage.getItem(LS_ONLYHERE) === '1'; } catch (e) {}
  function setOnlyHere(v) { onlyHere = !!v; try { localStorage.setItem(LS_ONLYHERE, onlyHere ? '1' : '0'); } catch (e) {} }
  let devCache = { at: 0, v: { here: null, src: '' } };
  function probeDevice() {
    if (Date.now() - devCache.at < 1500) return devCache.v;
    let v = { here: null, src: '' };
    try {
      const P = Spicetify.Platform || {};
      const holders = [['ConnectAPI.state', P.ConnectAPI && P.ConnectAPI.state], ['ConnectAPI._state', P.ConnectAPI && P.ConnectAPI._state], ['PlayerAPI._state', P.PlayerAPI && P.PlayerAPI._state]];
      outer: for (const [name, o] of holders) {
        if (!o || typeof o !== 'object') continue;
        const cs = o.connectState && typeof o.connectState === 'object' ? o.connectState : null;
        const act = o.activeDevice || (cs && cs.activeDevice) || o.currentDevice || o.device || null;
        if (act && typeof act === 'object') {
          for (const k of ['isLocal', 'is_local', 'isThisDevice', 'isCurrentDevice']) {
            if (typeof act[k] === 'boolean') { v = { here: act[k], src: `${name}.activeDevice.${k}` }; break outer; }
          }
          const own = o.localDeviceId || o.deviceId || (cs && (cs.localDeviceId || cs.deviceId)) || '';
          if (act.id && own && typeof act.id === 'string' && typeof own === 'string') { v = { here: act.id === own, src: `${name}.activeDevice.id` }; break outer; }
        }
      }
    } catch (e) {}
    devCache = { at: Date.now(), v };
    return v;
  }
  // true only when sure this computer isn't the playing device (false if unknown = translate as usual)
  const deviceBlocks = () => onlyHere && probeDevice().here === false;
  let devNoted = '';
  let failNote = null, failTimer = 0;
  // The lyrics view shows only a short reason such as "Could not translate · usage limit exceeded" (details in the settings status line)
  function showFail(uri, short) {
    short = String(short || '').slice(0, 30);
    // Stays 10 s so there is time to click it and open the failure log
    failNote = { uri, until: Date.now() + 10000, text: 'Couldn’t translate' + (short ? ' · ' + short : ''), log: true };
    clearTimeout(failTimer);
    failTimer = setTimeout(() => { failNote = null; ensureUi(); }, 10100);
    ensureUi();
  }
  // Why each line stayed untranslated in this run, kept per song for the failure log: { tries: requests that held the line, why: last reason, ai: what the AI sent for it }
  const lineTrace = new Map();
  const traceOf = uri => { let m = lineTrace.get(uri); if (!m) lineTrace.set(uri, m = new Map()); return m; };
  const traceTry = (uri, chunk) => { const m = traceOf(uri); chunk.forEach(k => { const t = m.get(k) || { tries: 0, why: '', ai: '', sent: null, keep: false }; t.tries++; m.set(k, t); }); };
  // keep: the AI left the line as is and it needs no more asking (Korean with one English word etc.); not a failure
  const traceAi = (uri, src, v) => { const t = traceOf(uri).get(src); if (t) t.sent = String(v).slice(0, 400); } // What the AI sent for the line, before cleanup
  const traceWhy = (uri, src, why, ai, keep) => { const t = traceOf(uri).get(src); if (t) { t.why = why; t.keep = !!keep; if (ai != null) t.ai = String(ai).slice(0, 160); } };
  function redactKeys(text) {
    let t = String(text || '');
    const ids = new Set([...(S.custom || []).map(c => c.id), ...(Array.isArray(S.order) ? S.order : [])]);
    ids.forEach(id => { try { keysOf(id).forEach(k => { if (k && k.length >= 6) t = t.split(k).join('••••'); }); } catch (e) {} });
    return t.replace(/\b(AIza[\w-]{20,}|sk-[\w-]{12,})/g, '••••').replace(/([?&](?:key|api_key|token)=)[^&\s]+/gi, '$1••••').replace(/(Bearer\s+)[\w.~+/-]+/gi, '$1••••');
  }
  // lines (optional): untranslated lines [{ src, why, tries, ai }], n: how many in all (a partial failure has no error text).
  // Translation log window
  const sumReqs = e => e.reqs.reduce((a, r) => ({ tin: a.tin + (r.tin || 0), tout: a.tout + (r.tout || 0), est: a.est || !!r.est, ms: a.ms + (r.ms || 0), att: a.att + (r.att || 1) }), { tin: 0, tout: 0, est: false, ms: 0, att: 0 });
  const lastModelOf = e => { const r = e.reqs.slice().reverse().find(x => x.model); return r ? r.model : ''; };
  // Language name as stored in a log entry (English name) → shown in the UI language
  const langLabelOf = name => { const k = Object.keys(LANG_INFO).find(x => LANG_INFO[x].name === name); return k ? langName(k) : name; };
  const kTok = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n || 0));
  // Plain-text report of an entry (English labels), for pasting when asking for help
  function logReport(e, all) {
    const sm = sumReqs(e), m = lastModelOf(e);
    const out = [
      `${e.title || '?'}${e.artist ? ' — ' + e.artist : ''}  [${new Date(e.time).toLocaleString()}]`,
      `Version ${e.ver} · style ${styleName(e.style) || e.style || '-'} · model ${m ? m : '-'} · language ${e.lang}`,
      `${e.kind} · ${e.status}${e.kind === 'translate' ? ` · ${e.done}/${e.todo} lines translated${e.nfail ? `, ${e.nfail} failed` : ''}` : ''}`,
      `Requests ${e.reqs.length} (${sm.att} attempts) · tokens in ${sm.tin} / out ${sm.tout}${sm.est ? ' (estimated)' : ''} · ${(sm.ms / 1000).toFixed(1)} s`
    ];
    e.reqs.forEach((r, i) => out.push(`  ${i + 1}. ${r.kind}${r.round ? ' retry ' + r.round : ''} · ${r.n} lines · ${((r.ms || 0) / 1000).toFixed(1)} s · in ${r.tin} out ${r.tout}${r.est ? '~' : ''} · ${r.ok ? 'ok' : 'FAILED ' + r.err}`));
    if (e.errs && e.errs.length) out.push('Errors:', ...e.errs.map(x => '  ' + x));
    if (e.failed && e.failed.length) out.push(`Failed lines (${e.nfail}):`, ...e.failed.map(l => `  - "${l.src}" — ${l.why}${l.tries ? `, asked ${l.tries}x` : ''}${l.ai ? `, AI sent: "${l.ai}"` : ''}`));
    if (e.changed && e.changed.length) out.push('Lines changed by cleanup (AI sent → shown):', ...e.changed.map(l => `  - "${l.src}": ${l.ai} → ${l.shown}`));
    if (all && e.lines && e.lines.length) out.push('All lines (original / AI sent / shown):', ...e.lines.map(l => `${l[0]}\n  AI: ${l[2] || l[1] || '-'}\n  Shown: ${l[1] || '-'}`));
    return out.join('\n');
  }
  function openRunLog() {
    closeSettings(); // The panel would lie over the window
    const two = n => String(n).padStart(2, '0');
    const clock = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
    const CHIP = { ok: ['Done', 'ok'], partial: ['Partly failed', 'warn'], fail: ['Failed', 'bad'], cancelled: ['Cancelled', ''], running: ['Running', ''] };
    const KIND = { translate: 'Translation', review: 'Review', line: 'One line' };
    const list = h('div', { class: 'sko-lgs' });
    const copyOf = async (txt) => toast((await copyText(txt)) ? 'Copied' : 'Couldn’t copy');
    const rowOf = e => {
      const sm = sumReqs(e), m = lastModelOf(e), chip = CHIP[e.status] || CHIP.ok;
      const info = (k, v) => h('span', null, h('span', { class: 'sko-lg-k' }, ut(k) + ' '), v);
      const body = h('div', { class: 'sko-lg-body' },
        h('div', { class: 'sko-lg-meta' }, info('Version', e.ver), ' · ', info('Style', ut(styleName(e.style) || e.style || '-')), ' · ', info('Model', m ? modelLabel(m) : '-'), ' · ', info('Language', langLabelOf(e.lang))),
        h('div', { class: 'sko-lg-meta' }, info('Requests', `${e.reqs.length}`), ' · ', info('Tokens', `${kx('in', '입력', { ja: '入力', es: 'entrada', 'pt-BR': 'entrada' })} ${kTok(sm.tin)} / ${kx('out', '출력', { ja: '出力', es: 'salida', 'pt-BR': 'saída' })} ${kTok(sm.tout)}${sm.est ? ' ' + ut('(estimated)') : ''}`), ' · ', info('Time', `${(sm.ms / 1000).toFixed(1)} s`),
          e.kind === 'translate' ? h('span', null, ' · ', info('Lines', `${e.done}/${e.todo}`)) : null),
        ...e.reqs.map((r, i) => h('div', { class: 'sko-lg-req' + (r.ok ? '' : ' bad') },
          `${i + 1}. ${ut(KIND[r.kind] || r.kind)}${r.round ? ' · ' + ut(`retry ${r.round}`) : ''} · ${ut(`${r.n} ${pl(r.n, 'line', 'lines')}`)} · ${((r.ms || 0) / 1000).toFixed(1)} s · ${kTok(r.tin)}/${kTok(r.tout)}${r.est ? '~' : ''}${r.ok ? '' : ' · ' + ut(r.err)}`)),
        e.errs && e.errs.length ? h('div', { class: 'sko-lg-sec' }, h('div', { class: 'sko-lg-h' }, ut('Errors')), ...e.errs.map(x => h('div', { class: 'sko-log-e' }, ut(x)))) : null,
        e.failed && e.failed.length ? h('div', { class: 'sko-lg-sec' }, h('div', { class: 'sko-lg-h' }, ut(`${e.nfail} ${pl(e.nfail, 'line', 'lines')} couldn’t be translated`)),
          ...e.failed.map(l => h('div', { class: 'sko-log-ln' }, h('div', { class: 'sko-log-src' }, l.src),
            h('div', { class: 'sko-log-why' }, ut(l.why) + (l.tries ? ' · ' + ut(`asked ${l.tries} ${pl(l.tries, 'time', 'times')}`) : '')),
            l.ai ? h('div', { class: 'sko-log-ai' }, ut('AI sent:') + ' ' + l.ai) : null)),
          e.nfail > e.failed.length ? h('div', { class: 'sko-log-more' }, ut(`and ${e.nfail - e.failed.length} more`)) : null) : null,
        e.changed && e.changed.length ? h('details', { class: 'sko-lg-sec' }, h('summary', { class: 'sko-lg-h' }, ut('Lines the cleanup changed (AI sent → shown)') + ` (${e.changed.length})`),
          ...e.changed.map(l => h('div', { class: 'sko-log-ln' }, h('div', { class: 'sko-log-src' }, l.src), h('div', { class: 'sko-log-ai' }, ut('AI sent:') + ' ' + l.ai), h('div', { class: 'sko-log-ai' }, ut('Shown:') + ' ' + l.shown)))) : null,
        e.lines && e.lines.length ? h('details', { class: 'sko-lg-sec' }, h('summary', { class: 'sko-lg-h' }, ut('All lyrics and translations') + ` (${e.lines.length})`),
          h('div', { class: 'sko-lg-all' }, ...e.lines.map(l => h('div', { class: 'sko-log-ln' + (l[2] ? ' diff' : '') }, h('div', { class: 'sko-log-src' }, l[0]),
            h('div', null, l[1] || h('span', { class: 'sko-log-why' }, ut('(no translation)'))), l[2] ? h('div', { class: 'sko-log-ai' }, ut('AI sent:') + ' ' + l[2]) : null)))) : null,
        h('div', { class: 'sko-log-foot' }, e.lines && e.lines.length ? h('button', { class: 'sko-b', type: 'button', onclick: () => copyOf(logReport(e, true)) }, ut('Copy with all lines')) : null, h('button', { class: 'sko-b', type: 'button', onclick: () => copyOf(logReport(e)) }, ut('Copy this one'))));
      return h('details', { class: 'sko-lge' },
        h('summary', null, h('span', { class: 'sko-lg-t' }, clock(e.time)), h('span', { class: 'sko-lg-s' }, [e.title, e.artist].filter(Boolean).join(' — ') || ut('Unknown song')),
          h('span', { class: 'sko-lg-chip ' + chip[1] }, ut(chip[0])), h('span', { class: 'sko-lg-meta' }, `${styleName(e.style) ? ut(styleName(e.style)) : ''}${m ? ' · ' + modelLabel(m) : ''} · ${kTok(sm.tin)}/${kTok(sm.tout)}${sm.est ? '~' : ''}`)),
        body);
    };
    runLog.forEach(e => list.append(rowOf(e)));
    if (!runLog.length) list.append(h('div', { class: 'sko-log-empty' }, ut('No translations recorded yet')));
    const copy5 = h('button', { class: 'sko-b', type: 'button', onclick: () => copyOf(`Spicy Lyrics Translate ${VERSION}\n\n` + runLog.slice(0, 5).map(e => logReport(e)).join('\n\n====\n\n')) }, ut('Copy last 5'));
    // Whole-song lyrics (every line, Korean-only included) of each logged song as a file the comparison tool can read as its song source
    const saveLy = h('button', { class: 'sko-b', type: 'button', onclick: async () => {
      const seen = new Set(), songs = [];
      runLog.forEach(e => { if (e.kind === 'translate' && e.lines && e.lines.length && !seen.has(e.uri)) { seen.add(e.uri); songs.push({ uri: e.uri, title: e.title, artist: e.artist, pairs: e.lines.map(l => [l[0], l[1]]) }); } });
      if (!songs.length) { toast(kx('No lyrics saved yet (only the newest 20 translations keep them)', '저장된 가사가 없어요 (최근 20개 번역만 가사를 보관해요)')); return; }
      const r = await saveBackup(`spicy-ko-lyrics-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'spicy-ko-lyrics', version: VERSION, translations: songs }));
      const msg = (r === 'file' ? kx('Saved', '저장했어요') : r === 'clip' ? kx('Copied to the clipboard', '클립보드에 복사했어요') : r === 'cancel' ? '' : kx('Couldn’t save', '저장하지 못했어요'));
      if (msg) toast(msg);
    } }, ut('Save lyrics file'));
    let armT = 0;
    const clear = h('button', { class: 'sko-b', type: 'button' }, ut('Clear all'));
    clear.addEventListener('click', () => {
      if (!clear.dataset.armed) { clear.dataset.armed = '1'; clear.textContent = ut('Press again to clear'); armT = setTimeout(() => { delete clear.dataset.armed; clear.textContent = ut('Clear all'); }, 3500); return; }
      clearTimeout(armT); runLog.length = 0; try { localStorage.removeItem(RUNLOG_KEY); } catch (e) {}
      list.textContent = ''; list.append(h('div', { class: 'sko-log-empty' }, ut('No translations recorded yet'))); copy5.disabled = clear.disabled = true; toast('Cleared');
    });
    if (!runLog.length) copy5.disabled = clear.disabled = true;
    const content = h('div', { class: 'sko-log' },
      h('div', { class: 'sko-log-s' }, ut('Every translation: version, style, model, tokens and failures. Kept after restart (last 50), never in backups. API keys are hidden.')),
      list, h('div', { class: 'sko-log-foot' }, clear, copy5, saveLy));
    try { Spicetify.PopupModal.display({ title: ut('Translation log'), content, isLarge: true }); } catch (e) {}
  }

  // Font size / brightness measuring.
  // Translation size is set by CSS in proportion to the line's lyric size (--sko-size); only brightness is measured here: the brightness inactive (not yet sung) lyrics are actually seen at = text-shadow alpha x line opacity (word-synced lines only)
  function toneOf(d, c, state) {
    const view = d.defaultView;
    const line = c.querySelector('.line.' + state + ':not(.musical-line):not(.bg-line)');
    if (!line || line.matches(':hover')) return 0;
    try { if (line.getAnimations && line.getAnimations().length) return 0; } catch (e) {}
    const el = line.querySelector('.word, .letter');
    if (!el) return null; // Line-synced and Static lyrics have no words; the CSS default (same as word-synced) is used
    const m = (view.getComputedStyle(el).textShadow || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return 0;
    const p = m[1].split(',').map(x => parseFloat(x));
    const a = p.length >= 4 ? p[3] : 1;
    const op = parseFloat(view.getComputedStyle(line).opacity);
    const E = a * op;
    return isFinite(E) && E > 0.04 && E < 0.9 ? { E, a } : null;
  }
  function measureContent(d, c) {
    const setIf = (k, v) => { const cur = parseFloat(c.style.getPropertyValue(k)) || 0; if (Math.abs(v - cur) > 0.004) c.style.setProperty(k, v.toFixed(3)); };
    // Not-yet-sung line: E = brightness actually seen (inactive-line translation tone), a = alpha of the unsung glyph itself (active-line translation tone)
    const n = toneOf(d, c, 'NotSung');
    if (n) { setIf('--sko-Em', n.E); setIf('--sko-Ea', n.a); }
    // Sung line: brightness actually seen (past-line translation tone)
    const s = toneOf(d, c, 'Sung');
    if (s) setIf('--sko-Es', s.E);
  }
  // One ResizeObserver per document (main / PiP) watches lyrics-area size; vanished areas are unobserved (else the DOM stays)
  const roRecs = new Set();
  function pruneRos() {
    roRecs.forEach(rec => {
      let gone = false;
      try { gone = !rec.doc.defaultView || rec.doc.defaultView.closed; } catch (e) { gone = true; }
      rec.els.forEach(el => { if (gone || !el.isConnected) { try { rec.ro.unobserve(el); } catch (e) {} rec.els.delete(el); } });
      if (gone) { try { rec.ro.disconnect(); } catch (e) {} roRecs.delete(rec); }
    });
  }
  function watchContent(d, c) {
    if (watched.has(c)) return;
    watched.add(c);
    const View = d.defaultView;
    if (!View || !View.ResizeObserver) return;
    let rec = null;
    roRecs.forEach(r => { if (r.doc === d) rec = r; });
    if (!rec) { rec = { doc: d, ro: new View.ResizeObserver(() => queueMetrics()), els: new Set() }; roRecs.add(rec); ros.push(rec.ro); }
    rec.ro.observe(c); rec.els.add(c);
    pruneRos();
  }
  // Measuring forces layout, so only when needed: size or settings changed (force), else once every few seconds
  let metricsAt = 0, metricsForce = true;
  const METRICS_EVERY = 5000;
  function syncMetrics(force) {
    const now = Date.now();
    if (!force && !metricsForce && now - metricsAt < METRICS_EVERY) return;
    metricsAt = now; metricsForce = false;
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .LyricsContainer .LyricsContent').forEach(c => {
      try { measureContent(d, c); watchContent(d, c); } catch (e) {}
    }));
  }
  let metricsRaf = 0;
  function queueMetrics() {
    metricsForce = true;
    if (metricsRaf) return;
    metricsRaf = (window.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { metricsRaf = 0; syncMetrics(true); });
  }
  // Brightness is set before the first translation box attaches, to avoid flicker
  function ensureMetrics(el) {
    const c = el.closest('.LyricsContent');
    if (!c) return;
    if (!c.style.getPropertyValue('--sko-Em') || !c.style.getPropertyValue('--sko-Ea')) { try { measureContent(el.ownerDocument, c); } catch (e) {} }
    watchContent(el.ownerDocument, c);
  }

  // Reading lyrics stored by Spicy Lyrics.
  // When Spicy receives lyrics it stores the whole song in Cache Storage (SpicyLyrics_LyricsStore_*) before drawing (user-uploaded TTML is read via window.SpicyLyrics). So the whole song, including lines not on screen, can be translated at once before drawing
  let storeNames = [];
  async function spicyCachedLyrics(uri) {
    try {
      const mgr = window.SpicyLyrics?.db?.objectStores?.lyricsStore?.manager;
      if (mgr && typeof mgr.get === 'function') {
        const local = await mgr.get(uri);
        if (local) return local;
      }
    } catch (e) {}
    try {
      const id = String(uri).split(':')[2] || '';
      if (!id || !window.caches) return null;
      if (!storeNames.length) storeNames = (await caches.keys()).filter(n => /^SpicyLyrics_LyricsStore/.test(n));
      for (const n of storeNames) {
        const res = await (await caches.open(n)).match('/' + id);
        if (!res) continue;
        const w = await res.json();
        if (w && w.Content && typeof w.Content === 'object' && (!w.ExpiresAt || w.ExpiresAt > Date.now())) return w.Content;
      }
    } catch (e) {}
    return null;
  }

  // Same as Spicy's line text choice (PickDisplayText)
  const hasTxt = v => typeof v === 'string' && v.replace(ZW, '').trim() !== '';
  // Romanization if its display is on and it exists, else the source; if the source is empty, romanization; if neither, empty
  const pickTxt = (e, roman) => {
    const o = e && e.Text, r = e && e.TransliteratedText;
    if (roman && r !== undefined) return r;
    return hasTxt(o) || !hasTxt(r) ? (o == null ? '' : o) : r;
  };
  // Joins syllables into one line (a space between words unless IsPartOfWord)
  function sylJoin(syls, roman) {
    const arr = (syls || []).filter(y => hasTxt(y && y.Text) || hasTxt(y && y.TransliteratedText));
    let s = '';
    arr.forEach((y, i) => { s += pickTxt(y, roman) + (i < arr.length - 1 && !y.IsPartOfWord ? ' ' : ''); });
    return s;
  }
  // Stored lyrics (Syllable / Line / Static) → line list. k: source, a: text seen when romanization is shown, t: start time (s)
  function lyricLines(data) {
    const out = [];
    if (!data || typeof data !== 'object') return out;
    const add = (orig, roman, t) => {
      const k = norm(orig);
      if (!k) return;
      const a = norm(roman);
      out.push({ k, a: a && a !== k ? a : '', t: Number(t) || 0 });
    };
    if (Array.isArray(data.Lines)) {
      data.Lines.forEach(l => add(pickTxt(l, false), pickTxt(l, true), 0));
    } else if (Array.isArray(data.Content)) {
      data.Content.forEach(l => {
        if (!l) return;
        if (l.Lead && Array.isArray(l.Lead.Syllables)) {
          add(sylJoin(l.Lead.Syllables, false), sylJoin(l.Lead.Syllables, true), l.Lead.StartTime);
          (Array.isArray(l.Background) ? l.Background : []).forEach(bg => {
            if (bg && Array.isArray(bg.Syllables)) add(sylJoin(bg.Syllables, false), sylJoin(bg.Syllables, true), bg.StartTime != null ? bg.StartTime : l.Lead.StartTime);
          });
        } else if (l.Text !== undefined || l.TransliteratedText !== undefined) {
          add(pickTxt(l, false), pickTxt(l, true), l.StartTime);
        }
      });
    }
    return out;
  }
  function setLyrics(uri, data) {
    const lines = lyricLines(data);
    const keys = [], keySet = new Set(), alias = new Map();
    lines.forEach(l => {
      if (!keySet.has(l.k)) { keySet.add(l.k); keys.push(l.k); }
      if (l.a && !alias.has(l.a)) alias.set(l.a, l.k);
    });
    lyr = { uri, lines, keys, keySet, alias };
  }

  // Screen display.
  // Motion (1.26.0): translations coming and going must not make the lyrics jump.
  // Spicy's romanization toggle (LyricsVirtualizer.romanizationToggled) keeps the line being read in place and lets the other rows glide (0.5s cubic-bezier(0.22, 1, 0.36, 1)). That method is private, so the same is done from outside:
  // 1) before translation boxes change (renderMounted / clearAll / the on-off switch) each mounted row's start (the translateY Spicy writes on the row wrapper) and the scroll position are remembered
  // 2) right after the virtual list lays rows out again (a MutationObserver sees its style writes before painting) scrollTop moves by what the anchor row's start changed minus what the list already corrected, so the anchor (line being sung, else the middle line) stays put
  // 3) every other row glides from where it was to its new place (see glideRows). A row Spicy glides itself (data-glide: Smooth Scrolling / Bloom) gets only the part the scroll change added
  // Only layout numbers are used, nothing is measured during the pass, so motion in flight (Spicy's ripple, an earlier glide) can't disturb it. While Spicy or the user is scrolling, nothing is done
  const GLIDE_MS = 500, GLIDE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'; // Spicy's LAYOUT_GLIDE_MS / LAYOUT_GLIDE_EASING
  const rowStart = w => { const m = w && w.style ? /translateY\((-?[\d.]+)px\)/.exec(w.style.transform || '') : null; return m ? parseFloat(m[1]) : null; };
  const scrollSeen = new WeakMap(); // scroll element -> { at: time of the last scroll not made here, self: the scrollTop last set / seen here }
  const moveJobs = new WeakMap(); // lyrics container -> the job being watched (one at a time)
  let moveBatch = null; // open while a batch of box changes runs: lyrics container -> job (captured at the first change)
  let openUntil = 0; // While translation has just been switched on: the boxes made now open with the entrance motion
  function watchScroll(sc) {
    let rec = scrollSeen.get(sc);
    if (rec) return rec;
    rec = { at: 0, self: -1e9 };
    scrollSeen.set(sc, rec);
    try { sc.addEventListener('scroll', () => { if (Math.abs(sc.scrollTop - rec.self) > 1.5) rec.at = Date.now(); }, { passive: true }); } catch (e) {}
    return rec;
  }
  function moveCapture(c) {
    if (!moveBatch || moveBatch.has(c)) return;
    moveBatch.set(c, null);
    try {
      const old = moveJobs.get(c);
      if (old) old.stop();
      const win = c.ownerDocument.defaultView;
      const sc = c.querySelector('.LyricsContent .simplebar-content-wrapper') || c.querySelector('.LyricsContent');
      if (!win || !sc || typeof win.MutationObserver !== 'function') return;
      const seen = watchScroll(sc);
      if (Date.now() - seen.at < 150) return; // A scroll is in flight
      const sr = sc.getBoundingClientRect();
      if (!sr.height) return;
      const mid = sr.top + sr.height / 2;
      const rows = [];
      let anchor = null, best = Infinity;
      c.querySelectorAll('.LyricsContent .line').forEach(l => {
        const w = l.parentElement;
        if (!w || !w.hasAttribute('data-index')) return;
        const st = rowStart(w);
        if (st === null) return;
        const row = { w, l, s: st };
        rows.push(row);
        const r = w.getBoundingClientRect();
        if (r.bottom <= sr.top || r.top >= sr.bottom) return; // Not on screen: can't be the anchor
        const score = l.classList.contains('Active') && !l.classList.contains('bg-line') ? -1 : Math.abs((r.top + r.bottom) / 2 - mid);
        if (score < best) { best = score; anchor = row; }
      });
      if (!anchor) return;
      anchor.h = anchor.l.offsetHeight;
      // What follows the list (credits): only if on screen now
      const tail = [];
      c.querySelectorAll('.LyricsContent ' + SCROLL_SEL + ' > *').forEach(el => {
        if (el.classList.contains('VirtualLyricsContainer') || ownEl(el)) return;
        const r = el.getBoundingClientRect();
        if (r.height && r.bottom > sr.top && r.top < sr.bottom) tail.push({ el, top: r.top });
      });
      moveBatch.set(c, { c, win, sc, seen, rows, anchor, tail, top: sc.scrollTop });
    } catch (e) {}
  }
  // Rows glide on the line's own `translate` as a plain (replacing) animation, so the compositor runs it. (1.26.0 used an additive transform on the wrapper; it can't leave the main thread and stuttered when that was busy.)
  // A glide still running when the next starts (Spicy can place rows in two passes) is taken over from where it is now. Positions are read first for all rows, then changed
  const glides = new WeakMap(); // line -> its running glide
  function glideRows(win, items) { // items: { el, from }: how far (px) from its new place the element starts
    if (!items.length) return;
    const cur = items.map(it => {
      const a = glides.get(it.el);
      if (!a || a.playState !== 'running') return 0;
      const m = /^(-?[\d.e+-]+)px\s+(-?[\d.e+-]+)px/.exec(win.getComputedStyle(it.el).translate || '');
      return m ? parseFloat(m[2]) || 0 : 0;
    });
    items.forEach((it, i) => {
      try {
        const old = glides.get(it.el);
        if (old) { glides.delete(it.el); old.cancel(); }
        const from = it.from + cur[i];
        if (Math.abs(from) < 0.5) return;
        const a = it.el.animate([{ translate: `0px ${from.toFixed(2)}px` }, { translate: '0px 0px' }], { duration: GLIDE_MS, easing: GLIDE_EASE });
        glides.set(it.el, a);
        a.finished.then(() => { if (glides.get(it.el) === a) glides.delete(it.el); }, () => {});
      } catch (e) {}
    });
  }
  const willMove = el => { if (moveBatch && el) { const c = el.closest ? el.closest('.LyricsContainer') : null; if (c) moveCapture(c); } };
  const moveBegin = () => (moveBatch ? null : (moveBatch = new Map()));
  function moveEnd(batch) {
    if (!batch) return;
    moveBatch = null;
    batch.forEach(job => { if (job) { try { moveWatch(job); } catch (e) {} } });
  }
  function moveWatch(job) {
    const { c, win, sc, seen, rows, anchor, tail } = job;
    const still = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const canAdd = !!(win.KeyframeEffect && 'composite' in win.KeyframeEffect.prototype); // only for what follows the list (below)
    let until = Date.now() + 320, stopped = false;
    const slide = (el, from) => { try { el.animate([{ transform: `translateY(${from.toFixed(2)}px)` }, { transform: 'translateY(0px)' }], { duration: GLIDE_MS, easing: GLIDE_EASE, composite: 'add' }); } catch (e) {} };
    // Spicy aims at the active line again one frame later (_scrollToIndexWithRetry), unless the scroll moved meanwhile. When its first aim was already the held place there was nothing to correct,
    // so the second one (centering the line at its new height) painted a jump of half the height change (1.29.1: seen with Spicy's own gap). It is undone in the same frame, before painting.
    // Only that exact move is undone: an instant scroll, the same active line, the size of half its height change; anything else is the user's or Spicy's own scroll
    const h0 = anchor.h;
    let held = 0;
    const holdOn = () => {
      if (held) return;
      held = Date.now() + 90;
      const check = () => {
        if (Date.now() > held || !anchor.l.isConnected || !anchor.l.classList.contains('Active') || moveBatch || (moveJobs.get(c) && moveJobs.get(c) !== job)) return;
        const off = sc.scrollTop - job.top;
        if (Math.abs(off) > 1.5) {
          if (sc.classList.contains('InstantScroll') && Math.abs(Math.abs(off) - Math.abs(anchor.l.offsetHeight - h0) / 2) <= 2) { sc.scrollTop = job.top; seen.self = sc.scrollTop; }
          return;
        }
        win.requestAnimationFrame(check);
      };
      win.requestAnimationFrame(check);
    };
    const mo = new win.MutationObserver(() => {
      if (stopped) return;
      if (Date.now() > until || !anchor.w.isConnected) { job.stop(); return; }
      const a1 = rowStart(anchor.w);
      if (a1 === null) { job.stop(); return; }
      const next = [];
      let changed = Math.abs(a1 - anchor.s) >= 0.5;
      rows.forEach(r => {
        const s1 = r.w.isConnected ? rowStart(r.w) : null;
        next.push(s1);
        if (s1 !== null && Math.abs(s1 - r.s) >= 0.5) changed = true;
      });
      if (!changed) return; // The styles changed for another reason (Spicy's ripple, gap padding)
      // Hold the anchor: what its start moved minus what the list already moved the scroll by itself
      const need = (a1 - anchor.s) - (sc.scrollTop - job.top);
      if (Math.abs(need) >= 0.5) sc.scrollTop += need;
      const now = sc.scrollTop, dS = now - job.top;
      job.top = now; seen.self = now;
      const items = [];
      rows.forEach((r, i) => {
        const s1 = next[i];
        if (s1 === null) return;
        const d = s1 - r.s;
        r.s = s1;
        if (still) return;
        const shift = r.w.dataset.glide === '1' ? -dS : d - dS; // how far the row jumped on screen in this pass
        if (Math.abs(shift) >= 0.5 && r.l.isConnected) items.push({ el: r.l, from: -shift });
      });
      holdOn();
      // What follows the list (credits; one or two elements): Spicy's ripple writes their translate, so they keep the additive transform
      if (!still && canAdd && tail.length) {
        const gliding = rows.some(r => r.w.dataset.glide === '1'); // Spicy glides what follows the list itself then
        tail.forEach(t => {
          if (!t.el.isConnected) return;
          const top = t.el.getBoundingClientRect().top;
          if (!gliding && Math.abs(top - t.top) >= 0.5) slide(t.el, t.top - top);
          t.top = top;
        });
      }
      glideRows(win, items);
      until = Math.min(until, Date.now() + 90); // a second pass can follow in the next frames (rows mounting after the scroll moved); then done
    });
    const timer = setTimeout(() => job.stop(), 340);
    job.stop = () => { if (stopped) return; stopped = true; try { mo.disconnect(); } catch (e) {} clearTimeout(timer); if (moveJobs.get(c) === job) moveJobs.delete(c); };
    moveJobs.set(c, job);
    rows.forEach(r => { try { mo.observe(r.w, { attributes: true, attributeFilter: ['style'] }); } catch (e) {} });
  }

  // Translation off is the container's data-sko-off: the boxes stay in their lines and collapse (CSS), so switching on just opens them again (1.28.0, like Spicy's romanization row)
  function setOffAttr(off) {
    offFlag = off;
    docs().forEach(applyPrefsDoc);
  }
  function boxOf(el) {
    for (let n = el.lastElementChild; n; n = n.previousElementSibling) if (n.classList.contains('sko-box') && !n.classList.contains('sko-out')) return n;
    return null;
  }
  // fade: when switching off, boxes on screen give up their space at once and only their glyphs fade out while the rows glide, like Spicy's romanization row closing (Mixed.css: height 0 at once, opacity 0.12s ease-out, transform 0.3s)
  const OUT_MS = 300;
  function clearAll(fade) {
    let any = false;
    const batch = moveBegin();
    try {
      docs().forEach(d => {
        const vh = d.defaultView ? d.defaultView.innerHeight : 0;
        const still = !fade || !d.defaultView || (d.defaultView.matchMedia && d.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches);
        // Read every box position first, then change them: a read after a change makes the browser lay the lyrics out again per box (1.26.0 alternated and the screen stopped for a moment on switching off)
        const todo = [];
        d.querySelectorAll('.sko-box').forEach(b => {
          const line = b.parentElement;
          if (b.classList.contains('sko-out')) { if (!fade) todo.push({ b, gone: true }); return; }
          willMove(line);
          let out = false;
          if (!still && b.dataset.ko && line) { const r = b.getBoundingClientRect(); out = r.height > 0 && r.bottom > 0 && r.top < vh; }
          todo.push({ b, line, out });
        });
        todo.forEach(({ b, line, out, gone }) => {
          if (gone) { b.remove(); return; }
          if (out) { b.className = 'sko-box sko-out'; setTimeout(() => { try { b.remove(); } catch (e) {} }, OUT_MS + 20); }
          else b.remove();
          any = true;
          // Even when only translation is removed (re-translation, deletion, off), lines continue as box-less lines so the gap doesn't suddenly narrow (CSS decides whether it shrinks: only with gap widening on and a usable engine)
          if (line && line.classList.contains('line')) setPlain(line, true);
        });
      });
    } finally { moveEnd(batch); }
    return any;
  }
  const lookup = key => curMap.get(key) || (lyr.alias.size && lyr.alias.has(key) ? curMap.get(lyr.alias.get(key)) : '') || '';
  function noteDom(key) {
    if (domSeen.has(key)) return;
    domSeen.add(key);
    if (!lyr.lines || !(lyr.keySet.has(key) || lyr.alias.has(key))) schedule(150); // Translate separately only the lines not in the stored lyrics
  }

  // Box-less lines get sko-plain so they have the same gap between sets as translated lines (see the CSS note)
  const setPlain = (el, on) => { if (el.classList.contains('sko-plain') !== on) { willMove(el); el.classList.toggle('sko-plain', on); } };
  // Whether a background (small) lyric follows this line. In the virtual list the wrapper of the line before one has a small bottom gap (2.2px), readable even if the next line isn't attached yet; outside a virtual list, looks at the next sibling
  function preBg(el) {
    const nx = sibOf(el, 1);
    if (nx && nx.classList.contains('line')) return nx.classList.contains('bg-line');
    const w = el.parentElement;
    if (!w || w.classList.contains('VirtualLyricsContainer')) return false;
    const wn = sibOf(w, 1), nl = wn && wn.firstElementChild;
    if (nl && nl.classList && nl.classList.contains('line')) return nl.classList.contains('bg-line');
    const pb = parseFloat(w.style.paddingBottom);
    return pb > 0 && pb < 6;
  }
  // Translation box text: textContent only takes space in the line (invisible) and ::after (data-ko) draws the same text overlaid
  const setBoxText = (box, t) => { box.textContent = t; box.dataset.ko = t; };
  // Attaches a translation to one line, when the line attaches and when the translation arrives
  function renderLine(el) {
    if (!el || el.nodeType !== 1 || el.classList.contains('musical-line')) return;
    const has = boxOf(el);
    const pre = preBg(el);
    if (el.classList.contains('sko-pre') !== pre) { willMove(el); el.classList.toggle('sko-pre', pre); }
    // A line without word/letter elements is sentence-synced (Line) or Static. Marked on the line itself, also for views where the container's data-lyrics-type isn't caught (sidebar etc.), to fix the translation brightness
    const ls = !el.querySelector('.word, .letter');
    if (el.classList.contains('sko-ls') !== ls) el.classList.toggle('sko-ls', ls);
    // With translation off the line gap stays (only the translation disappears)
    if (!enabled) {
      if (has && has.classList.contains('sko-wait')) { willMove(el); has.remove(); }
      else if (has && has.className !== 'sko-box') has.className = 'sko-box'; // Its opening classes go: they would play again when it opens (the open motion is then the transition)
      setPlain(el, true);
      return;
    }
    const key = lineText(el);
    if (!key) { if (has) { willMove(el); has.remove(); } setPlain(el, true); return; }
    const ko = skipFiller(key) ? '' : lookup(key);
    if (!ko || ko.toLowerCase() === key.toLowerCase()) {
      // A line being translated gets a loading bar where the translation will go (lines shift less when it arrives, and waiting lines are visible)
      if (!ko && waitingFor(key) && !isStale(el)) {
        setPlain(el, false);
        if (has && has.classList.contains('sko-wait')) return;
        willMove(el);
        const box = has || el.ownerDocument.createElement('div');
        box.className = 'sko-box sko-wait';
        box.dataset.src = key;
        box.textContent = '';
        const sk = el.ownerDocument.createElement('span');
        sk.className = 'sko-sk';
        sk.style.width = Math.min(30, Math.max(3, Math.round(key.length * 0.42))) + 'em'; // Width estimated from the translation length
        box.appendChild(sk);
        if (!has) { ensureMetrics(el); el.appendChild(box); }
        return;
      }
      if (has) { willMove(el); has.remove(); }
      setPlain(el, true);
      if (!ko && needsTranslate(key) && !isStale(el)) noteDom(key);
      return;
    }
    setPlain(el, false);
    const shown = fmtKo(ko);
    if (has) {
      if (has.dataset.src !== key) has.dataset.src = key;
      if (has.classList.contains('sko-wait')) { willMove(el); has.className = 'sko-box sko-new sko-arr'; setBoxText(has, shown); return; } // The awaited translation arrived: fades in where the loading bar was
      if (has.textContent !== shown) { willMove(el); setBoxText(has, shown); }
      return;
    }
    ensureMetrics(el);
    const box = el.ownerDocument.createElement('div');
    box.className = Date.now() < openUntil ? 'sko-box sko-new sko-now' : isFresh(key) ? 'sko-box sko-new' : 'sko-box'; // Translation just switched on (opens at once, like the boxes already there) or just arrived: opens from under its line
    box.dataset.src = key;
    setBoxText(box, shown);
    willMove(el);
    el.appendChild(box);
  }
  // Whether this song is being translated now and this line is one to translate this time
  function waitingFor(key) {
    const run = runs.get(curUri);
    if (!run || run.over || !run.todo || trackUri() !== curUri) return false;
    return run.todo.has(key) || (lyr.alias.size > 0 && lyr.alias.has(key) && run.todo.has(lyr.alias.get(key)));
  }
  // Whether the translation just arrived (within 2 s). A line re-attaching by scrolling doesn't move; the entrance effect is only for the moment of arrival
  const fresh = new Map();
  const isFresh = key => { const t = fresh.get(key) || (lyr.alias.size && lyr.alias.has(key) ? fresh.get(lyr.alias.get(key)) : 0); return !!t && Date.now() - t < 2000; };
  function renderMounted() {
    const batch = moveBegin();
    try { mountedLines().forEach(renderLine); } finally { moveEnd(batch); }
    syncMetrics();
  }

  // Credits translation.
  // Shows the credits at the end of the lyrics (lyricist, provider, producer) in Korean; names of people and communities stay and only the leading words change.
  // Replaced from a fixed table without any request; turning the button off restores the original; phrases not in the table stay
  const CREDIT_RULES = [
    // "Written by" lists everyone who made the song (lyricists and composers), so it becomes "작사·작곡" (who is which can't be known)
    [/^(\s*)Written by\s*:?\s*/i, '$1작사·작곡: '],
    [/^(\s*)Provided by\s*:?\s*/i, '$1제공: '],
    [/^(\s*)These lyrics have been provided by our community\.?(\s*)$/i, '$1커뮤니티에서 제공한 가사$2'],
    // Made by = who made the lyrics file (TTML), Uploaded by = who uploaded it (per Spicy Lyrics source)
    [/^(\s*)Made by\b\s*:?\s*/i, '$1제작 '],
    [/^(\s*)Uploaded by\b\s*:?\s*/i, '$1업로드 '],
    // Short phrase before community lyrics lines when Spicy 6.4 'refined credits' is on
    [/^(\s*)Community lyrics(\s*)$/i, '$1커뮤니티 가사$2']
  ];
  const creditDone = new Set(); // Replaced text nodes
  const creditOrig = new WeakMap(); // text node -> original text
  // node: the text node to replace (optional). Spicy 6.4 draws the label (.CreditsLabel: "Written by") and the value separately, and in the old shape CSS adds ":" after the label,
  // so the label node is replaced without a colon (else "작사·작곡: :"). In refined credits label and value sit side by side without a colon
  function creditText(t, node) {
    for (const [re, to] of CREDIT_RULES) {
      if (!re.test(t)) continue;
      const lbl = node && node.parentElement && node.parentElement.classList.contains('CreditsLabel');
      return t.replace(re, lbl ? to.replace(/:\s*$/, '') : to);
    }
    return null;
  }
  function restoreCredits() {
    creditDone.forEach(n => {
      const o = creditOrig.get(n);
      if (n.isConnected && o != null && n.data !== o) n.data = o;
    });
    creditDone.clear();
  }
  function syncCredits() {
    creditDone.forEach(n => { if (!n.isConnected) creditDone.delete(n); });
    if (!enabled || !KO()) { if (creditDone.size) restoreCredits(); return; } // Credits text is replaced only for Korean translation
    // Also where Spicy's "Pinned Credits" setting moves the rows (1.28.7): a layer beside .LyricsContent (.LyricsPinnedCredits), or in the popup one line in the player's timeline (.TimelineCredits)
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage :is(.LyricsContent, .LyricsPinnedCredits, .TimelineCredits)').forEach(c => {
      // Doesn't look inside lyric lines (.line): lots of text, not credits
      const tw = d.createTreeWalker(c, 5, { acceptNode: n => (n.nodeType === 1 ? (n.classList.contains('line') ? 2 : 3) : 1) });
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const t = creditText(n.data, n);
        if (t == null || t === n.data) continue;
        creditOrig.set(n, n.data);
        n.data = t;
        creditDone.add(n);
      }
    }));
  }
  let creditRaf = 0;
  function queueCredits() {
    if (creditRaf) return;
    creditRaf = (window.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { creditRaf = 0; try { syncCredits(); } catch (e) {} });
  }

  // Diagnostics.
  // Collects computed values of the lyrics view to investigate display problems (translation brightness, gap) that happen only in real Spotify; no API keys or lyric text
  function diagInfo() {
    const cut = (v, n) => String(v == null ? '' : v).slice(0, n || 140);
    const out = {
      app: 'spicy-ko', version: VERSION, time: new Date().toISOString(), ua: navigator.userAgent,
      enabled, kind, status: status.text, others: otherTranslators(),
      device: (() => { const r = probeDevice(); let keys = ''; try { keys = Object.keys((Spicetify.Platform && Spicetify.Platform.ConnectAPI) || {}).slice(0, 40).join(','); } catch (e) {} return { here: r.here, src: r.src, connectKeys: keys }; })(),
      settings: {
        order: S.order, on: S.on, style: S.style, review: S.review, skipFill: S.skipFill, onlyHere,
        sizeLv: S.sizeLv, gapOn: S.gapOn, gapLv: S.gapLv, blurLv: S.blurLv, brightLv: S.brightLv,
        engines: S.custom.map(c => ({ id: c.id, type: c.type, svc: svcOf(c).id, model: c.model, keys: keysOf(c.id).length, ready: engineReady(c.id) }))
      },
      views: []
    };
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(c => {
      const W = d.defaultView, cs = el => W.getComputedStyle(el);
      const page = d.getElementById('SpicyLyricsPage');
      const v = { pip: d !== document, npv: !!c.closest('#SpicyLyricsNPVCard'), page: cut(page && page.className, 200), attrs: Array.from(c.attributes).map(a => a.name).filter(n => /^data-sko/.test(n)), vars: {}, lines: {} };
      ['--sko-size', '--sko-gb', '--sko-gt', '--sko-gs', '--sko-bright', '--sko-bright-ls', '--sko-acap', '--sko-bfloor'].forEach(k => { v.vars[k] = c.style.getPropertyValue(k); });
      const lc = c.querySelector('.LyricsContent');
      if (lc) {
        const s2 = cs(lc);
        v.content = cut(lc.className, 120);
        ['--sko-Em', '--sko-Ea', '--sko-Es', '--DefaultLyricsSize', '--Vocal-NotSung-opacity', '--Vocal-Sung-opacity', '--Vocal-Active-opacity', '--Vocal-Hover-opacity'].forEach(k => { v.vars[k] = s2.getPropertyValue(k).trim(); });
      }
      const sc = c.querySelector('.SpicyLyricsScrollContainer');
      v.type = sc ? sc.getAttribute('data-lyrics-type') : '';
      ['Active', 'NotSung', 'Sung'].forEach(st => {
        const l = c.querySelector(`.line.${st}:not(.musical-line):not(.bg-line)`);
        if (!l) return;
        const ls = cs(l), b = boxOf(l), bs = b && cs(b), w = l.querySelector('.word, .letter'), ws = w && cs(w);
        v.lines[st] = {
          cls: cut(l.className, 80), fontSize: ls.fontSize, opacity: ls.opacity, filter: ls.filter, color: ls.color, fill: ls.webkitTextFillColor,
          shadow: cut(ls.textShadow), blend: ls.mixBlendMode, paddingBottom: ls.paddingBottom, u: ls.getPropertyValue('--sko-u').trim(),
          word: ws ? { color: ws.color, fill: ws.webkitTextFillColor, shadow: cut(ws.textShadow), opacity: ws.opacity, bg: cut(ws.backgroundImage, 80) } : null,
          box: bs ? { a: bs.getPropertyValue('--sko-a').trim(), E: bs.getPropertyValue('--sko-E').trim(), o: bs.getPropertyValue('--sko-o').trim(), color: bs.color, fill: bs.webkitTextFillColor,
            shadow: cut(bs.textShadow), opacity: bs.opacity, filter: bs.filter, blend: bs.mixBlendMode, fontSize: bs.fontSize, marginTop: bs.marginTop, marginBottom: bs.marginBottom } : null
        };
      });
      v.credits = Array.from(c.querySelectorAll('.Credits, .LyricsProvider, .SongInfo')).slice(0, 4).map(e => cut(e.className, 40) + ' | ' + cut(e.textContent, 50));
      out.views.push(v);
    }));
    return out;
  }
  let renderRaf = 0;
  function queueRender() {
    if (renderRaf) return;
    renderRaf = (window.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { renderRaf = 0; renderMounted(); });
  }

  // ───────────────────────── Translation run ─────────────────────────
  async function runTranslate(uri, allTexts, todo, restore, forceReview) {
    const lang = S.lang, langG = langGen; // If the translation language is changed during translation, this result is discarded
    const run = { t: Date.now(), total: todo.length, done: new Set(), todo: new Set(todo), over: false };
    runs.set(uri, run);
    failedSongs.delete(uri);
    gen.set(uri, (gen.get(uri) || 0) + 1);
    if (uri === curUri) queueRender(); // Shows the loading bar on lines to translate right away
    let refineRec = null, refineId = '', refineLeft = false, doneMsg = '';
    setStatus('Translating…');
    ensureUi();
    let meta;
    try { meta = await prepMeta(uri, allTexts); } catch (e) { meta = songMeta(); } // Translation continues even if credits, song info or name lookup fail
    const result = new Map();
    const used = [];
    let remaining = todo.slice();
    lineTrace.delete(uri);
    const entry = newLogEntry(uri, 'translate'); // The translation log entry of this run (requests are added by callDef)
    entry.todo = todo.length;
    liveRun.set(uri, entry);
    entry.title = entry.title || meta.title || ''; entry.artist = entry.artist || meta.artist || '';
    let lastErr = '', firstWhy = ''; // The status line gets the detailed error (lastErr), the lyrics view the short reason of the first failed engine (firstWhy)
    const errs = []; // Every engine's error this time, for the translation log
    // Lines still untranslated after every engine: the source, last reason, how many requests held it and what the AI sent (at most 40)
    const keptOf = src => { const m = lineTrace.get(uri), t = m && m.get(src); return !!(t && t.keep); };
    const failedOf = () => remaining.filter(src => !keptOf(src)); // Lines the AI left as they were are not failures
    const failedLines = () => { const m = lineTrace.get(uri); return failedOf().slice(0, 40).map(src => { const t = m && m.get(src); return { src: src.slice(0, 160), why: (t && t.why) || 'Not in the answer', tries: t ? t.tries : 0, ai: t ? t.ai : '' }; }); };
    // Lines whose shown translation differs from what the AI sent beyond punctuation (a typo in "AI sent" came from the AI, one only in the shown line came from cleanup)
    const flat = x => String(x).replace(/[\s.,。…!?"'“”‘’]+/g, '');
    const changedLines = () => {
      const m = lineTrace.get(uri), list = [];
      if (m) result.forEach((ko, src) => { const t = m.get(src); if (t && t.sent != null && flat(t.sent) !== flat(ko)) list.push({ src: src.slice(0, 160), ai: t.sent, shown: ko }); });
      return list.slice(0, 40);
    };
    // Finishes this run's log entry: result, failed lines, errors
    const closeEntry = status => {
      const fl = failedOf();
      entry.status = status; entry.done = result.size; entry.nfail = fl.length;
      entry.errs = errs.map(x => redactKeys(x).slice(0, 300));
      entry.failed = fl.length && (!errs.length || result.size) ? failedLines() : null; // With an engine error the lines are not listed (every line failed for that reason)
      entry.changed = changedLines();
      // Snapshot of the whole song as this run left it: [source, shown translation, what the AI sent if different] (the saved song is overwritten by the next run)
      const mt = lineTrace.get(uri), seen = new Set(), snap = [];
      (allTexts || []).forEach(src => {
        if (seen.has(src) || snap.length >= 300) return;
        seen.add(src);
        const t = mt && mt.get(src), ko = result.get(src) || (uri === curUri && mapUri === uri ? curMap.get(src) : '') || '';
        snap.push([src.slice(0, 200), ko, t && t.sent != null && flat(t.sent) !== flat(ko) ? t.sent : '']);
      });
      entry.lines = snap;
      liveRun.delete(uri);
      saveRunLog();
    };
    // Shows each translated line as soon as it arrives
    const onPartial = (src, ko) => {
      if (!run.done.has(src)) { run.done.add(src); queueProgress(); }
      if (uri !== curUri || langG !== langGen) return;
      curMap.set(src, ko);
      if (fresh.size > 2000) fresh.clear();
      fresh.set(src, Date.now());
      queueRender();
    };
    // Final cleanup always runs, even after an unexpected error, so "Translating" doesn't stay
    try {
      for (const eng of usableEngines()) {
        if (!remaining.length) break;
        if (cool[eng] && cool[eng].until > Date.now()) { lastErr = lastErr || cool[eng].msg; firstWhy = firstWhy || cool[eng].why || ''; errs.push(cool[eng].msg); continue; }
        try {
          const out = await engineFn(eng)(remaining, allTexts, onPartial, meta, uri);
          let got = 0;
          out.forEach((ko, src) => { if (!result.has(src)) { result.set(src, ko); got++; } });
          if (got) used.push(eng);
          remaining = remaining.filter(t => !result.has(t));
        } catch (e) {
          lastErr = `${engLabel(eng)}: ${(e && e.message) || e}`;
          errs.push(lastErr);
          const why = briefReason(e);
          firstWhy = firstWhy || why;
          // If the server gave a wait time, rests that long (10 s to 5 min), else 60 s
          const wait = e && e.retryMs ? Math.min(300000, Math.max(10000, e.retryMs + 1000)) : 60000;
          cool[eng] = { until: Date.now() + wait, msg: lastErr, why };
        }
      }
      if (langG !== langGen) {
        // The translation language changed: this result isn't stored
      } else if (result.size) {
        const old = await dbGet(uri, lang);
        const merged = new Map();
        if (old && Array.isArray(old.pairs)) old.pairs.forEach(p => { if (p && p[0] && p[1]) merged.set(norm(p[0]), p[1]); });
        result.forEach((ko, src) => merged.set(src, ko));
        // Hand-fixed lines are left alone; lines newly translated this time (re-translation etc.) take the new translation, so the "fixed" record is cleared too
        const keepEdits = old ? Array.from(editsOf(old)).filter(([k]) => merged.has(k) && !result.has(k)) : [];
        const item = Spicetify.Player?.data?.item;
        const rec = {
          uri,
          title: (uri === trackUri() && item?.name) || (old && old.title) || '',
          artist: (uri === trackUri() && item?.artists?.[0]?.name) || (old && old.artist) || '',
          img: (uri === trackUri() && thumbUrl()) || (old && old.img) || '',
          engine: used.map(engLabel).join(' + '),
          model: (customDef(used.find(isAiEngine)) || {}).model || '', // Model of the first AI engine used for translation
          style: used.some(isAiEngine) ? S.style : '', // Style applies only to AI engines
          time: Date.now(),
          pairs: orderPairs(uri, Array.from(merged.entries())) // So that they appear in lyric order in the saved lyrics window
        };
        if (keepEdits.length) rec.edits = keepEdits;
        if (old) { const kf = new Map(Array.from(fixesOf(old)).filter(([k, f]) => !result.has(k) && merged.get(k) === f.to)); putFixes(rec, kf); }
        await dbPut(rec, false, lang);
        used.forEach(noteSong);
        if (uri === curUri && langG === langGen) { curMap = new Map(rec.pairs); mapUri = uri; }
        const failedN = failedOf().length;
        const tail = failedN ? ` · ${failedN} ${pl(failedN, 'line', 'lines')} couldn’t be translated` : '';
        doneMsg = `Done (${engineText(rec.engine, rec.model)})${tail}`;
        setStatus(doneMsg, false);
        // B: after a first translation, a re-translation or several newly translated lines, polishes once more.
        // Re-translation also reviews with review mode off
        refineId = (S.review || forceReview) ? refineEngine() : '';
        if (refineId && (restore || !old || result.size >= REFINE_MIN)) refineRec = rec;
        else if (refineId && leftoverPairs(rec).length) { refineRec = rec; refineLeft = true; } // Even if the full review is skipped because there are few lines, lines left in English are fixed
        if (remaining.length) { const t = tried.get(uri) || new Set(); remaining.forEach(x => t.add(x)); tried.set(uri, t); }
      } else if (!errs.length && remaining.length && !failedOf().length) {
        // Every line was answered and left as is (Korean with one English word etc.): nothing failed, nothing to show
        skip.add(uri);
        setStatus('Nothing needed translating', false);
        const t = tried.get(uri) || new Set(); remaining.forEach(x => t.add(x)); tried.set(uri, t);
      } else {
        skip.add(uri);
        failedSongs.add(uri);
        setStatus(lastErr ? 'Error — ' + lastErr : 'Couldn’t translate', true);
        if (restore && uri === curUri && !curMap.size) { curMap = restore; mapUri = uri; } // If re-translation fails, shows the previous translation again
        if (uri === trackUri() && enabled) showFail(uri, firstWhy);
      }
      closeEntry(langG !== langGen ? 'cancelled' : result.size ? (failedOf().length ? 'partial' : 'ok') : (!errs.length && remaining.length && !failedOf().length) ? 'ok' : 'fail');
    } catch (e) {
      console.warn('Spicy KO', e);
      skip.add(uri);
      if (langG === langGen) failedSongs.add(uri);
      setStatus('Error — ' + ((e && e.message) || e), true);
      errs.push(String((e && e.message) || e));
      closeEntry('fail');
    } finally {
      // Clears the translating indicator after the last line is drawn (so the translation doesn't appear late after it vanishes). Setting the finished mark (over) first also lifts the loading bar of untranslated lines
      run.over = true;
      if (uri === curUri) { try { renderMounted(); } catch (e) {} }
      if (runs.get(uri) === run) runs.delete(uri);
      ensureUi();
    }
    if (refineRec) refineAfter(uri, refineRec, meta, doneMsg, refineId, refineLeft);
    schedule(0);
  }

  // Translates from the lines closest to the playback position (so the first request holds what is needed first)
  function ordered(keys) {
    const lines = lyr.lines;
    if (!lines || !lines.length || keys.length < 2) return keys;
    let pos = 0;
    try { pos = (Spicetify.Player.getProgress() || 0) / 1000; } catch (e) {}
    let start = 0;
    for (let i = 0; i < lines.length; i++) { if (lines[i].t <= pos + 0.3) start = i; else break; }
    start = Math.max(0, start - 1);
    const want = new Set(keys), seen = new Set(), out = [];
    for (let i = 0; i < lines.length; i++) {
      const k = lines[(start + i) % lines.length].k;
      if (want.has(k) && !seen.has(k)) { seen.add(k); out.push(k); }
    }
    keys.forEach(k => { if (!seen.has(k)) { seen.add(k); out.push(k); } }); // Lines not in the lyrics go last
    return out;
  }

  // Everything to translate now (stored whole lyrics + on-screen lines not in it)
  function songTexts(dom) {
    const have = lyr.lines !== null;
    const texts = have ? lyr.keys.slice() : [];
    const known = new Set(texts);
    const extra = k => { if (!known.has(k) && !(have && lyr.alias.has(k))) { known.add(k); texts.push(k); } };
    dom.forEach(extra);
    domSeen.forEach(extra);
    return texts;
  }
  function domKeys() {
    const out = [];
    mountedLines().forEach(el => {
      if (isStale(el)) return; // Lines of the previous song
      const k = lineText(el);
      if (k) out.push(k);
    });
    return out;
  }
  // Whether a lyrics view exists to show the translation in (if not, the API isn't used)
  function wantedViews() {
    let n = 0;
    docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(() => { n++; }));
    return n;
  }

  function resetSong(uri) {
    if (curUri) markStale(); // The lyrics on screen now are from the previous song (not applicable at first start)
    curUri = uri; curMap = new Map(); mapUri = ''; songOffUri = '';
    if (pressOnly() && uri !== pressedUri) {
      pressedUri = '';
      if (enabled) { enabled = false; setOffAttr(true); clearAll(); restoreCredits(); notifyUi(); } // The next song waits for the button (or shows its saved translation below)
    }
    lyr = emptyLyr(); domSeen.clear(); cacheMiss = 0;
    kindUri = ''; kindFull = false; // The new song's kind is decided after reading the lyrics (before that the previous song's state is kept: prevents flicker)
    if (!runs.has(uri)) setStatus('Waiting');
  }

  // Whether the song has lines to translate: 'foreign' if at least one, 'korean' (pure Korean etc.) if the lyrics were all read and there are none
  function judgeKind(texts, certain) {
    let k = 'unknown';
    if (texts.some(needsTranslate)) k = 'foreign';
    else if (certain && texts.length) k = 'korean';
    if (k === 'unknown') return k;
    kindUri = curUri; kindFull = lyr.uri === curUri;
    if (k !== kind) {
      kind = k;
      if (k === 'korean') setStatus('This song doesn’t need translation');
    }
    ensureUi();
    return k;
  }
  // Reads only the stored lyrics to learn the song kind (no network), so the translate button can show even with translation off
  async function classify(uri) {
    if (lyr.uri !== uri) {
      const d = await spicyCachedLyrics(uri);
      if (trackUri() !== uri) return;
      if (d) setLyrics(uri, d);
      else if (domKeys().length) cacheMiss++;
    }
    const dom = domKeys();
    const have = lyr.uri === uri;
    judgeKind(songTexts(dom), have || (dom.length > 0 && cacheMiss >= 2));
    if (kindUri !== uri && Date.now() < fastUntil) schedule(150);
  }

  let pumping = false, pumpAgain = false, pumpTimer = 0;
  function schedule(ms) {
    clearTimeout(pumpTimer);
    pumpTimer = setTimeout(pump, ms == null ? 0 : ms);
  }
  async function pump() {
    if (pumping) { pumpAgain = true; return; }
    pumping = true;
    try { await pumpOnce(); }
    catch (e) { console.warn('Spicy KO', e); }
    finally { pumping = false; if (pumpAgain) { pumpAgain = false; schedule(0); } }
  }
  async function pumpOnce() {
    ensureUi();
    if (repairedLang !== S.lang) { repairedLang = S.lang; setTimeout(() => { repairAll().catch(() => {}); }, 1500); } // Cleanup of clutter in stored translations (once per language)
    const uri = trackUri();
    if (uri !== curUri) resetSong(uri);
    if (!uri || notSong()) return;
    if (!enabled && pressOnly() && savedAuto() && autoChecked !== uri) {
      autoChecked = uri; // Checked once per song visit (turning it off by hand keeps it off)
      const rec = await dbGet(uri);
      if (trackUri() !== uri || enabled) return;
      if (rec && Array.isArray(rec.pairs) && rec.pairs.length) { enabled = true; setOffAttr(false); queueCredits(); ensureUi(); notifyUi(); }
    }
    if (!enabled) {
      if ((kindUri !== uri || !kindFull) && wantedViews()) await classify(uri);
      renderMounted(); // Even when translation is off the line gap (sko-plain) is matched
      return;
    }

    // 1) Translation stored for this song (read ahead before the lyrics are drawn)
    if (mapUri !== uri) {
      let rec = await dbGet(uri);
      if (rec) { try { rec = await repairRec(rec); } catch (e) {} }
      if (trackUri() !== uri || !enabled) return;
      curMap = new Map();
      if (rec && Array.isArray(rec.pairs)) rec.pairs.forEach(p => { if (p && p[0] && p[1]) curMap.set(norm(p[0]), p[1]); });
      mapUri = uri;
      renderMounted();
      if (rec && mayTranslate(uri)) autoFixLeft(uri, rec); // Review mode: fixes lines left in English if there are any
    }
    if (!wantedViews()) return;

    // 2) Whole-song lyrics stored by Spicy
    if (lyr.uri !== uri) {
      const d = await spicyCachedLyrics(uri);
      if (trackUri() !== uri || !enabled) return;
      if (d) setLyrics(uri, d);
      else if (domKeys().length) cacheMiss++;
    }
    const have = lyr.uri === uri;
    const dom = domKeys();
    if (!have && !(dom.length && cacheMiss >= 2)) {
      renderMounted(); // Stored translations are shown while waiting for lyrics too
      if (Date.now() < fastUntil) schedule(150); // Waits for lyrics about to be stored
      return;
    }

    // 3) Translate all lines without a translation at once
    const texts = songTexts(dom);
    judgeKind(texts, true);
    const tr = tried.get(uri);
    const todo = texts.filter(k => needsTranslate(k) && !curMap.has(k) && !(tr && tr.has(k)));
    if (todo.length && mayTranslate(uri) && !skip.has(uri) && !runs.has(uri) && usableEngines().length) {
      if (deviceBlocks()) { // If another device is playing, no new translation is made (stored translations were already shown). Pressing "Re-translate" in settings translates
        const held = failedSongs.has(uri);
        failedSongs.add(uri);
        if (!held) ensureUi();
        if (devNoted !== uri) {
          devNoted = uri;
          failNote = { uri, until: Date.now() + 6000, text: 'Playing on another device, so no translation' };
          clearTimeout(failTimer); failTimer = setTimeout(() => { failNote = null; ensureUi(); }, 6100);
          ensureUi();
        }
      } else runTranslate(uri, texts, ordered(todo));
    }
    renderMounted();
  }

  // Changes the translation language: adjusts the store, screen and in-progress translation
  function setLang(l) {
    l = langOk(l) ? l : 'ko';
    if (S.lang === l) return;
    S.lang = l; saveSettings();
    langGen++;
    mem = mems[l]; dbRev++;
    needMemo.clear(); fillMemo.clear(); enMemo.clear(); tgtMemo.clear();
    gen.forEach((v, k) => gen.set(k, v + 1)); // A review result that was being polished is discarded
    tried.clear(); skip.clear(); failedSongs.clear(); runs.clear(); leftSeen.clear();
    for (const k in cool) delete cool[k];
    curMap = new Map(); mapUri = ''; kindUri = ''; kindFull = false;
    clearAll();
    if (!runs.has(trackUri())) setStatus('Waiting');
    queueCredits();
    ensureUi();
    schedule(0);
  }

  // Pressing again after a failure tries right away: resting engines are woken, as with Re-translate
  function forgetFail(uri) {
    if (!failedSongs.delete(uri)) return;
    for (const k in cool) delete cool[k];
    devNoted = '';
  }

  function onToggle() {
    if (!enabled && !usableEngines().length) return; // Does nothing if no engine is configured
    const cur = trackUri();
    // The button looks off for this song only (translation itself stays on): the saved translation was deleted, or nothing could be translated. Pressing tries this song again
    if (enabled && cur && (songOffUri === cur || nothingFor(cur))) {
      if (!usableEngines().length) return;
      forgetFail(cur);
      songOffUri = ''; skip.delete(trackUri()); tried.delete(trackUri());
      pressedUri = trackUri();
      fastUntil = Date.now() + 10000;
      ensureUi(); renderMounted(); schedule(0); notifyUi();
      return;
    }
    enabled = !enabled;
    if (enabled) {
      pressedUri = trackUri(); autoChecked = trackUri();
      forgetFail(trackUri());
      openUntil = Date.now() + 1200;
      skip.delete(trackUri()); tried.delete(trackUri());
      fastUntil = Date.now() + 10000;
      const batch = moveBegin();
      try {
        docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(moveCapture)); // Before the attribute opens the boxes kept from the last switch-off
        setOffAttr(false);
        ensureUi();
        renderMounted(); // Already-read translations are shown right away, and lines without translation are matched to the same gap
      } finally { moveEnd(batch); }
      queueCredits();
      schedule(0);
    } else {
      // Turning off clears the translation immediately (in-progress work is cancelled too)
      clearTimeout(pumpTimer); pumpAgain = false;
      openUntil = 0;
      const batch = moveBegin();
      try {
        docs().forEach(d => d.querySelectorAll('#SpicyLyricsPage .LyricsContainer').forEach(moveCapture)); // Before the attribute collapses the boxes
        setOffAttr(true); // The boxes stay and collapse (CSS), so switching on again just opens them
        renderMounted(); // Lines become box-less for the gap; loading bars go
      } finally { moveEnd(batch); }
      restoreCredits();
      ensureUi();
    }
    notifyUi();
  }

  // A song where re-translation was pressed but hasn't started yet (reading stored translations/lyrics). Counts as 'translating', and line editing is blocked
  const regenWait = new Set();
  const busySong = uri => runs.has(uri) || regenWait.has(uri);
  async function regenerate() {
    const uri = trackUri();
    if (!uri) return setStatus('Nothing is playing', true);
    songOffUri = '';
    if (notSong()) return setStatus('This is not a song, so there is nothing to translate', true);
    if (!usableEngines().length) return setStatus('Turn on a translation engine first', true);
    if (busySong(uri)) return setStatus('Already translating', true);
    regenWait.add(uri);
    try { await regenerateNow(uri); } finally { regenWait.delete(uri); }
  }
  async function regenerateNow(uri) {
    if (uri !== curUri) resetSong(uri);
    if (lyr.uri !== uri) {
      const d = await spicyCachedLyrics(uri);
      if (d && trackUri() === uri) setLyrics(uri, d);
    }
    const texts = songTexts(domKeys());
    // Hand-fixed lines aren't re-translated (the fix isn't lost); to change one, use 'Restore' or 'Re-translate' for that line in the saved lyrics window
    let old = null;
    try { old = await dbGet(uri); } catch (e) {}
    const edits = editsOf(old);
    const need = texts.filter(needsTranslate);
    const todo = need.filter(t => !edits.has(t));
    if (!todo.length) {
      if (need.length) return setStatus('Only lines you edited are left, so there is nothing to retranslate', true);
      return setStatus(lyr.uri === uri && texts.length ? 'This song doesn’t need translation' : 'Open the lyrics view and press again once the lyrics are showing', true);
    }
    judgeKind(texts, true);
    skip.delete(uri); tried.delete(uri);
    for (const k in cool) delete cool[k];
    // So the press shows at once: turns the translating indicator on and clears the previous translation (the new one fills in as it arrives); hand-fixed lines stay visible
    const restore = curMap;
    pressedUri = uri; autoChecked = uri;
    if (!enabled) { enabled = true; setOffAttr(false); notifyUi(); }
    const keep = new Map();
    if (old && Array.isArray(old.pairs)) old.pairs.forEach(p => { if (Array.isArray(p) && p[0] && p[1] && edits.has(norm(p[0]))) keep.set(norm(p[0]), p[1]); });
    curMap = keep; mapUri = uri; clearAll();
    if (keep.size) toast(`Retranslating; your ${keep.size} edited ${pl(keep.size, 'line', 'lines')} stay as they are`);
    const job = runTranslate(uri, texts, ordered(todo), restore, false); // Registered in runs here (before await). Review only follows when the Review switch is on; otherwise it is in the ⋯ menu
    regenWait.delete(uri);
    await job;
  }

  // Export: the saved lyrics and translations only (1.36.0). Import: also reads older backups, which can hold settings
  async function buildExport() {
    return {
      app: 'spicy-ko',
      version: 2,
      lang: S.lang, // Translation language of the file (Korean if absent)
      exportedAt: new Date().toISOString(),
      translations: (await dbAll()).map(({ raw, ...r }) => r) // AI responses (raw) of old records stay out
    };
  }
  // Export: the save dialog (showSaveFilePicker) if available, else the clipboard. <a download> shows a Chromium download bubble, so it isn't used. Returns 'file' | 'clip' | 'cancel' | 'fail'
  async function saveBackup(name, text) {
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const fh = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] });
        const w = await fh.createWritable();
        await w.write(text);
        await w.close();
        return 'file';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancel'; // The user closed the save dialog
        // If the save dialog cannot be used in this environment, use the clipboard
      }
    }
    return (await copyText(text)) ? 'clip' : 'fail';
  }
  async function importData(text, parts) {
    const want = { tr: true, set: true, ...parts }; // Which parts of the file to take (default: both)
    let j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('Not a JSON file'); }
    if (!j || j.app !== 'spicy-ko' || !Array.isArray(j.translations)) throw new Error('Not a backup file from this extension');
    let n = 0;
    const tl = langOk(j.lang) ? j.lang : 'ko'; // Translations in a backup go into that language's store
    for (const t of want.tr ? j.translations : []) {
      if (!t || typeof t.uri !== 'string' || !Array.isArray(t.pairs)) continue;
      const pairs = t.pairs.filter(p => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string').slice(0, 2000);
      if (!pairs.length) continue;
      // Record of hand-fixed lines: only lines that exist in this song's translation
      const have = new Set(pairs.map(p => norm(p[0])));
      const edits = (Array.isArray(t.edits) ? t.edits : []).filter(e => validEdit(e) && have.has(e[0])).slice(0, 2000).map(e => [e[0].slice(0, 500), e[1].slice(0, 500)]);
      const rec = {
        uri: t.uri.slice(0, 200),
        title: String(t.title || '').slice(0, 200),
        artist: String(t.artist || '').slice(0, 200),
        img: /^https:\/\//.test(t.img || '') ? String(t.img).slice(0, 300) : '',
        engine: String(t.engine || '').slice(0, 100),
        model: String(t.model || '').slice(0, 100),
        style: normStyle(String(t.style || '')),
        time: Number(t.time) || Date.now(),
        pairs
      };
      if (edits.length) rec.edits = edits;
      const fixes = (Array.isArray(t.fixes) ? t.fixes : []).filter(f => validFix(f) && have.has(f[0])).slice(0, 2000).map(f => [f[0].slice(0, 500), f[1].slice(0, 500), f[2].slice(0, 500)]);
      if (fixes.length) rec.fixes = fixes;
      await dbPut(rec, false, tl);
      n++;
    }
    if (want.set && j.settings && typeof j.settings === 'object') {
      // Values missing from the backup keep the current value; removed settings in old backups (shadow, Bing, DeepL etc.) are ignored.
      // AI engines merge into the current ones (same id is replaced); keys aren't in a backup, so they must be entered anew
      const st = { ...j.settings };
      delete st.gone;
      delete st.deepl; // The agreement and the relay address are never taken from a file (a file must not be able to turn it on or point the key somewhere else)
      const list = Array.isArray(st.custom) ? st.custom.slice() : [];
      // 2.9 and earlier backup: Gemini was built in → read as the 'gemini' engine (model included)
      if (!(Number(st.ver) >= 3) && !list.some(c => c && c.id === 'gemini')) {
        const m = typeof st.model === 'string' && st.model.trim() ? st.model.trim() : '';
        if (m || customDef('gemini') || (st.on && st.on.gemini === true)) list.unshift({ id: 'gemini', type: 'gemini', name: '', base: '', model: m || (customDef('gemini') || {}).model || DEFAULT_GEMINI });
      }
      const custom = S.custom.slice();
      sanitizeCustom(list).forEach(c => {
        const i = custom.findIndex(x => x.id === c.id);
        if (i >= 0) {
          if (custom[i].type !== c.type || custom[i].base !== c.base) setEngKey(c.id, ''); // Old keys are not sent to an engine that became a different server
          custom[i] = c;
        } else if (custom.length < MAX_AI) custom.push(c);
      });
      const on = { ...S.on, ...(st.on && typeof st.on === 'object' ? st.on : {}) };
      S = normalize({ ...S, ...st, lang: S.lang, ver: Number(st.ver) >= 4 ? 4 : 3, custom, on, models: S.models, deepl: S.deepl, gone: S.gone }); // The backup does not change the translation language
      migNote.length = 0; // Settings moved from the backup can be seen in the import result
      saveSettings();
      applyPrefs();
    }
    mapUri = '';
    touch(); // Reflects imported translations in the current song right away
    return n;
  }

  // ───────────────────────── Settings window ─────────────────────────
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(k => {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'title') e.dataset.tip = attrs[k]; // No native hover tooltips in the extension UI: the text is kept as data only
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    kids.flat().forEach(c => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }
  function sw(checked, onChange, label) {
    const input = h('input', { type: 'checkbox', role: 'switch' });
    if (label) input.setAttribute('aria-label', label);
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));
    return h('label', { class: 'sko-sw' }, input, h('span'));
  }
  // A button that asks first (the confirm window is made inside buildSettings; askConfirm is handed over through askConfirmRef)
  let askConfirmRef = null;
  function confirmBtn(label, question, yesLabel, fn) {
    const b = h('button', { class: 'sko-b', type: 'button' }, label);
    b.addEventListener('click', () => { if (askConfirmRef) askConfirmRef(question, yesLabel, 'ok', fn); else fn(); });
    return b;
  }
  const toast = msg => { try { Spicetify.showNotification(ut(msg)); } catch (e) {} };
  // Removing or redrawing the clicked element is done after that click handling finishes (so the settings window doesn't take it for an outside click and close)
  const later = fn => setTimeout(fn, 0);
  const imgUrl = u => { u = String(u || ''); return u.startsWith('spotify:image:') ? 'https://i.scdn.co/image/' + u.slice(14) : u; };
  // Small cover for the saved lyrics list (kept when a song is translated and stored)
  function thumbUrl() {
    const item = Spicetify.Player?.data?.item;
    const last = a => (Array.isArray(a) && a.length ? a[a.length - 1].url : '');
    return imgUrl(item?.metadata?.image_small_url || item?.metadata?.image_url || last(item?.album?.images) || last(item?.images));
  }
  // Sorts translation pairs in lyric order. order: line list (first appearance), alias: romanization display → source. Lines not in the lyrics go last in source order
  function rankPairs(pairs, order, alias) {
    const idx = new Map();
    order.forEach((k, i) => { if (!idx.has(k)) idx.set(k, i); });
    if (alias) alias.forEach((k, a) => { if (!idx.has(a) && idx.has(k)) idx.set(a, idx.get(k)); });
    return pairs.map((p, i) => [p, idx.has(p[0]) ? idx.get(p[0]) : 1e9, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  }
  // When saving: in the order of the lyrics read now, if they are this song's
  function orderPairs(uri, pairs) {
    return lyr.uri === uri && lyr.keys.length ? rankPairs(pairs, lyr.keys, lyr.alias) : pairs;
  }
  // When viewing in the saved lyrics window: in the order of this song's lyrics, if obtainable
  async function orderedPairsFor(uri, pairs) {
    let order = null, alias = null;
    if (lyr.uri === uri && lyr.keys.length) { order = lyr.keys; alias = lyr.alias; }
    else {
      const d = await spicyCachedLyrics(uri);
      if (d) { const ls = lyricLines(d); order = ls.map(l => l.k); alias = new Map(); ls.forEach(l => { if (l.a && !alias.has(l.a)) alias.set(l.a, l.k); }); }
    }
    return order && order.length ? rankPairs(pairs, order, alias) : pairs;
  }

  // When settings change, clears the failure record so it can be tried again
  function touch() {
    for (const k in cool) delete cool[k];
    skip.delete(trackUri()); tried.delete(trackUri());
    ensureUi(); schedule(0);
  }
  // While an API key is typed, waits and applies once (no request goes out with a half-typed key)
  let keyTimer = 0;
  // Why pressing the translate button doesn't translate (shown at the top of the settings window; the button itself does nothing, as on a fresh install)
  function engineProblem() {
    if (usableEngines().length) return '';
    const bad = S.order.find(k => S.on[k] && engineIssue(k));
    if (bad) return kx(`‘${engLabel(bad)}’ has no ${engineIssue(bad)}. Add it, or turn on another engine.`, `‘${engLabel(bad)}’ 엔진에 ${ISSUE_KO[engineIssue(bad)]} 없어요. 넣거나 다른 엔진을 켜 주세요.`);
    return ''; // No engine on: no notice (the translate button just does nothing)
  }

  // Helpers for the saved lyrics window
  const utf8 = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  const byteLen = s => (utf8 ? utf8.encode(s).length : unescape(encodeURIComponent(s)).length);
  // Approximate size of one saved song's translation (as JSON, i.e. what goes into the export)
  const recBytes = rec => byteLen(JSON.stringify(rec));
  function fmtBytes(n) {
    if (!(n > 0)) return '0 B';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(n < 10485760 ? 2 : 1) + ' MB';
  }
  const pad2 = n => String(n).padStart(2, '0');
  function fmtDate(t) {
    const d = new Date(t);
    if (isNaN(d)) return '';
    return S.ui === 'ko' ? `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}` : d.toLocaleDateString(UI_LOC[S.ui], { year: 'numeric', month: 'short', day: 'numeric' });
  }
  // Short date for the list: today · yesterday · this year as month.day · otherwise year.month.day
  function shortDate(t) {
    const d = new Date(t);
    if (isNaN(d)) return '';
    const now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (d.getFullYear() !== now.getFullYear()) return fmtDate(t);
    return S.ui === 'ko' ? `${d.getMonth() + 1}.${pad2(d.getDate())}` : d.toLocaleDateString(UI_LOC[S.ui], { month: 'short', day: 'numeric' });
  }
  async function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  // Gets the small cover address from Spotify for a song without a stored cover (translated earlier); '' if not obtained
  const trackIdOf = uri => (/^spotify:track:[0-9A-Za-z]{22}$/.test(String(uri)) ? String(uri).split(':')[2] : ''); // Empty string for local files etc.
  async function fetchCoverUrl(uri) {
    const id = trackIdOf(uri);
    const api = Spicetify.CosmosAsync;
    if (!id || !api || typeof api.get !== 'function') return '';
    try {
      const j = await api.get('https://api.spotify.com/v1/tracks/' + id);
      const imgs = ((j && j.album && j.album.images) || []).filter(x => x && /^https:\/\//.test(x.url || ''));
      const small = imgs.slice().sort((a, b) => (a.width || 0) - (b.width || 0)).find(x => (x.width || 0) >= 64) || imgs[0];
      return small ? small.url : '';
    } catch (e) { return ''; }
  }
  // Deletes a stored translation; for the song being heard it also removes the on-screen translation and doesn't translate again at once
  async function deleteSaved(uri) {
    await dbDel(uri);
    if (uri === curUri) { curMap = new Map(); mapUri = uri; skip.add(uri); songOffUri = uri; clearAll(); setStatus('Deleted the saved translation of the current song'); ensureUi(); }
  }
  async function deleteAllSaved() {
    await dbClear();
    curMap = new Map(); mapUri = curUri; if (curUri) { skip.add(curUri); songOffUri = curUri; } clearAll();
    setStatus('Deleted all saved translations'); ensureUi();
  }

  // Editing stored translations by hand.
  // rec.edits: [[source, translation before the fix], …]: the lines the user fixed and the first (machine) translation, used by "Restore" and to keep polish / re-translation from overwriting fixes.
  // An array of pairs, like pairs, and safe even for a source like __proto__
  const validEdit = e => Array.isArray(e) && typeof e[0] === 'string' && e[0] !== '' && typeof e[1] === 'string';
  const editsOf = rec => new Map(rec && Array.isArray(rec.edits) ? rec.edits.filter(validEdit) : []);
  // Lines review fixed: [source, translation before review, translation after]. Counts only lines whose current translation equals the post-review one (later changes drop out)
  const validFix = f => Array.isArray(f) && typeof f[0] === 'string' && f[0] !== '' && typeof f[1] === 'string' && typeof f[2] === 'string' && f[1] !== f[2];
  function fixesOf(rec) {
    const out = new Map();
    if (!rec || !Array.isArray(rec.fixes) || !Array.isArray(rec.pairs)) return out;
    const cur = new Map(rec.pairs.filter(p => Array.isArray(p)).map(p => [norm(p[0]), p[1]]));
    rec.fixes.filter(validFix).forEach(f => { if (cur.get(f[0]) === f[2]) out.set(f[0], { from: f[1], to: f[2] }); });
    return out;
  }
  const putFixes = (rec, m) => { if (m.size) rec.fixes = Array.from(m, ([k, f]) => [k, f.from, f.to]); else delete rec.fixes; };
  // Restores review-fixed lines to the pre-review translation; they become hand-fixed so another review leaves them. All if srcs is absent. Returns the number restored
  async function revertFixes(uri, srcs) {
    const rec = await dbGet(uri);
    if (!rec || !Array.isArray(rec.pairs)) return 0;
    const fixes = fixesOf(rec), edits = editsOf(rec);
    let n = 0;
    rec.pairs = rec.pairs.map(p => {
      const k = Array.isArray(p) && norm(p[0]);
      const f = k && fixes.get(k);
      if (!f || (srcs && !srcs.includes(k))) return p;
      fixes.delete(k);
      if (!edits.has(k)) edits.set(k, f.to); // Pressing "Restore" returns to the reviewed translation
      n++;
      return [p[0], f.from];
    });
    if (!n) return 0;
    putFixes(rec, fixes);
    if (edits.size) rec.edits = Array.from(edits); else delete rec.edits;
    await dbPut(rec);
    if (uri === curUri && mapUri === uri) { curMap = new Map(rec.pairs); queueRender(); }
    return n;
  }
  // Restores hand-fixed lines to the translation before the fix (nothing else is touched). All if srcs is absent. Returns the number restored
  async function revertEdits(uri, srcs) {
    const rec = await dbGet(uri);
    if (!rec || !Array.isArray(rec.pairs)) return 0;
    const edits = editsOf(rec);
    let n = 0;
    rec.pairs = rec.pairs.map(p => {
      const k = Array.isArray(p) && norm(p[0]);
      if (!k || !edits.has(k) || (srcs && !srcs.includes(k))) return p;
      const orig = edits.get(k);
      edits.delete(k);
      n++;
      return [p[0], orig];
    });
    if (!n) return 0;
    if (edits.size) rec.edits = Array.from(edits); else delete rec.edits;
    await dbPut(rec);
    if (uri === curUri && mapUri === uri) { curMap = new Map(rec.pairs); queueRender(); }
    return n;
  }
  const EDIT_MAX = 300;
  // Cleans typed translation: line breaks and tabs → spaces, runs of spaces → one, invisible characters removed
  const cleanEdit = v => String(v == null ? '' : v).replace(ZW, '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, EDIT_MAX);
  // Changes and stores one line's translation. If the fix equals the first translation, the "fixed" record is cleared.
  // If it is the song being heard, the lyrics view updates at once. Returns the stored record (rec); null if the song or line doesn't exist
  async function editPair(uri, src, ko) {
    ko = cleanEdit(ko);
    if (!ko) return null;
    const rec = await dbGet(uri);
    if (!rec || !Array.isArray(rec.pairs)) return null;
    const i = rec.pairs.findIndex(p => Array.isArray(p) && norm(p[0]) === src);
    if (i < 0) return null;
    const edits = editsOf(rec);
    const orig = edits.has(src) ? edits.get(src) : rec.pairs[i][1];
    let shown = ko;
    if (ko === orig || ko === cleanEdit(orig)) { edits.delete(src); shown = orig; } else edits.set(src, orig);
    rec.pairs = rec.pairs.slice();
    rec.pairs[i] = [rec.pairs[i][0], shown];
    if (edits.size) rec.edits = Array.from(edits); else delete rec.edits;
    const fx = fixesOf(rec);
    if (fx.delete(src) || Array.isArray(rec.fixes)) putFixes(rec, fx);
    await dbPut(rec);
    if (uri === curUri && mapUri === uri) { curMap.set(src, shown); queueRender(); }
    return rec;
  }

  // The settings panel (1.29.0): a column on the right over Spotify. A main screen, inner screens slide in over it
  function buildSettings() {
    const root = h('aside', { class: 'sko-set', role: 'dialog', tabindex: '-1', 'aria-label': SET_TITLE });
    // Keyboard or mouse: clicking a select counts as keyboard focus in Chromium, so the focus ring on selects shows only after a key press
    root.addEventListener('keydown', e => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) root.classList.add('sko-kbd'); }, true);
    root.addEventListener('pointerdown', () => root.classList.remove('sko-kbd'), true);
    // Parts to re-sync when settings change (top notice, engine warnings etc.)
    const syncers = [];
    let engSyncers = []; // Refilled every time the engine list is redrawn
    const resync = () => syncers.concat(engSyncers).forEach(f => { try { f(); } catch (e) {} });
    const row = (name, sub, ctl, beta) => h('div', { class: 'sko-row' }, h('div', { class: 'sko-txt' }, h('div', { class: 'sko-name' }, name, beta ? h('span', { class: 'sko-beta', 'data-sko-raw': '' }, 'Beta') : null), h('div', { class: 'sko-sub' }, sub)), ctl);
    const paneBox = h('div', { class: 'sko-panes' }); // Scroll area that holds the inner screens (filled below)
    const mainPage = h('div', { class: 'sko-main' }); // Main screen
    const hdBack = h('button', { class: 'sko-ib sko-hback', type: 'button', 'aria-label': 'Back', hidden: '' }, icon('left'));
    const hdTitle = h('h1', { class: 'sko-ph' });
    const hdAct = h('span', { class: 'sko-hact' }); // ⋯ of the current screen
    const hdClose = h('button', { class: 'sko-ib sko-pclose', type: 'button', 'aria-label': 'Close' }, icon('close'));
    hdClose.addEventListener('click', () => later(closeSettings));
    const header = h('div', { class: 'sko-hd' }, hdBack, hdTitle, hdAct, hdClose);
    let curPage = ''; // '' = main, else engine / method / store / etc
    // ⋯ menu item icons: the shared icon set (16px in menus)
    function menuIcon(kind) {
      const w = document.createElement('span');
      w.innerHTML = iconSvg(kind);
      const svg = w.firstChild;
      svg.setAttribute('class', 'sko-micon');
      return svg;
    }
    // Confirm window (1.22.0): a small centred window over the dimmed rest. One question + [Cancel] [action]; kind: 'danger' (red, deleting) or 'ok' (green, undoing).
    // No timer: stays until answered; Esc, a click on the dim area or Cancel does nothing
    function askConfirm(question, yesLabel, kind, onYes) {
      const prev = document.activeElement;
      const no = h('button', { class: 'sko-b', type: 'button' }, 'Cancel');
      const yes = h('button', { class: 'sko-b ' + (kind === 'ok' ? 'primary' : 'sko-cfdanger'), type: 'button' }, yesLabel);
      const win = h('div', { class: 'sko-cfwin', role: 'alertdialog', 'aria-modal': 'true' }, h('div', { class: 'sko-cft' }, question), h('div', { class: 'sko-cfb' }, no, yes));
      const back = h('div', { class: 'sko-cfback' }, win);
      const onKey = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); later(done); return; }
        if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
      };
      function done() { window.removeEventListener('keydown', onKey, true); back.remove(); try { if (prev && prev.isConnected) prev.focus({ preventScroll: true }); if (!root.contains(document.activeElement)) root.focus({ preventScroll: true }); } catch (e) {} } // The menu item that opened it is hidden by now: keep the keyboard inside the panel
      no.addEventListener('click', () => later(done));
      yes.addEventListener('click', () => later(() => { done(); onYes(); }));
      back.addEventListener('mousedown', e => { if (e.target === back) e.preventDefault(); });
      back.addEventListener('click', e => { if (e.target === back) later(done); });
      window.addEventListener('keydown', onKey, true); // On window (capture) so it runs before the edit window's own Esc handler
      aria(win, question);
      root.append(back);
      try { no.focus({ preventScroll: true }); } catch (e) {}
    }
    const aria = (el, label) => el.setAttribute('aria-label', label);
    askConfirmRef = askConfirm;
    // Small "⋯" menu for rarely used actions. Item: { label, icon, fn, danger, arm (text after the first press: runs on the second, may be a function), off () => disabled }
    function moreMenu(label, items, up) {
      const btn = h('button', { class: 'sko-more', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label, title: label }, icon('more'));
      const pop = h('div', { class: 'sko-menu' + (up ? ' up' : ''), role: 'menu', hidden: '' });
      const wrap = h('div', { class: 'sko-mwrap' }, btn, pop);
      let armT = 0;
      const disarm = () => { clearTimeout(armT); pop.querySelectorAll('.sko-mi.armed').forEach(b => { b.classList.remove('armed'); b.querySelector('.sko-mil').textContent = b.dataset.label; }); };
      const outside = e => { if (!wrap.contains(e.target)) close(); };
      function close() { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); disarm(); document.removeEventListener('click', outside, true); }
      const btns = items.map(it => {
        const b = h('button', { class: 'sko-mi' + (it.danger ? ' danger' : '') + (it.sub ? ' has-sub' : ''), type: 'button', role: 'menuitem', 'data-label': it.label }, it.icon ? menuIcon(it.icon) : null, it.sub ? h('span', { class: 'sko-mit' }, h('span', { class: 'sko-mil' }, it.label), h('small', { class: 'sko-mis' }, it.sub)) : h('span', { class: 'sko-mil' }, it.label));
        b.addEventListener('click', () => {
          close();
          if (it.confirm) { askConfirm(it.confirm, it.yes || 'Delete', it.kind, it.fn); return; }
          it.fn();
        });
        pop.append(b);
        return b;
      });
      // Items that can't be used (`off`) are hidden, not dimmed. A delete item gets a divider above only when something is above it. No item left: the ⋯ button is dimmed
      function refresh() {
        let shown = 0;
        items.forEach((it, i) => {
          const hide = !!(it.off && it.off());
          btns[i].hidden = hide;
          btns[i].classList.toggle('sko-div', !hide && !!it.danger && shown > 0);
          if (!hide) shown++;
        });
        btn.disabled = shown === 0;
        if (!shown && !pop.hidden) close();
        return shown;
      }
      btn.addEventListener('click', () => {
        if (!pop.hidden) { close(); return; }
        if (!refresh()) return;
        pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
        later(() => document.addEventListener('click', outside, true));
      });
      wrap.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); } });
      return { wrap, close, refresh }; // refresh() runs when the menu opens (and, for the bottom bar, whenever the song state is redrawn)
    }

    // ── Top notices ──
    const bannerTxt = h('div');
    const banner = h('div', { class: 'sko-banner', role: 'status' }, bannerTxt);
    const syncBanner = () => { const p = engineProblem(); banner.hidden = !p; bannerTxt.textContent = p; };
    syncers.push(syncBanner);

    // 1) Engine tab.
    // Engine list (drag the handle to reorder)
    const engList = h('div', { class: 'sko-sec' });
    let bkOpen = false; // The backup choice window is up in editorBox (a click on the dark area closes it; the engine editor ignores that click)
    const editorBox = h('div', { class: 'sko-edback', hidden: '' }); // Engine add / edit window: a small window that floats above the settings window (dimmed behind)
    let edId = null; // Id of the engine being edited ('new' = new engine, null = closed)

    // Drag the handle to reorder.
    // During the drag the DOM order isn't changed, only the transform (moving rows released pointer capture and the drag stuttered from the second position).
    // The dragged row follows the pointer, the others slide aside; on release it settles and then the order is committed. The list scrolls near its ends, and Esc cancels
    function dragEngine(e, row, list) {
      if ((e.button != null && e.button !== 0) || list.classList.contains('dragging')) return;
      const rows = Array.from(list.children);
      const from = rows.indexOf(row);
      if (rows.length < 2 || from < 0) return;
      e.preventDefault();
      const grip = e.currentTarget, sc = paneBox, sc0 = sc.scrollTop;
      const pos = rows.map(r => { const b = r.getBoundingClientRect(); return { top: b.top + sc0, h: b.height }; }); // Coordinates with the scroll amount added
      const last = pos[rows.length - 1];
      const gap = Math.max(0, pos[1].top - (pos[0].top + pos[0].h));
      const minD = pos[0].top - pos[from].top, maxD = last.top + last.h - (pos[from].top + pos[from].h);
      const startY = e.clientY, pid = e.pointerId;
      const nums = rows.map(r => r.querySelector('.sko-num'));
      const slot = pos.map(p => p.top);
      let curY = startY, order = rows.map((r, i) => i), raf = 0, auto = 0, done = false;
      try { grip.setPointerCapture(pid); } catch (x) {}
      list.classList.add('dragging');
      row.classList.add('drag');
      function layout() {
        raf = 0;
        const raw = curY - startY + (sc.scrollTop - sc0);
        const d = Math.min(maxD, Math.max(minD, raw));
        row.style.transform = `translate3d(0,${d}px,0)`;
        const cy = pos[from].top + pos[from].h / 2 + d;
        const others = [];
        rows.forEach((r, i) => { if (i !== from) others.push(i); });
        // Rows passed over the dragged row's centre = new position. Dragged to the very top/bottom (even beyond the range), the centre overlaps an equal-height row exactly and gets confusing, so the end position is used
        const to = raw >= maxD ? others.length : raw <= minD ? 0 : others.filter(i => pos[i].top + pos[i].h / 2 < cy).length;
        order = others.slice();
        order.splice(to, 0, from);
        let top = pos[0].top;
        order.forEach((i, p) => {
          slot[i] = top;
          if (i !== from) { const dy = top - pos[i].top; rows[i].style.transform = dy ? `translate3d(0,${dy}px,0)` : ''; }
          nums[i].textContent = String(p + 1);
          top += pos[i].h + gap;
        });
      }
      function tick() {
        auto = 0;
        if (done) return;
        const r = sc.getBoundingClientRect(), EDGE = 36;
        const v = curY < r.top + EDGE ? -(r.top + EDGE - curY) / 4 : curY > r.bottom - EDGE ? (curY - (r.bottom - EDGE)) / 4 : 0;
        if (!v) return;
        const before = sc.scrollTop;
        sc.scrollTop = before + Math.max(-14, Math.min(14, v));
        if (sc.scrollTop !== before) layout();
        auto = requestAnimationFrame(tick);
      }
      const move = ev => {
        if (ev.pointerId !== pid) return;
        if (!row.isConnected) return finish(false);
        curY = ev.clientY;
        if (!raf) raf = requestAnimationFrame(layout);
        if (!auto) auto = requestAnimationFrame(tick);
      };
      const up = ev => { if (ev.pointerId === pid) finish(true); };
      const cancel = ev => { if (ev.pointerId === pid) finish(false); };
      const key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
      const blur = () => finish(false);
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', up, true);
      document.addEventListener('pointercancel', cancel, true);
      document.addEventListener('keydown', key, true);
      window.addEventListener('blur', blur);
      function finish(commit) {
        if (done) return;
        done = true;
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', up, true);
        document.removeEventListener('pointercancel', cancel, true);
        document.removeEventListener('keydown', key, true);
        window.removeEventListener('blur', blur);
        cancelAnimationFrame(raf); cancelAnimationFrame(auto);
        try { grip.releasePointerCapture(pid); } catch (x) {}
        if (commit) layout();
        else {
          order = rows.map((r, i) => i);
          rows.forEach((r, i) => { nums[i].textContent = String(i + 1); if (i !== from) r.style.transform = ''; });
        }
        // When the settle motion ends the order is committed (DOM changed at once, transform removed)
        const settle = commit ? slot[from] - pos[from].top : 0;
        row.style.transition = 'transform .16s cubic-bezier(.2,.8,.2,1)';
        row.style.transform = settle ? `translate3d(0,${settle}px,0)` : '';
        setTimeout(() => {
          rows.forEach(r => { r.style.transition = 'none'; r.style.transform = ''; });
          if (commit) order.forEach(i => list.append(rows[i]));
          row.classList.remove('drag');
          list.classList.remove('dragging');
          void list.offsetHeight;
          rows.forEach(r => { r.style.transition = ''; });
          if (commit) commitOrder(list);
        }, 180);
      }
    }
    // Keyboard move: glides to the changed position
    function glide(list, mutate) {
      const rows = Array.from(list.children);
      const before = new Map(rows.map(r => [r, r.getBoundingClientRect().top]));
      mutate();
      rows.forEach(r => {
        const dy = before.get(r) - r.getBoundingClientRect().top;
        if (dy) { r.style.transition = 'none'; r.style.transform = `translate3d(0,${dy}px,0)`; }
      });
      void list.offsetHeight;
      rows.forEach(r => { if (r.style.transform) { r.style.transition = 'transform .18s cubic-bezier(.2,.8,.2,1)'; r.style.transform = ''; } });
      setTimeout(() => rows.forEach(r => { r.style.transition = ''; }), 220);
    }
    function commitOrder(list) {
      const order = Array.from(list.children).map(r => r.dataset.k);
      if (order.length === S.order.length && order.join() !== S.order.join()) { S.order = order; saveSettings(); touch(); resync(); }
    }
    function renderEngines() {
      engList.textContent = '';
      engSyncers = [];
      const full = S.custom.length >= MAX_AI && !S.gone.length;
      const add = h('button', { class: 'sko-addeng', type: 'button', 'aria-label': 'Add engine' }, icon('plus'), h('span', null, 'Add engine'));
      add.disabled = full;
      add.addEventListener('click', () => openEditor('new'));
      engList.append(h('div', { class: 'sko-hint sko-edesc' }, 'The top engine translates first. If it fails, the next one takes over.'));
      const list = h('div', { class: 'sko-elist sko-group' });
      S.order.forEach((k, i) => {
        const info = engInfo(k);
        const grip = h('div', { class: 'sko-grip', title: 'Drag to reorder', tabindex: '0', role: 'button', 'aria-label': `Reorder ${info.label} (Up/Down arrow keys)` });
        grip.innerHTML = GRIP_SVG;
        const sub = h('div', { class: 'sko-sub' }); // ● status · content
        const mdl = h('span', { class: 'sko-mdl' }); // Small chip next to the name: the model in use (AI engines only)
        // Edit: AI engines show settings and usage, Google Translate usage only. Pressing the row (or its ›) opens the edit window
        const edit = h('button', { class: 'sko-echev sko-edbtn', type: 'button', 'aria-label': `Edit ${info.label}`, 'aria-haspopup': 'dialog' });
        edit.innerHTML = iconSvg('right');
        edit.addEventListener('click', () => openEditor(k));
        const row = h('div', { class: 'sko-row sko-erow', 'data-k': k },
          grip,
          h('div', { class: 'sko-num' }, String(i + 1)),
          h('div', { class: 'sko-txt' }, h('div', { class: 'sko-name' }, h('span', { class: 'sko-nm' }, info.label), mdl), sub),
          sw(S.on[k], v => {
            // DeepL stays off until the relay notice is agreed and a key is entered; the edit window opens instead
            if (k === 'deepl' && v && engineIssue('deepl')) { S.on[k] = false; later(() => { renderEngines(); openDeepL(true); }); return; }
            S.on[k] = v; saveSettings(); touch(); resync();
          }, 'Use ' + info.label),
          edit);
        row.addEventListener('click', e => { if (e.target.closest('.sko-grip, .sko-sw, .sko-echev') || list.classList.contains('dragging')) return; openEditor(k); });
        // Text under the line: ● status · content
        engSyncers.push(() => {
          const d = customDef(k), st = engState(k);
          const mid = d ? String(d.model || '').replace(/^models\//, '') : '';
          mdl.textContent = mid; mdl.dataset.tip = mid; mdl.hidden = !mid || !keysOf(k).length; // The model is shown only once a key is in
          sub.textContent = '';
          const calm = st.tone === 'ok' || st.tone === 'off';
          const brief = usageBrief(k); // requests · tokens (characters for DeepL), as of today
          const detail = calm ? (d ? brief : (st.tone === 'ok' ? (brief || ut(info.short || '')) : ut(info.short || ''))) : st.text;
          sub.append(h('span', { class: 'sko-dotst ' + st.tone }), h('b', { class: 'sko-stt ' + st.tone }, st.label), detail ? ' · ' : '', detail ? h('span', { class: calm && brief && detail === brief ? 'sko-usg' : '' }, detail) : '');
          row.classList.toggle('off', !S.on[k] || !!engineIssue(k));
        });
        grip.addEventListener('pointerdown', e => { if (edId) closeEditor(); dragEngine(e, row, list); }); // While reordering only rows should be in the list, so the edit area is collapsed
        grip.addEventListener('keydown', e => { // Keyboard: focus the handle and press up/down arrow keys
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          if (edId) closeEditor();
          const to = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
          if (!to) return;
          glide(list, () => {
            list.insertBefore(row, e.key === 'ArrowUp' ? to : to.nextSibling);
            Array.from(list.children).forEach((r, n) => { const num = r.querySelector('.sko-num'); if (num) num.textContent = String(n + 1); });
          });
          commitOrder(list);
          grip.focus();
        });
        list.append(row);
      });
      // No engine on (first install etc.): a plain card with the first step instead of the warning banner
      {
        const gem = S.custom.find(c => c.type === 'gemini');
        const addKey = h('button', { class: 'sko-b primary', type: 'button' }, 'Add a Gemini key');
        addKey.addEventListener('click', () => openEditor(gem ? gem.id : 'new', 'gemini'));
        const gOn = h('button', { class: 'sko-b', type: 'button' }, 'Turn on Google Translate');
        gOn.addEventListener('click', () => {
          if (!S.order.includes('google')) addBuiltin('google'); else { S.on.google = true; saveSettings(); }
          later(() => { renderEngines(); touch(); resync(); });
        });
        const card = h('div', { class: 'sko-empty1' }, h('div', { class: 'sko-e1t' }, 'No engine is on yet'),
          h('div', { class: 'sko-e1s' }, 'Add a free Gemini key, or turn on Google Translate, and translation starts right away.'),
          h('div', { class: 'sko-e1b' }, addKey, gOn));
        const syncCard = () => { card.hidden = S.order.some(k => S.on[k]); }; // Disappears as soon as any engine is switched on
        syncCard(); engSyncers.push(syncCard);
        engList.append(card);
      }
      engList.append(list, add);
      if (edId && !editorBox.hidden) placeEditor(); // A redraw leaves an open edit window as is
      resync();
    }

    // Translate only on the playing computer (a translation-tab option)
    const devSub = h('div', { class: 'sko-sub' });
    const devSw = sw(onlyHere, v => { setOnlyHere(v); devNoted = ''; devCache.at = 0; syncDev(); schedule(0); }, 'Translate only when playing on this computer');
    function syncDev() {
      const r = probeDevice();
      const now = r.here === true ? 'This computer' : r.here === false ? 'Another device' : 'Unknown';
      devSub.textContent = `Does not translate when another device, like a phone, is playing. Now: ${now}${r.here === null && onlyHere ? ' (if unknown, it translates as usual)' : ''}`;
    }
    syncers.push(syncDev);
    const brSw = sw(S.cardBR, v => { S.cardBR = v; saveSettings(); ensureUi(); }, 'Sidebar button at the bottom right');
    syncers.push(() => { brSw.querySelector('input').checked = S.cardBR; });
    const brRow = h('div', { class: 'sko-r sko-brrow' }, h('span', { class: 'sko-rn' }, 'Sidebar button at the bottom right'), brSw);
    const devRow = h('div', { class: 'sko-row sko-dev' }, h('div', { class: 'sko-txt' }, h('div', { class: 'sko-name' }, 'Translate only when playing on this computer'), devSub), devSw);

    // Today's usage: the engine row has a status line, the edit area the details. Updates as translations come and go; rest time is recounted every few seconds
    const fmtN = n => (S.ui !== 'ko' ? (n < 1000 ? String(n) : n < 1e6 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M') : n < 1000 ? String(n) : n < 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + '천' : (n / 10000).toFixed(1).replace(/\.0$/, '') + '만');
    const fmtT = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const KEY_ST = { ok: 'OK', get limit() { return kx('Limit exceeded', '한도 초과'); }, bad: 'Key error' };
    const coolOf = k => (cool[k] && cool[k].until > Date.now() ? cool[k] : null);
    const rlOf = u => (u && u.rl && u.rl.lim > 0 && u.rl.rem >= 0 && u.rl.rem <= u.rl.lim ? u.rl : null);
    const coolSec = c => Math.max(1, Math.ceil((c.until - Date.now()) / 1000));
    // Short usage for the engine row: requests and tokens (characters for DeepL); '' if unused today
    function usageBrief(k) {
      const u = usageOf(k);
      if (!u || !u.req) return '';
      const parts = [`${u.req} ${pl(u.req, 'request', 'requests')}`];
      if (k === 'deepl') { if (u.tin) parts.push(`${fmtN(u.tin)} characters`); }
      else if (k !== 'google' && u.tin + u.tout) parts.push(`Tokens ${u.est ? '≈ ' : ''}${fmtN(u.tin + u.tout)}`);
      return parts.join(' · ');
    }
    // Usage summary of the engine row (engState adds the status text)
    function usageLine(k) {
      const u = usageOf(k);
      const parts = [];
      let badK = 0, limK = 0, okK = 0;
      if (u && (u.req || u.tin || u.tout)) { // A record that only holds a key check has no requests to show
        parts.push(`${u.req} ${pl(u.req, 'request', 'requests')}`);
        const rl = rlOf(u);
        if (rl) parts.push(`Remaining ${rl.w === 'tok' ? 'tokens' : 'requests'}: ${fmtN(rl.rem)} / ${fmtN(rl.lim)}`);
        else if (k === 'deepl' && u.tin) parts.push(`${fmtN(u.tin)} characters`);
        else if (k !== 'google' && k !== 'deepl' && u.tin + u.tout) parts.push(`Tokens ${u.est ? '≈ ' : ''}${fmtN(u.tin + u.tout)}`);
        if (u.songs >= 3 && k !== 'google' && !rl) parts.push(`Per song ${u.est ? '≈ ' : ''}${fmtN(Math.round((k === 'deepl' ? u.tin : u.tin + u.tout) / u.songs))}`); // Average once 3 songs are done today
      }
      const keys = isAiEngine(k) ? keysOf(k) : [];
      if (keys.length) {
        const st = keys.map(key => u && u.keys && u.keys[keyTag(key)] && u.keys[keyTag(key)].st);
        badK = st.filter(x => x === 'bad').length; limK = st.filter(x => x === 'limit').length; okK = st.filter(x => x === 'ok').length;
        parts.push(badK + limK ? `${badK + limK} ${pl(badK + limK, 'key has', 'keys have')} problems` : `${keys.length} ${pl(keys.length, 'key', 'keys')}`);
      }
      return { text: parts.join(' · '), badK, limK, okK };
    }
    // Engine row status: tone ok (green) / warn (orange) / err (red) / off (gray)
    function engState(k) {
      const on = S.on[k], issue = engineIssue(k), d = customDef(k), old = d && retired.get(k);
      const u = usageOf(k), rl = rlOf(u), c = coolOf(k), use = usageLine(k);
      const frac = rl ? 1 - rl.rem / rl.lim : 0;
      if (!on) return { tone: 'off', label: 'Off', text: use.text || (d ? '' : engInfo(k).short || engInfo(k).desc) }; // Row: the short form (the full description is in the service picker)
      if (issue) return { tone: 'warn', label: issue === 'API key' ? 'No key' : issue === 'model name' ? 'No model' : issue === 'consent' ? 'Not agreed' : 'No info', text: issue === 'consent' ? 'Skipped: you haven’t agreed to the relay notice. Open “Edit” and agree first.' : kx(`Skipped: no ${issue}. Add it under “Edit”.`, `${ISSUE_KO[issue]} 없어서 건너뛰어요. “편집”에서 넣어 주세요.`) };
      if (old) return { tone: 'warn', label: 'Model changed', text: `That model has been retired, so it was switched: ${prettyModel(old)} → ${modelLabel(d.model)}` };
      if (use.badK && !use.okK) return { tone: 'err', label: 'Error', text: `${use.badK} ${pl(use.badK, 'key was', 'keys were')} rejected. Check the keys under “Edit”.` };
      if (c) return { tone: 'warn', label: 'Cooling down', text: `Retries in ${coolSec(c)} s${use.text ? ' · ' + use.text : ''}` };
      if (use.limK && !use.okK) return { tone: 'warn', label: kx('Limit exceeded', '한도 초과'), text: use.text };
      if (use.badK || use.limK) return { tone: 'warn', label: 'Some keys have problems', text: use.text };
      if (rl && rl.rem <= 0) return { tone: 'err', label: kx('Limit exceeded', '한도 초과'), text: use.text };
      if (rl && frac >= 0.8) return { tone: 'warn', label: 'Near limit', text: use.text };
      const nk = isAiEngine(k) ? keysOf(k).length : 0;
      return { tone: 'ok', label: u && (!nk || use.okK) ? 'OK' : 'Ready', text: use.text }; // OK only when the current key has worked (a new or unchecked key is just "Ready")
    }
    // Detailed usage in the edit area
    let edUse = null, edUseId = '';
    function fillUsage(box, k) {
      box.textContent = '';
      const u = usageOf(k), c = coolOf(k), rl = rlOf(u);
      // One gray line (today's requests · tokens); details on mouse over
      const tip = [];
      if (u) {
        tip.push(`${u.req} ${pl(u.req, 'request', 'requests')}${u.fail ? ` · ${u.fail} failed` : ''}`);
        if (k === 'deepl') tip.push(`${fmtN(u.tin)} characters sent`);
        else if (k !== 'google') tip.push(`Tokens ${u.est ? '≈ ' : ''}${fmtN(u.tin + u.tout)} (in ${fmtN(u.tin)} · out ${fmtN(u.tout)})`);
        if (rl) tip.push(`Remaining ${rl.w === 'tok' ? 'tokens' : 'requests'}: ${fmtN(rl.rem)} / ${fmtN(rl.lim)} · as of ${fmtT(rl.at)}`);
        const keys = isAiEngine(k) ? keysOf(k) : [];
        keys.forEach((key, i) => {
          const st = u.keys && u.keys[keyTag(key)];
          tip.push(`Key ${i + 1} ${st && KEY_ST[st.st] ? KEY_ST[st.st] + (st.st !== 'ok' ? ` (${fmtT(st.at)})` : '') : 'Not used yet'}`);
        });
      }
      // Average per song once at least 3 songs were translated today (fewer swing too much): tokens, or characters for DeepL
      const per = u && u.songs >= 3 && k !== 'google' ? Math.round((k === 'deepl' ? u.tin : u.tin + u.tout) / u.songs) : 0;
      if (per && u) tip.push(k === 'deepl' ? `${u.songs} songs · about ${fmtN(per)} characters per song` : `${u.songs} songs · about ${u.est ? '≈ ' : ''}${fmtN(per)} tokens per song`);
      const usageText = u ? [`Today ${u.req} ${pl(u.req, 'request', 'requests')}`, k === 'deepl' ? (u.tin ? `${fmtN(u.tin)} characters` : '') : k !== 'google' && u.tin + u.tout ? `Tokens ${u.est ? '≈ ' : ''}${fmtN(u.tin + u.tout)}` : ''].filter(Boolean).join(' · ') : 'No requests yet today.';
      box.append(h('span', null, usageText));
      if (c) box.append(h('span', { class: 'warn' }, ` · ${ut(`Cooling down · retries in ${coolSec(c)} s`)}`));
      box.dataset.tip = tip.map(x => ut(x)).join('\n');
    }
    // When usage changes, only the engine row and the open edit area update
    function renderUsage() {
      engSyncers.forEach(f => { try { f(); } catch (e) {} });
      if (edUse && edUse.isConnected) fillUsage(edUse, edUseId);
    }
    const onUsage = () => { if (root.isConnected && curPage === 'engine') renderUsage(); };
    usageListeners.add(onUsage);
    let usageShown = false;
    const usageTimer = setInterval(() => {
      // Stops once the settings window has been shown and closed
      if (!root.isConnected) { if (usageShown) { clearInterval(usageTimer); usageListeners.delete(onUsage); } return; }
      usageShown = true;
      try { syncQuality(); } catch (e) {} // Rest time ending / starting can change which engine is translating
      if (curPage === 'engine' && Object.keys(cool).some(k => cool[k].until > Date.now() - 6000)) renderUsage();
    }, 5000);

    // Add / edit AI engine (even the built-in Gemini can be switched to another service or deleted here).
    // While the edit window is up the settings behind can't be clicked or reached by keyboard
    const bgInert = on => {
      try { header.inert = on; mainPage.inert = on || !!curPage; paneBox.inert = on || !curPage; } catch (e) {}
    };
    let edOpener = null; // The button that opened the edit window (focus is returned when closed)
    // Esc: if the edit window is up, closes only that (intercepted first so the Spotify settings window doesn't close too)
    const escKey = e => {
      if (e.key !== 'Escape') return;
      if (!editorBox.isConnected || editorBox.hidden) { document.removeEventListener('keydown', escKey, true); return; }
      e.preventDefault(); e.stopPropagation();
      closeEditor();
    };
    function closeEditor() {
      document.removeEventListener('keydown', escKey, true);
      edId = null; bkOpen = false; editorBox.hidden = true; editorBox.textContent = '';
      edUse = null; edUseId = '';
      bgInert(false);
      if (edOpener && edOpener.isConnected) { try { edOpener.focus({ preventScroll: true }); } catch (e) {} }
      edOpener = null;
    }
    // Floats the edit window above the settings window
    function placeEditor() {
      if (editorBox.parentNode !== root) root.append(editorBox);
      bgInert(true);
      document.removeEventListener('keydown', escKey, true);
      document.addEventListener('keydown', escKey, true);
    }
    editorBox.addEventListener('click', e => { if (bkOpen && e.target === editorBox) closeEditor(); });
    editorBox.addEventListener('mousedown', e => { if (e.target === editorBox) e.preventDefault(); }); // Even if the dark area is clicked, focus does not leave the window (Esc keeps working)
    // Clicking behind the window (the dark area) doesn't close it, so a half-typed key isn't lost; it closes via Close, ✕ or Esc.
    // Frame: header / scrolling content / bottom button row. An inner screen with ‹ and ✕, or (dialog) a small window with its own ✕
    function editWindow(title, bodyKids, footKids, titleNode, onDelete, dialog) {
      const x = h('button', { class: 'sko-edx', type: 'button', 'aria-label': dialog ? 'Close' : 'Back' }, icon(dialog ? 'close' : 'left'));
      x.addEventListener('click', () => later(closeEditor));
      // Delete is in the ⋯ menu of the title row, like deleting a song's translation
      const more = onDelete ? moreMenu('More', [{ label: 'Delete engine', icon: 'trash', danger: true, confirm: 'Delete this engine?', yes: 'Delete', fn: onDelete }]).wrap : null;
      const titleEl = h('div', { class: 'sko-edwin-t' }, titleNode || title);
      let head;
      if (dialog) head = [titleEl, more, x];
      else {
        const all = h('button', { class: 'sko-ib sko-pclose', type: 'button', 'aria-label': 'Close' }, icon('close'));
        all.addEventListener('click', () => later(closeSettings));
        head = [x, titleEl, more, all];
      }
      return h('div', { class: 'sko-edwin', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'sko-edwin-h' }, ...head),
        h('div', { class: 'sko-edwin-b' }, ...bodyKids),
        h('div', { class: 'sko-edwin-f' }, ...footKids));
    }
    // Today's usage in the edit window (renderUsage refills it as translations come and go)
    function usageBlock(k) {
      edUse = h('div', { class: 'sko-eduse1' });
      edUseId = k;
      fillUsage(edUse, k);
      return edUse;
    }
    // Built-in engines can be deleted and added back from the service list of the "Add engine" window, next to the AI services
    const BUILTIN_ADD = [['google', 'Google Translate'], ['deepl', 'DeepL']];
    function removeBuiltin(id) {
      if (!S.gone.includes(id)) S.gone.push(id);
      S.order = S.order.filter(k => k !== id); delete S.on[id]; delete cool[id]; dropUsage(id);
      if (id === 'deepl') { setEngKey('deepl', ''); keyStart.delete('deepl'); S.deepl = { ok: false, proxy: '' }; }
      saveSettings();
      later(() => { closeEditor(); renderEngines(); touch(); resync(); });
      toast('Engine deleted');
    }
    function addBuiltin(id) {
      S.gone = S.gone.filter(k => k !== id);
      if (!S.order.includes(id)) S.order.push(id);
      S.on[id] = id === 'google'; // At the end of the list. Like an AI engine just added, Google Translate comes in on; DeepL is turned on when the key is saved with the agreement
      saveSettings();
    }
    // Fills a service select: AI services, then the two built-in engines (one already in the list is greyed out)
    function svcOptions(sel) {
      SERVICES.forEach(x => sel.append(h('option', { value: x.id, 'data-sko-raw': '' }, x.full || x.label)));
      BUILTIN_ADD.forEach(([id, label]) => {
        const o = h('option', { value: id }, label);
        if (S.order.includes(id)) o.disabled = true;
        sel.append(o);
      });
    }
    // Picking another service kind in the "Add engine" window opens that kind's form
    function switchSvc(v) { if (v === 'google') openAddGoogle(); else if (v === 'deepl') openDeepL(true, true); else openEditor('new', v); }
    function svcPicker(current) {
      const sel = h('select', { class: 'sko-sel sko-grow', 'aria-label': 'AI service' });
      svcOptions(sel);
      sel.value = current;
      sel.addEventListener('change', () => { const v = sel.value; later(() => switchSvc(v)); });
      return sel;
    }
    // Model picker: a select like "Concurrent requests" (the browser's own menu with a ✓ on the current one). Models come from the fetched list;
    // the last item "Type a model name…" turns it into a text box for a model not in the list (its ▽ goes back to the list).
    // `input` holds the chosen model (read by the rest of the window). setOptions([{ v: id, label?: readable name }])
    function modelPicker(input) {
      let items = [], typing = false;
      const CUSTOM = '__custom__';
      const sel = h('select', { class: 'sko-sel sko-grow', 'aria-label': 'Model' });
      const back = h('button', { class: 'sko-cchev', type: 'button', 'aria-label': 'Model list', title: 'Model list' });
      back.innerHTML = iconSvg('down');
      const typeBox = h('div', { class: 'sko-cwrap' }, input, back);
      const wrap = h('div', { class: 'sko-mpick' }, sel, typeBox);
      function build() {
        const cur = input.value.trim();
        sel.textContent = '';
        if (!cur) sel.append(h('option', { value: '', disabled: '' }, 'Choose a model'));
        if (cur && !items.some(it => it.v === cur)) sel.append(h('option', { value: cur, 'data-sko-raw': '' }, cur));
        items.forEach(it => sel.append(h('option', { value: it.v, 'data-sko-raw': '' }, it.v)));
        sel.append(h('option', { value: CUSTOM }, 'Type a model name…'));
        sel.value = cur || '';
        sel.hidden = typing; typeBox.hidden = !typing;
      }
      sel.addEventListener('change', () => {
        if (sel.value === CUSTOM) { typing = true; build(); try { input.focus(); } catch (e) {} return; }
        input.value = sel.value; input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      back.addEventListener('click', () => { typing = false; build(); });
      build();
      return { wrap, setOptions: a => { items = a; build(); } };
    }
    // Google Translate needs nothing to set: just add it
    function openAddGoogle() {
      edOpener = document.activeElement;
      edId = 'new';
      editorBox.classList.remove('sko-redraw');
      editorBox.textContent = '';
      const add = h('button', { class: 'sko-b primary', type: 'button' }, 'Add');
      add.addEventListener('click', () => {
        addBuiltin('google');
        later(() => { closeEditor(); renderEngines(); touch(); resync(); });
        toast('Engine added (at the bottom of the list; drag to reorder)');
      });
      editorBox.append(editWindow('Add engine', [
        h('div', { class: 'sko-fl' }, h('div', { class: 'sko-fh' }, h('span', null, 'Service')), h('div', { class: 'sko-ctl' }, svcPicker('google'))),
        h('div', { class: 'sko-hint' }, 'Free web translation, no key needed. Translation only (no styles or review).')
      ], [h('div', { class: 'sko-grow' }), add]));
      editorBox.hidden = false;
      placeEditor();
      try { add.focus({ preventScroll: true }); } catch (e) {}
    }
    // DeepL edit window: key, optional own relay address, the relay notice (must be agreed), test. Nothing is sent before agreement.
    // Adding: opened from the "Add engine" window (service picker on top, no delete, button says Add)
    function openDeepL(turnOn, adding) {
      edOpener = document.activeElement;
      edId = 'deepl';
      editorBox.classList.remove('sko-redraw');
      editorBox.textContent = '';
      let agreed = S.deepl.ok;
      const field = (label, ...kids) => h('div', { class: 'sko-fl' }, h('div', { class: 'sko-fh' }, ...(typeof label === 'string' ? [h('span', null, label)] : label)), ...kids);
      const keyIn = h('textarea', { class: 'sko-in sko-key', rows: '1', wrap: 'off', placeholder: 'xxxxxxxx-xxxx-…:fx', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'API key' });
      keyIn.value = engKey('deepl');
      keyIn.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
      keyIn.addEventListener('input', () => { if (/[\r\n]/.test(keyIn.value)) keyIn.value = keyIn.value.replace(/\s*[\r\n]+\s*/g, ', '); });
      const eye = h('button', { class: 'sko-keyeye', type: 'button', 'aria-label': 'Show', title: 'Show', 'aria-pressed': 'false' });
      eye.innerHTML = iconSvg('eye');
      eye.addEventListener('click', () => { const on = keyIn.classList.toggle('show'); eye.innerHTML = iconSvg(on ? 'eyeOff' : 'eye'); eye.setAttribute('aria-pressed', String(on)); eye.setAttribute('aria-label', on ? 'Hide' : 'Show'); eye.dataset.tip = on ? 'Hide' : 'Show'; });
      const get = h('button', { class: 'sko-link', type: 'button', title: 'A free key (ending in :fx) is available with a DeepL API Free plan. Stored only on this computer.' }, 'Get a key', icon('ext', 'sko-extic'));
      get.addEventListener('click', () => { try { window.open('https://www.deepl.com/your-account/keys', '_blank'); } catch (e) {} });
      const relayIn = h('input', { class: 'sko-in', type: 'text', placeholder: 'https://my-relay.example.workers.dev/{url}', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Relay address' });
      relayIn.value = S.deepl.proxy;
      // One agreement line (details on mouse over); wording follows the relay choice
      const agreeTxt = h('span', null, '');
      const agreeRow = h('label', { class: 'sko-agree' });
      const syncNotice = () => {
        const r = cleanRelay(relayIn.value);
        agreeTxt.textContent = r ? 'I agree that my lyric lines and DeepL key go through the relay I entered' : 'I agree that my lyric lines and DeepL key go through the Spicetify public relay';
        agreeRow.dataset.tip = ut(r
          ? 'Your lyric lines and your DeepL key go through the relay address you entered. Song title and artist are not sent.'
          : 'Your lyric lines and your DeepL key go through the Spicetify public relay (cors-proxy.spicetify.app), a server run by someone else, not by this extension. Song title and artist are not sent. It cannot be turned on without this.');
      };
      const agreeBox = h('input', { type: 'checkbox' });
      agreeBox.checked = agreed;
      agreeBox.addEventListener('change', () => { agreed = agreeBox.checked; staleTest(); });
      agreeRow.append(agreeBox, agreeTxt);
      relayIn.addEventListener('input', syncNotice);
      syncNotice();
      // Own relay: behind a small link unless one is already set
      const relayField = h('div', { class: 'sko-fl' },
        h('div', { class: 'sko-fh' }, h('span', null, 'Relay address')), h('div', { class: 'sko-ctl' }, relayIn),
        h('div', { class: 'sko-hint' }, 'Put {url} where the DeepL address goes. Leave empty to use the Spicetify public relay.'));
      relayField.hidden = !S.deepl.proxy; // Shown from the start only when an own relay is already set
      const relayLink = h('button', { class: 'sko-link sko-relaylink', type: 'button' }, 'Use my own relay server');
      relayLink.hidden = !!S.deepl.proxy;
      relayLink.addEventListener('click', () => { relayField.hidden = false; relayLink.hidden = true; try { relayIn.focus(); } catch (e) {} });
      const note = h('span', { class: 'sko-hint sko-tnote' }, '\u00a0'); // One status line: empty until there is something to say
      const setNote = (text, cls) => { note.textContent = text || '\u00a0'; note.dataset.tip = text; note.className = 'sko-hint sko-tnote' + (cls ? ' ' + cls : ''); };
      const typed = () => normKeys(keyIn.value);
      const relayOk = () => !relayIn.value.trim() || !!cleanRelay(relayIn.value);
      const test = h('button', { class: 'sko-link sko-testlink', type: 'button' }, 'Test connection');
      let testSeq = 0;
      const staleTest = () => { testSeq++; setNote(''); test.disabled = false; };
      [keyIn, relayIn].forEach(el => el.addEventListener('input', staleTest));
      test.addEventListener('click', async () => {
        const keys = splitKeys(typed());
        if (!agreed) return setNote('Agree to the notice first', 'err');
        if (!keys.length) return setNote('Enter the API key first', 'err');
        if (!relayOk()) return setNote('The relay address must start with https:// and contain {url}', 'err');
        const myTest = ++testSeq;
        setNote('Testing…'); test.disabled = true;
        const tStart = Date.now();
        const res = [];
        for (const k of keys) {
          try { const o = await deeplCall(['Hello'], k, cleanRelay(relayIn.value)); res.push({ ok: o[0] }); } catch (e) { res.push({ err: e }); }
        }
        await new Promise(r => setTimeout(r, Math.max(0, 1200 - (Date.now() - tStart))));
        if (myTest !== testSeq) return;
        const bad = res.filter(x => x.err), okN = res.length - bad.length;
        if (!bad.length) setNote(`Connected${res.length > 1 ? ` · all ${res.length} keys` : ''}`, 'fine');
        else if (okN) setNote(`Only ${okN} of ${res.length} keys connect — ${redactKeys(bad[0].err.message || bad[0].err)}`, 'warn');
        else setNote(redactKeys(bad[0].err.message || bad[0].err), bad[0].err && bad[0].err.short === 'Limit exceeded' ? 'warn' : 'err');
        test.disabled = false;
      });
      const save = h('button', { class: 'sko-b primary', type: 'button' }, adding ? 'Add' : 'Done');
      save.addEventListener('click', () => {
        const keyStr = typed();
        if (!relayOk()) return setNote('The relay address must start with https:// and contain {url}', 'err');
        if (keyStr && !agreed) return setNote('Agree to the notice first', 'err');
        if (adding) addBuiltin('deepl');
        setEngKey('deepl', keyStr); keyStart.delete('deepl');
        S.deepl = { ok: agreed && !!keyStr, proxy: cleanRelay(relayIn.value) };
        if (!S.deepl.ok) S.on.deepl = false; // No key or no agreement: it stays off
        else if (turnOn) S.on.deepl = true;
        delete cool.deepl;
        saveSettings();
        later(() => { closeEditor(); renderEngines(); touch(); resync(); });
        toast(S.deepl.ok && S.on.deepl ? 'DeepL is on' : 'DeepL saved');
      });
      editorBox.append(editWindow(adding ? 'Add engine' : 'Edit ' + engInfo('deepl').label, [
        adding ? field('Service', h('div', { class: 'sko-ctl' }, svcPicker('deepl'))) : null,
        agreeRow,
        relayLink,
        relayField,
        field([h('span', null, 'API key'), h('span', { class: 'sko-fhr' }, test, get)], h('div', { class: 'sko-ctl sko-keyrow' }, keyIn, eye), note)
      ], [adding ? h('div', { class: 'sko-grow' }) : usageBlock('deepl'), h('div', { class: 'sko-grow' }), save], null, adding ? null : () => removeBuiltin('deepl')));
      editorBox.hidden = false;
      placeEditor();
      try { keyIn.focus({ preventScroll: true }); } catch (e) {}
    }
    function openEditor(id, preset) {
      if (id === 'deepl') { openDeepL(false); return; }
      // Google Translate: nothing to fix, so only usage is shown
      if (ENGINES[id]) {
        edOpener = document.activeElement;
        edId = id;
        editorBox.classList.remove('sko-redraw');
        editorBox.textContent = '';
        editorBox.append(editWindow('Edit ' + engInfo(id).label, [h('div', { class: 'sko-hint' }, 'This is the built-in engine that needs no key, so there is nothing to set.')], [usageBlock(id), h('div', { class: 'sko-grow' })], null, () => removeBuiltin(id)));
        editorBox.hidden = false;
        placeEditor();
        try { editorBox.querySelector('.sko-edx').focus({ preventScroll: true }); } catch (e) {}
        return;
      }
      const cur = id && id !== 'new' ? customDef(id) : null;
      if (id && id !== 'new' && !cur) return;
      if (!cur && S.custom.length >= MAX_AI) return;
      edOpener = document.activeElement;
      edId = cur ? cur.id : 'new';
      const origSvc = cur ? svcOf(cur).id : '';
      const origKey = cur ? engKey(cur.id) : '';
      const first = !cur && preset && SVC[preset] ? preset : 'gemini'; // The service the "Add engine" window opens with (AI services only)
      const draft = cur ? { svc: origSvc, name: cur.name, base: cur.base, model: cur.model, par: cur.par || 0 } : { svc: first, name: '', base: '', model: '', par: 0 }; // A new engine starts with an empty model box (Gemini then uses the default)
      let keyVal = origKey;
      let nameIn = null, baseIn = null, keyIn = null, modelIn = null, parIn = null, note = null;
      const setNote = (text, cls) => { if (note) { note.textContent = text || '\u00a0'; note.dataset.tip = text; note.className = 'sko-hint sko-tnote' + (cls ? ' ' + cls : ''); } };
      const collect = () => {
        if (nameIn) draft.name = nameIn.value.trim();
        if (baseIn) draft.base = baseIn.value.trim();
        if (keyIn) keyVal = keyIn.value;
        if (modelIn) draft.model = modelIn.value.trim().replace(/^models\//, ''); // The API's own name form (models/…) is dropped, or the request address gets doubled
        if (parIn) draft.par = parseInt(parIn.value, 10) || 0;
      };
      // Builds a temporary engine definition from the typed values (error if the address is wrong)
      const tmpDef = () => {
        const v = SVC[draft.svc];
        let base = '';
        if (v.custom) {
          base = cleanBase(draft.base);
          if (base === null) throw new Error('The address isn’t valid. It must start with https:// (a server on this computer can also use http://localhost)');
          if (!base) throw new Error('Enter the server address');
        } else if (v.type === 'openai') base = v.base;
        else if (v.type === 'anthropic' && cur && cur.type === 'anthropic') base = cur.base; // A Claude engine that used a different address before keeps using that address
        const t = { id: cur ? cur.id : 'ctest', type: v.type, name: draft.name, base, model: draft.model };
        if (draft.par >= 1 && draft.par <= 3) t.par = draft.par;
        return t;
      };
      let drawn = false;
      function draw() {
        const v = SVC[draft.svc];
        const drawn0 = drawn;
        editorBox.classList.toggle('sko-redraw', drawn); // When redrawing after switching service, the entrance animation is left out so it does not flicker
        drawn = true;
        editorBox.textContent = '';
        const field = (label, ...kids) => h('div', { class: 'sko-fl' }, h('div', { class: 'sko-fh' }, ...(typeof label === 'string' ? [h('span', null, label)] : label)), ...kids);
        // Service
        const svcSel = h('select', { class: 'sko-sel sko-grow', 'aria-label': 'AI service' });
        svcOptions(svcSel);
        svcSel.value = draft.svc;
        svcSel.addEventListener('change', () => {
          if (BUILTIN_ADD.some(([bid]) => bid === svcSel.value)) { const v = svcSel.value; later(() => switchSvc(v)); return; } // Google Translate / DeepL have their own forms
          collect();
          const nv = SVC[svcSel.value], pv = SVC[draft.svc];
          if (!nv || nv === pv) return;
          draft.svc = nv.id;
          if (!nv.custom) draft.base = '';
          if (nv.type === 'gemini') draft.model = pv.type === 'gemini' ? draft.model : cur && cur.type === 'gemini' ? cur.model : '';
          else draft.model = cur && nv.id === origSvc ? cur.model : '';
          // Key: emptied when the service is switched so the old service's key isn't sent to the new one (restored if you return)
          if (cur && nv.id === origSvc) { if (!splitKeys(keyVal).length) keyVal = origKey; }
          else if (normKeys(keyVal) === normKeys(origKey)) keyVal = '';
          draw();
        });
        // Name: the window title. ✎ turns it into a field (Enter / leaving keeps it, Esc goes back); saved with "Save"
        nameIn = h('input', { class: 'sko-in sko-tname', type: 'text', placeholder: v.full || v.name || 'Name', maxlength: '40', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Engine name', hidden: '' });
        nameIn.value = draft.name;
        const nameTxt = h('span', { class: 'sko-tn', 'data-sko-raw': '', tabindex: '0', role: 'button', 'aria-label': 'Rename' }, draft.name || v.full || v.name || v.label);
        const titleRow = h('div', { class: 'sko-trow' }, nameTxt, nameIn);
        const defName = () => v.full || v.name || v.label;
        const showName = edit => { nameIn.hidden = !edit; nameTxt.hidden = edit; if (edit) { nameIn.focus(); const n = nameIn.value.length; try { nameIn.setSelectionRange(n, n); } catch (e) {} } };
        let nameBefore = draft.name;
        const startName = () => { nameBefore = nameIn.value; if (!nameIn.value.trim()) nameIn.value = defName(); showName(true); };
        nameTxt.addEventListener('click', startName); // The title itself is the button: click it and type, like a text file
        nameTxt.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startName(); } });
        const doneName = () => { draft.name = nameIn.value.trim() === defName() ? '' : nameIn.value.trim(); nameIn.value = draft.name; nameTxt.textContent = draft.name || defName(); showName(false); };
        nameIn.addEventListener('keydown', e => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') { e.preventDefault(); doneName(); nameTxt.focus(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); nameIn.value = nameBefore; doneName(); nameTxt.focus(); }
        });
        nameIn.addEventListener('blur', () => { if (!nameIn.hidden) doneName(); });
        // Address (custom API only)
        baseIn = null;
        let baseField = null;
        const localWarn = h('div', { class: 'sko-hint warn' }, `The server must allow this app to connect. For example, for Ollama add ${location.origin} to OLLAMA_ORIGINS and restart it.`);
        localWarn.hidden = !v.local;
        if (v.custom) {
          baseIn = h('input', { class: 'sko-in', type: 'text', placeholder: 'e.g. https://example.com/v1', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Server address' });
          baseIn.value = draft.base;
          const syncLocal = () => { localWarn.hidden = !isLocalBase(cleanBase(baseIn.value) || ''); };
          baseIn.addEventListener('input', syncLocal);
          syncLocal();
          baseField = field('Server address', h('div', { class: 'sko-ctl' }, baseIn));
        }
        // API key: a <textarea>, not an <input>, so Chromium doesn't treat it as a password and ask "Save password?"
        keyIn = h('textarea', { class: 'sko-in sko-key', rows: '1', wrap: 'off', placeholder: (v.keyPh || 'API key') + (v.local ? ' (can be empty)' : ''), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'API key' });
        keyIn.value = keyVal;
        const keyCount = h('span', { class: 'sko-kc' }, '');
        const syncCount = () => { const n = splitKeys(keyIn.value).length; keyCount.textContent = n > 1 ? ` · ${n} ${pl(n, 'key', 'keys')}` : ''; };
        keyIn.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
        keyIn.addEventListener('input', () => { if (/[\r\n]/.test(keyIn.value)) keyIn.value = keyIn.value.replace(/\s*[\r\n]+\s*/g, ', '); syncCount(); });
        syncCount();
        const EYE = iconSvg('eye');
        const show = h('button', { class: 'sko-keyeye', type: 'button', 'aria-label': 'Show', title: 'Show', 'aria-pressed': 'false' });
        show.innerHTML = EYE;
        show.addEventListener('click', () => { const on = keyIn.classList.toggle('show'); show.innerHTML = iconSvg(on ? 'eyeOff' : 'eye'); show.setAttribute('aria-pressed', String(on)); show.setAttribute('aria-label', on ? 'Hide' : 'Show'); show.dataset.tip = on ? 'Hide' : 'Show'; });
        const keyHead = [h('span', null, 'API key', keyCount)];
        if (v.keyUrl) {
          const get = h('button', { class: 'sko-link', type: 'button' }, 'Get a key', icon('ext', 'sko-extic'));
          if (v.help !== '') get.dataset.tip = v.help || OAI_HELP; // help: '' = no tooltip
          get.addEventListener('click', () => { try { window.open(v.keyUrl, '_blank'); } catch (e) {} });
          keyHead.push(get);
        }
        // Model
        let modelField;
        const test = h('button', { class: 'sko-link sko-testlink', type: 'button' }, 'Test connection'); // Link on the model's label row: tests the chosen model with one real request
        const mnote = h('div', { class: 'sko-hint sko-mnote', style: 'visibility:hidden' }, '\u00a0'); // Keeps its line even when empty, so the window does not grow when the list loads
        const setM = (t, cls) => { mnote.style.visibility = t ? '' : 'hidden'; mnote.className = 'sko-hint sko-mnote' + (cls ? ' ' + cls : ''); mnote.textContent = t || '\u00a0'; };
        // Model box (same for every service). The suggestions are fetched fresh from the service once a key is in: when the window opens with a key and a moment after a key is typed ("Refresh list" fetches again). A list saved earlier isn't shown, since model lineups change often
        modelIn = h('input', { class: 'sko-in', type: 'text', placeholder: v.type === 'gemini' ? 'e.g. gemini-2.5-flash' : v.modelPh || 'Model name', autocomplete: 'off', spellcheck: 'false', 'aria-label': v.type === 'gemini' ? 'Gemini model' : 'Model name' });
        modelIn.value = draft.model;
        const combo = modelPicker(modelIn);
        // The key check result also goes to the engine row (so a replaced or rejected key isn't shown as "OK" because of earlier requests)
        const markKey = (key, st) => { if (cur && key) noteUse(cur.id, { key, st }); };
        let loadSeq = 0, loadedFor = '', okFor = ''; // okFor: the key|address whose list loaded (= the key works)
        // loadList(quiet): loads the model list with the key (free) and shows the key's status on the key line; the model itself is tested only by "Test connection"
        const loadList = async quiet => {
          collect();
          let d;
          try { d = tmpDef(); } catch (e) { if (!quiet) setM(e.message, 'err'); return; }
          const keys = splitKeys(keyVal);
          if (!keys.length && needsKey(d)) { combo.setOptions([]); loadedFor = ''; if (!quiet) setM('Enter the API key first', 'err'); return; }
          const my = ++loadSeq;
          loadedFor = normKeys(keyVal) + '|' + (d.base || '');
          setM('Loading the model list…'); setNote('Checking the key…');
          const t0 = Date.now();
          const hold = () => new Promise(r => setTimeout(r, Math.max(0, 1500 - (Date.now() - t0)))); // Keeps "loading" on screen long enough to be read
          try {
            let items;
            if (v.type === 'gemini') {
              const list = await fetchGeminiModels(keys);
              if (list.length) { S.models = list.slice(0, 100); saveSettings(); } // Kept only for readable model names elsewhere (not offered as suggestions later)
              items = list.map(m => ({ v: m.id, label: m.name && m.name !== m.id ? m.name : '' }));
            } else items = (await fetchCustomModels(d, keys[0] || '')).map(m => ({ v: m }));
            await hold();
            if (my !== loadSeq) return;
            combo.setOptions(items);
            // The list loaded with this key, so the key works; shown on the key's status line
            if (items.length && (splitKeys(keyVal).length || !needsKey(d))) { okFor = loadedFor; setM(`Models: ${items.length}`); setNote('Connected'); markKey(keys[0], 'ok'); }
            else { setNote(''); setM(items.length ? '' : 'The model list is empty. Type a name instead.'); }
          } catch (e) {
            await hold();
            if (my !== loadSeq) return;
            combo.setOptions([]);
            if (e && e.nextKey) { setM(''); setNote(`Not connected · ${(e && e.message) || e}`, e.short === 'Limit exceeded' ? 'warn' : 'err'); markKey(keys[0], e.short === 'Limit exceeded' ? 'limit' : 'bad'); } // The key itself is the problem: said under the key (limit = orange, others red) and remembered for the engine row
            else { setNote(''); setM(''); } // The list may be unavailable on some servers: the "Test connection" button checks the key and model with one request
          }
        };
        let keyWait = 0;
        keyIn.addEventListener('input', () => {
          clearTimeout(keyWait);
          keyWait = setTimeout(() => {
            if (!keyIn.isConnected) return;
            const k = normKeys(keyIn.value);
            if (!k) { loadSeq++; combo.setOptions([]); loadedFor = ''; setM(''); return; } // No key: no list
            const kb = k + '|' + (baseIn ? baseIn.value.trim() : '');
            if (kb !== loadedFor) loadList(true);
          }, 800);
        });
        // Servers that need no key (Ollama etc.) are checked when the window opens and when the address changes
        const canLoad = () => { try { return !!(splitKeys(keyVal).length || !needsKey(tmpDef())); } catch (e) { return false; } };
        if (canLoad()) setTimeout(() => { if (keyIn.isConnected) loadList(true); }, 300);
        if (baseIn) {
          let baseWait = 0;
          baseIn.addEventListener('input', () => { clearTimeout(baseWait); baseWait = setTimeout(() => { if (!keyIn.isConnected) return; collect(); if (canLoad()) loadList(true); }, 800); });
        }
        const old = v.type === 'gemini' && cur && cur.type === 'gemini' && retired.get(cur.id);
        modelField = field([h('span', null, 'Model'), test], h('div', { class: 'sko-ctl' }, combo.wrap), mnote,
            old ? h('div', { class: 'sko-hint warn' }, kx(`That model has been retired, so it was switched: ${prettyModel(old)} → ${modelLabel(cur.model)}`, `서비스가 끝난 모델이라 바꿨어요: ${prettyModel(old)} → ${modelLabel(cur.model)}`)) : null);
        const PAR_TXT = { 1: 'Slow · safe for limits', 2: 'Normal', 3: 'Fast · may hit limits' };
        // Concurrent requests: how many places 'Free' and 'Literal' split the song to send at once (default 2 for every service)
        const defPar = 2;
        parIn = h('select', { class: 'sko-sel sko-grow', 'aria-label': 'Concurrent requests' },
          ...[1, 2, 3].map(n => h('option', { value: n === defPar ? '0' : String(n) }, `${n}${n === defPar ? ' · default' : ''} (${PAR_TXT[n]})`)));
        parIn.value = String(draft.par && draft.par !== defPar ? draft.par : 0);
        // Concurrent requests: not shown for now (the saved value is kept and used)
        note = h('span', { class: 'sko-hint sko-tnote' }, '\u00a0'); // One status line under the key: empty until there is something to say (keeps its place)
        // Changing the key, model or address during or after a test makes that result stale: it is dropped and the line cleared
        let testSeq = 0;
        const modelName = d => (d.type === 'gemini' ? modelLabel(d.model) : d.model);
        const staleTest = () => { testSeq++; setNote(''); setM(''); test.disabled = false; };
        [keyIn, baseIn].forEach(el => { if (el) el.addEventListener('input', staleTest); });
        // Changing the model drops the old test result (nothing is sent until the button is pressed)
        modelIn.addEventListener('input', () => { testSeq++; setM(''); test.disabled = false; });
        test.addEventListener('click', async () => {
          collect();
          let d;
          try { d = tmpDef(); } catch (e) { return setNote(e.message, 'err'); }
          const keys = splitKeys(keyVal);
          if (!keys.length && needsKey(d)) return setNote('Enter the API key first', 'err');
          if (!d.model) return setM('Enter the model name', 'err');
          const myTest = ++testSeq;
          setM('Testing…'); test.disabled = true;
          const tStart = Date.now();
          // With several keys, checks them one by one
          const res = [];
          for (const k of (keys.length ? keys : [''])) {
            try { await callDef(d, k ? [k] : [], 'test', 'You are a connectivity test.', 'Reply with just "OK".', null, { useId: cur ? cur.id : '' }); res.push(null); }
            catch (e) { res.push(e || new Error('Failed')); }
          }
          await new Promise(r => setTimeout(r, Math.max(0, 1200 - (Date.now() - tStart)))); // "Testing…" stays long enough to be read
          if (myTest !== testSeq) return; // Something was changed meanwhile: this result no longer belongs to what is on screen
          const bad = res.filter(Boolean), okN = res.length - bad.length;
          if (!bad.length) { setM(`Connected (${modelName(d)})`, 'fine'); }
          else if (okN) { setM(`Only ${okN} of ${res.length} keys connect — ${bad[0].message || bad[0]}`, 'warn'); }
          else if (bad[0] && bad[0].nextKey) { setM(''); setNote(`Not connected · ${bad[0].message || bad[0]}`, bad[0].short === 'Limit exceeded' ? 'warn' : 'err'); } // The key is the problem: under the key (limit = orange, others red)
          else setM(bad[0].message || bad[0], 'err'); // Something about the model or the server: under the model
          test.disabled = false;
        });
        const save = h('button', { class: 'sko-b primary', type: 'button' }, cur ? 'Done' : 'Add');
        save.addEventListener('click', () => {
          collect();
          let d;
          try { d = tmpDef(); } catch (e) { return setNote(e.message, 'err'); }
          if (!d.model) return setM('Enter the model name', 'err');
          const nkey = normKeys(keyVal);
          if (cur) {
            const i = S.custom.findIndex(x => x.id === cur.id);
            if (i >= 0) S.custom[i] = Object.assign({ id: cur.id, type: d.type, name: d.name, base: d.base, model: d.model }, d.par ? { par: d.par } : {});
            if (nkey !== engKey(cur.id)) { setEngKey(cur.id, nkey); keyStart.delete(cur.id); }
            retired.delete(cur.id); delete cool[cur.id];
          } else {
            let nid;
            do { nid = 'c' + Math.random().toString(36).slice(2, 8).padEnd(4, '0'); } while (!/^c[a-z0-9]{3,10}$/.test(nid) || S.order.includes(nid) || customDef(nid));
            S.custom.push(Object.assign({ id: nid, type: d.type, name: d.name, base: d.base, model: d.model }, d.par ? { par: d.par } : {}));
            S.order.push(nid); S.on[nid] = true; // A just-added engine is kept on, at the bottom of the order (can be changed by dragging)
            setEngKey(nid, nkey);
          }
          saveSettings();
          // Removing the pressed button happens after this click finishes (so the Spotify settings window doesn't take it for an outside click and close)
          later(() => { closeEditor(); renderEngines(); touch(); resync(); });
          toast(cur ? 'Engine saved' : 'Engine added (at the bottom of the list; drag to reorder)');
        });
        // Delete: in the ⋯ menu of the title row
        const delEngine = cur ? () => {
          S.custom = S.custom.filter(x => x.id !== cur.id);
          S.order = S.order.filter(k => k !== cur.id);
          delete S.on[cur.id]; delete cool[cur.id]; setEngKey(cur.id, ''); keyStart.delete(cur.id); retired.delete(cur.id); dropUsage(cur.id);
          saveSettings();
          later(() => { closeEditor(); renderEngines(); touch(); resync(); });
          toast('Engine deleted');
        } : null;
        // Fields in one same-shaped column: (service, only when adding) · (server address) · API key · model · concurrent requests · today's usage.
        // Bottom row: Delete (red text, far left) · Close / Save on the right
        editorBox.append(editWindow(cur ? 'Edit ' + engInfo(cur.id).label : 'Add engine', [
          cur ? null : field('Service', h('div', { class: 'sko-ctl' }, svcSel)),
          baseField,
          // Test connection sits next to the key it checks (the result shows under the key)
          field(keyHead, h('div', { class: 'sko-ctl sko-keyrow' }, keyIn, show), note, localWarn),
          modelField
        ], [cur ? usageBlock(cur.id) : h('div', { class: 'sko-grow' }), h('div', { class: 'sko-grow' }), save], cur ? titleRow : null, delEngine));
        if (drawn0 && !editorBox.hidden && !cur) { try { svcSel.focus({ preventScroll: true }); } catch (e) {} } // After redrawing for a service switch, focus stays on the same field
      }
      draw();
      editorBox.hidden = false;
      placeEditor();
      try { (cur ? editorBox.querySelector('.sko-key') : editorBox.querySelector('.sko-edwin-b select')).focus({ preventScroll: true }); } catch (e) {}
    }

    // Translation style: the three main styles in one segmented control on the main screen
    const styleKeys = Object.keys(STYLES);
    const styleInd = h('i', { class: 'sko-ind', 'aria-hidden': 'true' });
    const styleBox = h('div', { class: 'sko-styles', role: 'radiogroup', 'aria-label': 'Translation style' }, styleInd);
    const styleCards = styleKeys.map(k => {
      const card = h('div', { class: 'sko-style', role: 'radio', 'data-k': k }, h('div', { class: 'sko-sname' }, STYLES[k]));
      return { k, card };
    });
    function syncStyles() {
      const at = styleKeys.indexOf(S.style);
      styleCards.forEach(({ k, card }, i) => {
        const on = S.style === k;
        card.classList.toggle('on', on);
        card.setAttribute('aria-checked', String(on));
        card.setAttribute('aria-description', ut(k === 'free' && !KO() ? LU().free || STYLE_INFO[k].short : STYLE_INFO[k].short)); // For screen readers; the panel shows only the name
        card.tabIndex = i === Math.max(0, at) ? 0 : -1;
      });
      styleInd.style.transform = `translateX(${Math.max(0, at) * 100}%)`;
      styleInd.style.opacity = at < 0 ? '0' : '1';
    }
    function pickStyle(k, focus) {
      if (!STYLES[k]) return;
      S.style = k; saveSettings();
      syncStyles();
      if (focus) styleCards.find(c => c.k === k).card.focus();
      refreshNow(); // The button offers to translate again in the chosen style
    }
    styleCards.forEach(({ k, card }, i) => {
      card.addEventListener('click', () => pickStyle(k));
      card.addEventListener('keydown', e => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pickStyle(k); return; }
        const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        pickStyle(styleKeys[(i + step + styleKeys.length) % styleKeys.length], true); // Choosing with arrow keys selects at once (same as radio buttons)
      });
      styleBox.append(card);
    });
    const swReview = sw(S.review, v => { S.review = v; saveSettings(); if (v) { leftSeen.delete(trackUri()); reviewNow(); } }, 'Review'); // Turning on applies right away to the song being heard
    const swFill = sw(S.skipFill, v => { S.skipFill = v; saveSettings(); }, 'Don’t translate ad-lib lines'); // If off (default) everything is translated
    const swNameSearch = sw(S.nameSearch, v => { S.nameSearch = v; saveSettings(); }, 'Look up Korean spellings of names');
    function syncAdv() {
      swNameSearch.querySelector('input').checked = S.nameSearch;
    }
    syncAdv();
    const nameRow = row('Look up Korean spellings of names', 'Looks up how this song’s artists and producers are written in Korean on Wikidata.', swNameSearch, true);
    // Adjusts the screen when settings change by importing a backup
    const syncMethod = () => {
      syncAdv();
      syncStart();
      syncStyles();
      swReview.querySelector('input').checked = S.review;
      swFill.querySelector('input').checked = S.skipFill;
      syncLang();
    };
    syncStyles();
    const fillRow = row('Don’t translate ad-lib lines', 'Lines like “Yeah”, “Oh” or “Ha ha” are left as they are.', swFill, true);
    const modeBox = h('div', { class: 'sko-modes' },
      row('Review', 'Fixes awkward lines in one more pass after translating (1 extra request)', swReview),
      fillRow,
      nameRow);
    // Options that need an AI are greyed out when the engine that actually translates (the top usable one) is Google Translate or DeepL; their values are kept
    const qNote = h('div', { class: 'sko-hint sko-qnote', hidden: '' }, '');
    const syncQuality = () => {
      const list = usableEngines();
      const top = list.find(k => !(cool[k] && cool[k].until > Date.now())) || list[0] || ''; // An engine resting after hitting its limit is skipped (the next one translates)
      const off = !!top && !isAiEngine(top);
      modeBox.classList.toggle('sko-qoff', off);
      modeBox.querySelectorAll('input').forEach(i => { i.disabled = off; });
      qNote.hidden = !off;
      qNote.textContent = off ? (top === 'deepl' ? kx('DeepL doesn’t support this.', 'DeepL에서는 지원하지 않습니다.') : kx('Google Translate doesn’t support this.', 'Google 번역에서는 지원하지 않습니다.')) : '';
    };
    syncers.push(syncQuality); syncQuality();
    // Language selection (top of the settings window, display and translation language side by side), built from UI_LANGS / TR_LANGS so it works as languages are added.
    // Changing the translation language switches the store, in-progress translation and examples; changing the display language closes and reopens the settings window
    const langPick = (caption, list, get, onPick, extra, mini) => {
      const sel = h('select', Object.assign({ class: 'sko-sel', 'aria-label': caption }, extra || {}));
      list.forEach(([k, name]) => sel.append(h('option', { value: k, 'data-sko-raw': '' }, name))); // Language names are kept in that language's own script regardless of display language
      sel.value = get();
      sel.addEventListener('change', () => onPick(sel.value));
      // Tab row pill: the select is laid invisibly over the whole pill so pressing anywhere opens the list; the visible name and ▾ are drawn next to the caption
      const val = h('span', { class: 'sko-lval', 'data-sko-raw': '' });
      const upd = () => { const hit = list.find(([k]) => k === sel.value); val.textContent = hit ? hit[1] : ''; };
      sel.addEventListener('change', upd); upd();
      return { sel, upd, cell: h('label', { class: mini ? 'sko-lmini' : 'sko-lcell' }, h('span', { class: 'sko-lcap' }, caption), val, h('span', { class: 'sko-lchev', 'aria-hidden': 'true' }), sel) };
    };
    // The same select is built in two places: in the top notice on first install (or when the Spotify language changes) and at the bottom of the 'Display' tab
    const picks = [];
    const makeLangRow = () => {
      const ui = langPick('Interface language', UI_LANGS, () => S.ui, k => {
        if (S.ui === k) return;
        setUi(k);
        later(() => { closeSettings(); openSettings(); });
      }, { 'data-ui': '' });
      const tr = langPick('Translate into', TR_LANGS, () => S.lang, k => {
        if (S.lang === k) return;
        setLang(k); syncLang(); toast(LU().toast);
      }, { 'data-lang': '' });
      const note = h('div', { class: 'sko-lnote' }, '');
      picks.push({ ui, tr, note });
      return h('div', { class: 'sko-langbar' }, h('div', { class: 'sko-langrow' }, ui.cell, tr.cell), note);
    };
    // Translation language: a row on the main screen (the interface language is on the "Other" screen)
    const trPick = langPick('Translate into', TR_LANGS, () => S.lang, k => {
      if (S.lang === k) return;
      setLang(k); syncLang(); toast(LU().toast);
    }, { 'data-lang': '' });
    trPick.sel.classList.add('sko-se');
    picks.push({ ui: null, tr: trPick, note: { textContent: '' } });
    const langRow = h('div', { class: 'sko-r sko-tlang' }, h('span', { class: 'sko-rn' }, 'Translation language'), trPick.sel);
    const reopen = () => later(() => { closeSettings(); openSettings('etc'); });
    const uiPick = langPick('Interface language', UI_LANGS, () => S.ui, k => {
      if (S.ui === k) return;
      setUi(k);
      reopen();
    }, { 'data-ui': '', 'aria-label': 'Interface language' }, true);
    uiPick.sel.classList.add('sko-se');
    picks.push({ ui: uiPick, tr: null, note: { textContent: '' } });
    // Language notice: first install only (languages can be changed any time at the right of the tab row); closing with ✕ is remembered
    let langNotice = null;
    if (!S.uiSeen) {
      const title = 'Choose your languages';
      const x = h('button', { class: 'sko-edx', type: 'button', 'aria-label': 'Close', title: 'Close' }, icon('close'));
      // One plain line: languages were set to match Spotify; "Change" opens the two pickers under it
      const uiName = (UI_LANGS.find(([k]) => k === S.ui) || [])[1] || '';
      const more = makeLangRow();
      more.hidden = true;
      const change = h('button', { class: 'sko-link sko-lnchg', type: 'button' }, 'Change');
      change.addEventListener('click', () => { more.hidden = false; change.hidden = true; });
      const card = h('div', { class: 'sko-langnote slim', role: 'region', 'aria-label': title },
        h('div', { class: 'sko-ln-h' }, h('div', { class: 'sko-ln-t' }, `Languages set to match Spotify (${uiName})`), change, x),
        more);
      langNotice = h('div', { class: 'sko-nfold' }, h('div', { class: 'sko-fold-in' }, card));
      x.addEventListener('click', () => {
        S.uiSeen = detectUi(); saveSettings();
        langNotice.classList.add('gone'); langNotice.inert = true;
        setTimeout(() => { try { langNotice.remove(); } catch (e) {} }, 320);
        toast('Translation language is on this screen, interface language under Other');
      });
    }
    function syncLang() {
      picks.forEach(pk => {
        if (pk.tr) { pk.tr.sel.value = S.lang; pk.tr.upd(); }
        if (pk.ui) { pk.ui.sel.value = S.ui; pk.ui.upd(); }
        pk.note.textContent = LU().note + 'Each language keeps its own saved translations.';
      });
      syncStyles();
      fillRow.hidden = LATIN_T(); // Does not apply when translating into a Latin-script language (English, Spanish, Portuguese)
      nameRow.hidden = !KO(); // Finding Hangul spellings of names is only for Korean translation
    }
    // When to translate (1.20.0): keep translating the next songs, and whether saved translations show without pressing
    const alwaysSw = sw(S.start === 'always', v => {
      S.start = v ? 'always' : 'press';
      if (!v && enabled) { pressedUri = trackUri(); autoChecked = trackUri(); } // The song on screen stays as it is
      saveSettings(); syncStart();
    }, 'Keep translating');
    const savedSw = sw(S.savedShow === 'auto', v => {
      S.savedShow = v ? 'auto' : 'press';
      if (v && !enabled) { autoChecked = ''; schedule(0); } // The song on screen shows its saved translation now
      saveSettings(); syncStart();
    }, 'Show saved translations right away');
    const alwaysRow = h('div', { class: 'sko-r sko-startrow' }, h('span', { class: 'sko-rn' }, 'Keep translating the next songs'), alwaysSw);
    const savedRow = h('div', { class: 'sko-r sko-startrow sko-savedrow' }, h('span', { class: 'sko-rn' }, 'Show saved translations right away'), savedSw);
    function syncStart() {
      alwaysSw.querySelector('input').checked = !pressOnly();
      const lock = !pressOnly(); // Keep translating: saved translations always show right away
      const input = savedSw.querySelector('input');
      input.checked = lock || S.savedShow === 'auto';
      input.disabled = lock;
      savedRow.classList.toggle('sko-dis', lock);
    }
    syncStart();

    // Display: level sliders (the whole row is the handle; it follows the finger and settles on a level). The real lyrics next to the panel are the preview
    const disp = h('div', { class: 'sko-disp' });
    // late: the value moves the whole lyrics layout (size, spacing), which stops the screen for a moment, so while dragging it waits until the finger rests or lets go (1.29.2)
    const PEEK_MS = 800;
    let peekTimer = 0;
    const peekEnd = () => { clearTimeout(peekTimer); root.classList.remove('sko-peek'); };
    const peekOff = () => { clearTimeout(peekTimer); peekTimer = setTimeout(peekEnd, PEEK_MS); };
    const coversLyrics = () => {
      const p = root.getBoundingClientRect();
      return Array.from(document.querySelectorAll('#SpicyLyricsPage')).some(e => { const r = e.getBoundingClientRect(); return r.width && r.height && r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top; });
    };
    const LATE_MS = 140, SETTLE_MS = 60, GRAB_PX = 48;
    function slider(name, key, labels, def, get, put, late) {
      const n = labels.length;
      const fill = h('u'), knob = h('b');
      const dots = labels.slice(0, -1).map((_, i) => { const d = h('em'); d.style.left = `${(i + 1) / n * 100}%`; return d; });
      const track = h('div', { class: 'sko-sl-tr', role: 'slider', tabindex: '0', 'data-sl': key, 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': String(n - 1) }, dots, fill, knob);
      const val = h('span', { class: 'sko-sl-v' });
      // While a bar is used the rest of the panel clears so the lyrics under it show (1.30.0); it comes back PEEK_MS after letting go
      const peekOn = () => {
        clearTimeout(peekTimer);
        if (!coversLyrics()) return;
        root.querySelectorAll('.sko-sl.sko-peeked').forEach(e => { if (e !== box) e.classList.remove('sko-peeked'); });
        box.classList.add('sko-peeked'); root.classList.add('sko-peek');
      };
      const commitIn = (i, ms) => { clearTimeout(timer); timer = setTimeout(() => commit(i), ms); };
      const box = h('div', { class: 'sko-sl' }, track, h('span', { class: 'sko-sl-n' }, name), val);
      const fit = x => Math.min(n - 1, Math.max(0, x));
      let shown = -1, cur = 0, timer = 0;
      const draw = x => { // x: level, fractional while dragging. Returns the nearest level
        cur = fit(x);
        // Both parts are as wide as the bar and only move sideways (transform): the compositor keeps them moving while the lyrics are laid out
        fill.style.transform = knob.style.transform = `translateX(${((cur + 1) / n * 100 - 100).toFixed(3)}%)`;
        const i = Math.round(fit(x));
        box.classList.toggle('chg', i !== def);
        if (i !== shown) { shown = i; val.textContent = labels[i]; track.setAttribute('aria-valuenow', String(i)); track.setAttribute('aria-valuetext', ut(labels[i])); }
        return i;
      };
      const commit = i => { clearTimeout(timer); if (i === get()) return; put(i); saveSettings(); applyPrefs(); ensureUi(); };
      track.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.preventDefault();
        const r = track.getBoundingClientRect(), x0 = e.clientX, pid = e.pointerId;
        const at = x => (x - r.left) / (r.width || 1) * n - 1;
        // Grabbed away from the knob: it does not jump there, the distance closes over the first GRAB_PX of the drag
        const off = cur - fit(at(x0));
        const pos = x => fit(at(x)) + off * Math.max(0, 1 - Math.abs(x - x0) / GRAB_PX);
        let moved = false;
        try { track.setPointerCapture(pid); } catch (x) {}
        try { track.focus({ preventScroll: true }); } catch (x) {}
        const move = ev => {
          if (ev.pointerId !== pid || (!moved && Math.abs(ev.clientX - x0) < 3)) return;
          if (!moved) peekOn();
          moved = true; box.classList.add('drag');
          const i = draw(pos(ev.clientX));
          if (late) commitIn(i, LATE_MS); else commit(i);
        };
        const end = ev => {
          if (ev.pointerId !== pid) return;
          track.removeEventListener('pointermove', move);
          track.removeEventListener('pointerup', end);
          track.removeEventListener('pointercancel', end);
          box.classList.remove('drag');
          if (!moved && ev.type !== 'pointercancel') peekOn();
          peekOff();
          if (ev.type === 'pointercancel') { clearTimeout(timer); draw(get()); return; }
          // A press without dragging picks the level whose part of the bar was pressed
          const i = fit(moved ? Math.round(pos(ev.clientX)) : Math.ceil(at(ev.clientX)));
          draw(i);
          if (moved && late) commitIn(i, SETTLE_MS); else commit(i); // The bar starts settling first
        };
        track.addEventListener('pointermove', move);
        track.addEventListener('pointerup', end);
        track.addEventListener('pointercancel', end);
      });
      track.addEventListener('keydown', e => {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        const to = step ? shown + step : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
        if (to === null) return;
        e.preventDefault();
        const i = fit(to);
        peekOn(); peekOff();
        draw(i);
        if (late && e.repeat) commitIn(i, LATE_MS); else commit(i);
      });
      draw(get());
      return box;
    }
    function renderDisplay() {
      disp.textContent = '';
      const d = defaults();
      const lv = key => [() => S[key], i => { S[key] = i; }];
      // Line gap in one row: Spicy's gap (default) = widening off / slightly wide · wide · wider = widening on + 3 levels
      const gap = [() => (S.gapOn ? S.gapLv + 1 : 0), i => { S.gapOn = i > 0; if (i > 0) S.gapLv = i - 1; }];
      disp.append(
        h('h2', null, 'Display'),
        slider('Text size', 'sizeLv', ['Default', 'Large', 'Larger'], d.sizeLv, ...lv('sizeLv'), true),
        slider('Brightness', 'brightLv', ['Default', 'Bright', 'Brighter'], d.brightLv, ...lv('brightLv')),
        slider('Line spacing', 'gap', ['Default', 'Slightly wide', 'Wide', 'Wider'], d.gapOn ? d.gapLv + 1 : 0, ...gap, true),
        slider('Nearby blur', 'blurLv', ['Default', 'Strong', 'Stronger'], d.blurLv, ...lv('blurLv')));
    }
    renderDisplay();
    syncLang();

    // ═══════════ 4) Saved lyrics tab ═══════════
    const LIB_PAGE = 50; // The list shows 50 songs at a time, the rest via "Show more" (the window opens lightly even with hundreds of songs)
    let lib = { rev: -1, items: [], bytes: 0, ready: false };
    let libLoading = false, libAgain = false, libShown = LIB_PAGE, libQuery = '', libScroll = 0, detailUri = '';
    const statCount = h('b', null, '–');
    const statBytes = h('b', null, '–');
    let libMenu = null; // Built with the backup actions below
    const stats = h('div', { class: 'sko-stats' },
      h('div', { class: 'sko-stat' }, statCount, h('span', null, 'Saved songs')),
      h('div', { class: 'sko-stat' }, statBytes, h('span', null, 'Saved size (approx.)')));
    const search = h('input', { class: 'sko-in sko-search', type: 'text', placeholder: 'Search by song title or artist', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Search saved lyrics' });
    const libList = h('div', { class: 'sko-lib' });
    const libMore = h('button', { class: 'sko-b', type: 'button' }, 'Show more');
    libMore.hidden = true;
    const emptyNote = h('div', { class: 'sko-empty', hidden: '' }, 'No saved translations yet.\nTranslate a song with the translation button in the lyrics view and it will show up here.');
    const libHead = h('div', { class: 'sko-lhead' });
    const libWrap = h('div', { class: 'sko-lw', hidden: '' }, libHead, libList, libMore);
    // Scrolling to the end loads the next songs ("Show more" stays as a fallback)
    const moreIo = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(es => { if (es.some(en => en.isIntersecting) && !libMore.hidden && !libWrap.hidden) libMore.click(); }, { root: paneBox, rootMargin: '160px' })
      : null;
    if (moreIo) moreIo.observe(libMore);

    // Songs without a cover (saved earlier) are quietly fetched from Spotify when they appear in the list and stored; ♪ if not obtained
    const coverQ = [], coverFail = new Set(), rowCov = new WeakMap();
    let coverBusy = 0, coverBudget = 150;
    const setCover = (el, u) => { el.textContent = ''; el.style.backgroundImage = `url("${String(u).replace(/["\\\s]/g, '')}")`; };
    function runCovers() {
      while (coverBusy < 2 && coverQ.length && coverBudget > 0) {
        const c = coverQ.shift();
        coverBudget--; coverBusy++;
        fetchCoverUrl(c.uri)
          .then(async u => {
            if (!u) { coverFail.add(c.uri); return; }
            c.it.img = u;
            setCover(c.cov, u);
            const rec = await dbGet(c.uri);
            if (rec && !rec.img) { rec.img = u; await dbPut(rec, true); }
          })
          .catch(() => coverFail.add(c.uri))
          .finally(() => { coverBusy--; if (root.isConnected) runCovers(); });
      }
    }
    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(es => es.forEach(en => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        const c = rowCov.get(en.target);
        if (c && !c.it.img && !coverFail.has(c.uri)) { coverQ.push(c); runCovers(); }
      }), { root: paneBox, rootMargin: '120px' })
      : null;

    const metaText = it => [`${it.n} ${pl(it.n, 'line', 'lines')}`, engineText(it.engine, it.model), styleName(it.style), fmtDate(it.time), it.ed ? `Edited ${it.ed} ${pl(it.ed, 'line', 'lines')}` : ''].filter(Boolean).join(' · ');
    function libRow(it) {
      const cov = h('div', { class: 'sko-lcov', 'aria-hidden': 'true' }, it.img ? '' : '♪');
      if (it.img) setCover(cov, it.img);
      const open = h('button', { class: 'sko-lopen', type: 'button', 'aria-label': `View lyrics of ${it.title || 'Untitled'}` },
        cov,
        h('div', { class: 'sko-ltxt' },
          h('div', { class: 'sko-lt' }, it.title ? h('span', { 'data-sko-raw': '' }, it.title) : 'Untitled', it.uri === trackUri() ? h('span', { class: 'now' }, 'Playing') : null),
          h('div', { class: 'sko-la' }, it.artist ? h('span', { 'data-sko-raw': '' }, it.artist + ' · ') : null, `${it.n} ${pl(it.n, 'line', 'lines')}`, it.engine ? ` · ${engineText(it.engine, it.model)}` : '')),
        h('div', { class: 'sko-ldate', title: metaText(it) }, shortDate(it.time)),
        icon('right', 'sko-lgo'));
      open.addEventListener('click', () => showDetail(it.uri));
      // Cover · title · artist · lines · engine · date; style and deleting are in the song's detail
      const r = h('div', { class: 'sko-lrow', 'data-uri': it.uri }, open);
      if (!it.img && io && trackIdOf(it.uri) && !coverFail.has(it.uri)) { rowCov.set(r, { uri: it.uri, cov, it }); io.observe(r); }
      return r;
    }
    function visibleItems() {
      const q = libQuery.trim().toLowerCase();
      return q ? lib.items.filter(it => (it.title + ' ' + it.artist).toLowerCase().includes(q)) : lib.items;
    }
    function renderLib() {
      statCount.textContent = lib.ready ? lib.items.length.toLocaleString(UI_LOC[S.ui]) : '–';
      statBytes.textContent = lib.ready ? fmtBytes(lib.bytes) : '–';
      const total = lib.ready ? lib.items.length : 0;
      emptyNote.hidden = !(lib.ready && !total);
      libWrap.hidden = lib.ready && !total; // The list is always open (empty: only the notice)
      search.hidden = false; // Shown even when nothing is saved yet
      if (io) io.disconnect();
      libList.textContent = '';
      libMore.hidden = true;
      if (libWrap.hidden) return;
      if (!lib.ready) { libList.append(h('div', { class: 'sko-empty' }, 'Loading…')); return; }
      const all = visibleItems();
      if (!all.length) { libList.append(h('div', { class: 'sko-empty' }, `No songs match “${libQuery.trim()}”.`)); return; }
      libHead.textContent = `Most recently translated · ${all.length.toLocaleString(UI_LOC[S.ui])} ${pl(all.length.toLocaleString(UI_LOC[S.ui]), 'song', 'songs')}`;
      all.slice(0, libShown).forEach(it => libList.append(libRow(it)));
      libMore.hidden = all.length <= libShown;
      libMore.textContent = `Show more (${all.length - libShown} more ${pl(all.length - libShown, 'song', 'songs')})`;
    }
    // Reads the store to build the song list and size (reads every full translation but keeps only a summary)
    async function loadLib() {
      if (libLoading) { libAgain = true; return; }
      libLoading = true;
      try {
        const rev = dbRev;
        const items = [];
        let bytes = 0;
        for (const r of await dbAll()) {
          if (!r || typeof r.uri !== 'string') continue;
          const b = recBytes(r);
          bytes += b;
          items.push({
            uri: r.uri, title: String(r.title || ''), artist: String(r.artist || ''), img: String(r.img || ''),
            engine: String(r.engine || ''), model: String(r.model || ''), style: String(r.style || ''),
            time: Number(r.time) || 0, n: Array.isArray(r.pairs) ? r.pairs.length : 0, ed: editsOf(r).size, bytes: b
          });
        }
        items.sort((a, b) => b.time - a.time);
        lib = { rev, items, bytes, ready: true };
        renderLib();
        if (libMenu) libMenu.refresh();
      } finally { libLoading = false; if (libAgain) { libAgain = false; loadLib(); } }
    }
    // Re-reads only when the store changed and this tab is visible
    function refreshLib() {
      if (curPage !== 'store') return;
      if (!lib.ready || lib.rev !== dbRev) loadLib();
    }
    // When the song changes, only the "playing" mark moves (no redraw)
    function markNow() {
      const cur = trackUri();
      libList.querySelectorAll('.sko-lrow').forEach(r => {
        const t = r.querySelector('.sko-lt');
        const mark = t && t.querySelector('.now');
        const on = r.dataset.uri === cur;
        if (on && !mark) t.append(h('span', { class: 'now' }, 'Playing'));
        else if (!on && mark) mark.remove();
      });
    }
    search.addEventListener('input', () => { libQuery = search.value; libShown = LIB_PAGE; renderLib(); });
    libMore.addEventListener('click', () => { libShown += LIB_PAGE; renderLib(); });
    async function removeSong(uri) {
      await deleteSaved(uri);
      toast('Deleted the saved translation');
      loadLib();
    }

    // Source and translation of one song (in lyric order); pressing a translation edits it
    const dView = h('div', { class: 'sko-sec', hidden: '' });
    let detail = null; // { title, menu } of the song being shown (for the panel header)
    let editing = null; // The edit field currently open: { row, finish(save): Promise<boolean>, focus() }
    const leaveEdit = save => (editing ? editing.finish(save) : Promise.resolve(true));
    // Bumped whenever the detail is opened or closed; if the user moves elsewhere during a redraw after a store change, drawing stops
    let detailNav = 0;
    async function closeDetail() {
      detailNav++;
      if (!(await leaveEdit(true))) await leaveEdit(false); // If there is content being edited, saves it and leaves (discarded if it cannot be saved)
      detailUri = ''; detail = null;
      dView.hidden = true; storeMain.hidden = false;
      head();
      paneBox.scrollTop = libScroll;
      refreshLib();
    }
    // startFilt: line group to show first ('edited' = hand-fixed, 'fixed' = review-fixed, none = all)
    let detPlayTick = 0;
    let detPlayHook = null; // Player listener of the song detail's play button (one at a time)
    let detailSig = ''; // Shape of the record being shown (translation, fixed lines, review record). Redrawn when it changes in the store
    const recSig = r => JSON.stringify([r && r.pairs, r && r.edits, r && r.fixes, r && r.style, r && r.engine]);
    // refreshNav: detailNav at that moment when redrawing after a store change (not opened by the user, so the counter isn't raised and the list scroll position stays)
    async function showDetail(uri, startFilt, refreshNav) {
      const byUser = refreshNav === undefined;
      const nav = byUser ? ++detailNav : refreshNav;
      if (byUser && !detailUri) libScroll = paneBox.scrollTop; // Scroll position when opened from the list (used when returning)
      await leaveEdit(false);
      if (nav !== detailNav) return;
      detailUri = uri;
      const rec = await dbGet(uri);
      if (detailUri !== uri || nav !== detailNav) return;
      if (!rec) { detailUri = ''; loadLib(); return; }
      const raw = (Array.isArray(rec.pairs) ? rec.pairs : []).filter(p => Array.isArray(p) && p[0] && p[1]);
      // Copy for the screen: a fix changes this array, and goes into the copy button too
      const pairs = (await orderedPairsFor(uri, raw)).map(p => [p[0], p[1]]);
      if (detailUri !== uri || nav !== detailNav) return;
      if (!byUser && editing) return false; // A line was opened while this redraw was reading the store: that field stays, and closing it draws again (1.31.1)
      detailSig = recSig(rec);
      let edited = editsOf(rec); // Fixed lines: original -> first translation
      const fixes = fixesOf(rec); // Review-fixed lines: original -> {from, to}
      const copyLyrics = async () => {
        await leaveEdit(true);
        const head = `${rec.title || ''}${rec.artist ? ' — ' + rec.artist : ''}`.trim();
        const ok = await copyText((head ? head + '\n\n' : '') + pairs.map(p => p[0] + '\n' + p[1]).join('\n\n') + '\n');
        toast(ok ? 'Copied' : 'Couldn’t copy');
      };
      // The button below depends on the chosen card (All: delete song / Fixed by hand: restore all fixed lines / Changed by review: undo all review), so gathering lines can't delete the whole song. All three need one more press.
      // Copy and delete are in the ⋯ menu next to the title
      const dMenu = moreMenu('More', [
        { label: 'Copy lyrics', icon: 'copy', fn: copyLyrics },
        { label: 'Delete this song’s translation', icon: 'trash', danger: true, confirm: 'Delete this song’s translation?', yes: 'Delete', fn: async () => { await leaveEdit(false); await removeSong(uri); if (detailUri === uri) closeDetail(); } }
      ]);
      // Restore-all shows next to the chips only while "Edited by you" / "Changed by review" is chosen
      const undoEd = confirmBtn('Reset all lines you edited', 'Reset all edited lines to the original?', 'Reset', () => doRevertEdits(undoEd));
      undoEd.classList.add('sm', 'sko-chiplink');
      undoEd.dataset.tip = 'Restores the lines you edited to their translation from before your edits. The song and other lines stay as they are';
      const undoFx = confirmBtn('Undo all review fixes', 'Undo all review fixes?', 'Undo', () => doRevert(null, undoFx));
      undoFx.classList.add('sm', 'sko-chiplink');
      undoFx.dataset.tip = 'Restores the lines fixed by review to their translation from before the review. The song and other lines stay as they are';
      const syncAct = () => { undoEd.hidden = filt !== 'edited'; undoFx.hidden = filt !== 'fixed'; };
      // Re-translation uses only the one button in the current-song area below (two identical buttons would confuse)
      const subEl = h('div', { class: 'sko-dsub' });
      // Progress ring: one turn = the whole song. r=11 in a 30 box; the dash offset follows the playing position (once a second and on pause / resume)
      const RING_C = 2 * Math.PI * 11;
      const pvArc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      for (const [k, v] of Object.entries({ cx: 15, cy: 15, r: 11, fill: 'none', stroke: '#fff', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-dasharray': RING_C.toFixed(2), 'stroke-dashoffset': RING_C.toFixed(2), transform: 'rotate(-90 15 15)' })) pvArc.setAttribute(k, v);
      const pvRing = h('span', { class: 'pv-ring' });
      pvRing.innerHTML = '<svg viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="11" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2.6"/></svg>';
      pvRing.firstChild.append(pvArc);
      // Cover = play button (1.24.0): hover shows ▶, press plays the song. While it plays: moving ring, hover shows ❚❚ (press = pause / resume)
      const dcov = h('button', { class: 'sko-dcov sko-dplay', type: 'button' }, rec.img ? '' : '♪');
      if (rec.img) setCover(dcov, rec.img);
      dcov.append(h('span', { class: 'sko-pov', 'aria-hidden': 'true' }, icon('play', 'pv-play'), icon('pause', 'pv-pause'), pvRing));
      const dnow = h('span', { class: 'sko-dnow' }, 'Playing');
      const ringTo = () => {
        let f = 0;
        try { const d = Spicetify.Player.getDuration ? Spicetify.Player.getDuration() : 0; f = d > 0 ? Math.min(1, Math.max(0, (Spicetify.Player.getProgress() || 0) / d)) : 0; } catch (e) {}
        pvArc.setAttribute('stroke-dashoffset', (RING_C * (1 - f)).toFixed(2));
      };
      const isPlayingNow = () => { try { return !!(Spicetify.Player.isPlaying && Spicetify.Player.isPlaying()); } catch (e) { return false; } };
      const syncPlay = () => {
        const on = trackUri() === uri && isPlayingNow();
        dcov.classList.toggle('playing', on);
        dcov.classList.toggle('current', trackUri() === uri); // This song is the one loaded in the player (playing or paused): the ring stays
        dnow.hidden = trackUri() !== uri;
        ringTo();
        dcov.setAttribute('aria-label', ut(on ? 'Pause' : trackUri() === uri ? 'Resume' : 'Play this song'));
      };
      dcov.addEventListener('click', async () => {
        try {
          if (trackUri() === uri) { if (Spicetify.Player.togglePlay) await Spicetify.Player.togglePlay(); }
          else if (Spicetify.Player.playUri) await Spicetify.Player.playUri(uri);
        } catch (e) { toast('Couldn’t play this song'); }
        setTimeout(syncPlay, 300);
      });
      if (detPlayHook) { try { Spicetify.Player.removeEventListener('onplaypause', detPlayHook); Spicetify.Player.removeEventListener('songchange', detPlayHook); } catch (e) {} }
      detPlayHook = () => { if (!dcov.isConnected) { try { Spicetify.Player.removeEventListener('onplaypause', detPlayHook); Spicetify.Player.removeEventListener('songchange', detPlayHook); } catch (e) {} detPlayHook = null; return; } syncPlay(); };
      try { Spicetify.Player.addEventListener('onplaypause', detPlayHook); Spicetify.Player.addEventListener('songchange', detPlayHook); } catch (e) {}
      clearInterval(detPlayTick); detPlayTick = setInterval(() => { if (!dcov.isConnected) { clearInterval(detPlayTick); return; } if (!document.hidden) ringTo(); }, 1000);
      syncPlay();
      // Summary card: press to gather only those lines (press again for all)
      let filt = startFilt === 'edited' || startFilt === 'fixed' ? startFilt : 'all';
      const sumEls = {};
      const sumBox = h('div', { class: 'sko-sums', role: 'group', 'aria-label': 'Filter lines' });
      [['all', 'All'], ['edited', 'Edited by you'], ['fixed', 'Changed by review']].forEach(([k, label]) => {
        const num = h('b', null, '0');
        const b = h('button', { class: 'sko-sum', type: 'button', 'aria-pressed': 'false', 'data-f': k }, num, h('span', null, label));
        b.addEventListener('click', () => { filt = filt === k ? 'all' : k; applyFilter(); });
        sumEls[k] = { b, num };
        sumBox.append(b);
      });
      const applyFilter = () => {
        if ((filt === 'edited' && !edited.size) || (filt === 'fixed' && !fixes.size)) filt = 'all';
        Object.keys(sumEls).forEach(k => { sumEls[k].b.classList.toggle('on', k === filt); sumEls[k].b.setAttribute('aria-pressed', String(k === filt)); });
        list.querySelectorAll('.sko-pair').forEach(row => { row.hidden = filt === 'edited' ? !row.classList.contains('edited') : filt === 'fixed' ? !row.classList.contains('fixed') : false; });
        syncAct();
      };
      const renderSub = r => {
        const fx = fixesOf(r).size;
        sumEls.all.num.textContent = String(pairs.length); sumEls.edited.num.textContent = String(edited.size); sumEls.fixed.num.textContent = String(fx);
        sumEls.edited.b.hidden = !edited.size; sumEls.fixed.b.hidden = !fx; // A chip with nothing in it is not shown
        applyFilter();
        const rest = [`${pairs.length} ${pl(pairs.length, 'line', 'lines')}`, engineText(r.engine, r.model), styleName(r.style), shortDate(r.time)].filter(Boolean).join(' · ');
        subEl.dataset.tip = [fmtDate(r.time), fmtBytes(recBytes(r))].join(' · ');
        subEl.textContent = '';
        if (r.artist) subEl.append(h('span', { 'data-sko-raw': '' }, r.artist), ' · ');
        subEl.append(rest);
      };
      const list = h('div', { class: 'sko-pairs' });
      renderSub(rec);
      pairs.forEach((p, i) => {
        list.append(h('div', { class: 'sko-pair', 'data-i': String(i) }, h('div', { class: 'n' }, String(i + 1)),
          h('div', { class: 'bd' }, h('div', { class: 'o', 'data-sko-raw': '' }, p[0]),
            h('button', { class: 'kb', type: 'button', title: 'Click to edit the translation' }, h('span', { class: 'kt', 'data-sko-raw': '' }, p[1])),
            h('div', { class: 'st' }, ''))));
      });
      // Redraws after restoring (viewing position and line group stay)
      const redraw = async () => { if (detailUri === uri) { const top = paneBox.scrollTop; if (await showDetail(uri, filt, detailNav) !== false) paneBox.scrollTop = top; } };
      const doRevert = async (srcs, btn) => {
        if (btn) btn.disabled = true;
        await leaveEdit(false);
        let n = 0;
        try { n = await revertFixes(uri, srcs); } catch (e) {}
        toast(n ? `Restored ${n} ${pl(n, 'line', 'lines')} to the translation from before the review` : 'Nothing to restore (the translation changed in the meantime)');
        if (uri === trackUri()) loadSavedInfo(uri);
        await redraw();
      };
      // Restores all hand-fixed lines to the translation before the fix (the song isn't deleted)
      const doRevertEdits = async btn => {
        if (btn) btn.disabled = true;
        await leaveEdit(false);
        let n = 0;
        try { n = await revertEdits(uri); } catch (e) {}
        toast(n ? `Reset ${n} ${pl(n, 'line', 'lines')} you edited` : 'Nothing to restore');
        if (uri === trackUri()) loadSavedInfo(uri);
        await redraw();
      };
      const paint = (row, p) => {
        row.classList.toggle('edited', edited.has(p[0]));
        row.classList.toggle('fixed', !edited.has(p[0]) && !!fixes.get(p[0]) && fixes.get(p[0]).to === p[1]);
        const kb = row.querySelector('.kb');
        const isFixed = row.classList.contains('fixed');
        row.querySelector('.st').textContent = isFixed ? 'Lines fixed by review' : 'Lines you edited';
        // Pre-review translation and the restore button show only while the edit field for a line is open (the list marks them by colour only)
        kb.querySelector('.kt').textContent = p[1];
        kb.setAttribute('aria-label', `Edit translation: ${p[1]}${edited.has(p[0]) ? ' (edited translation)' : ''}`);
      };
      list.querySelectorAll('.sko-pair').forEach(row => paint(row, pairs[Number(row.dataset.i)]));
      applyFilter();

      // Fixing one line: pressing a translation opens an input; Enter saves, Esc cancels (Enter during Hangul composition doesn't save)
      async function startEdit(row) {
        const p = pairs[Number(row.dataset.i)];
        if (!p) return;
        if (editing && editing.row === row) { editing.focus(); return; }
        if (busySong(uri)) { toast('You can edit a song that is being translated once it finishes'); return; }
        if (!(await leaveEdit(true))) return; // Saves the line being fixed first and then opens (stays in that field if it cannot be saved)
        if (detailUri !== uri || !row.isConnected) return;
        const kb = row.querySelector('.kb');
        const ta = h('textarea', { class: 'sko-in sko-pedit', rows: '1', maxlength: String(EDIT_MAX), spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Edit translation' });
        ta.value = p[1];
        const HINT = 'Enter to save · Tab for next line · Esc to cancel';
        const msg = h('div', { class: 'sko-pmsg' }, HINT);
        const save = h('button', { class: 'sko-b primary sm', type: 'button' }, 'Save');
        const cancel = h('button', { class: 'sko-b sm', type: 'button' }, 'Cancel');
        const links = h('div', { class: 'sko-plinks' }); // Less used actions as plain text links
        const acts = h('div', { class: 'sko-pact' }, links, h('div', { class: 'sko-grow' }), cancel, save);
        const revert = edited.has(p[0]) ? h('button', { class: 'sko-link', type: 'button', title: 'Go back to the translation from before editing' }, 'Reset') : null;
        if (revert) links.append(revert);
        // Review-fixed line: restore to the pre-review translation (visible only when this field is open)
        const fx = !edited.has(p[0]) && fixes.get(p[0]) && fixes.get(p[0]).to === p[1] ? fixes.get(p[0]) : null;
        const unfix = fx ? h('button', { class: 'sko-link', type: 'button', title: 'Restores the translation from before the review', 'aria-label': `Restore the pre-review translation: ${p[0]}` }, 'Undo review') : null;
        if (unfix) { links.append(unfix); unfix.addEventListener('click', () => { if (!busy) doRevert([p[0]], unfix); }); }
        // Pre-fix and pre-review translations are plain text without strikethrough
        const prev = edited.has(p[0]) ? h('div', { class: 'sko-before ed' }, h('span', { class: 'tag' }, 'Before your edit'), h('span', { 'data-sko-raw': '' }, edited.get(p[0])))
          : fx ? h('div', { class: 'sko-before fx' }, h('span', { class: 'tag' }, 'Before review'), h('span', { 'data-sko-raw': '' }, fx.from)) : null;
        // Re-translate only this line: pick engine and style, preview the result, press "Apply" to save
        const again = h('button', { class: 'sko-link', type: 'button', 'aria-expanded': 'false' }, 'Retranslate this line');
        links.append(again);
        let rt = null;
        again.addEventListener('click', () => {
          if (rt) { rt.remove(); rt = null; again.setAttribute('aria-expanded', 'false'); return; }
          const engs = S.order.filter(k => k === 'google' || (k === 'deepl' && engineReady(k)) || (isAiEngine(k) && engineReady(k)));
          const first = usableEngines().find(k => engs.includes(k)) || engs.find(isAiEngine) || engs[0] || 'google';
          const selEng = h('select', { class: 'sko-sel', 'aria-label': 'Engine for retranslation' }, engs.map(k => h('option', { value: k }, engLabel(k))));
          selEng.value = first;
          const selSty = h('select', { class: 'sko-sel', 'aria-label': 'Style for retranslation' }, Object.keys(STYLES).map(k => h('option', { value: k }, STYLES[k])));
          selSty.value = S.style;
          const syncSty = () => { selSty.disabled = selEng.value === 'google' || selEng.value === 'deepl'; selSty.dataset.tip = selSty.disabled ? 'This translator has no styles' : ''; };
          selEng.addEventListener('change', syncSty); syncSty();
          const go = h('button', { class: 'sko-b primary sm', type: 'button' }, 'Translate');
          const rmsg = h('span', { class: 'sko-pmsg' }, 'Sends the whole song as context · 1 request');
          // Engine and style choices stay folded: it first translates with the current ones
          const pickBox = h('div', { class: 'sko-rtpick', hidden: '' }, selEng, selSty, go);
          const change = h('button', { class: 'sko-link', type: 'button', 'aria-expanded': 'false' }, 'Change');
          change.addEventListener('click', () => { pickBox.hidden = !pickBox.hidden; change.setAttribute('aria-expanded', String(!pickBox.hidden)); });
          const out = h('div', { class: 'sko-rtout', hidden: '' });
          let seq = 0;
          go.addEventListener('click', async () => {
            const my = ++seq;
            go.disabled = true; out.hidden = true; rmsg.classList.remove('err'); rmsg.textContent = kx('Translating…', '번역 중…');
            let ko = '', err = null;
            try { ko = await translateLine(uri, p[0], selEng.value, selSty.value); } catch (e) { err = e; }
            if (my !== seq || !rt || !rt.isConnected) return;
            go.disabled = false;
            if (err) { rmsg.textContent = 'Couldn’t translate · ' + ((err && err.message) || err); rmsg.classList.add('err'); return; }
            const use = h('button', { class: 'sko-b primary sm', type: 'button' }, 'Apply');
            use.addEventListener('click', async () => { if (busy) return; if (await apply(ko)) toast('Replaced with the retranslation'); });
            const shut = h('button', { class: 'sko-b sm', type: 'button' }, 'Close');
            shut.addEventListener('click', () => { if (rt) { rt.remove(); rt = null; again.setAttribute('aria-expanded', 'false'); } });
            out.textContent = '';
            out.append(h('div', { class: 'sko-rtl' }, h('span', { class: 'tag' }, 'Now'), h('span', { class: 'cur' }, p[1])),
              h('div', { class: 'sko-rtl' }, h('span', { class: 'tag new' }, 'New translation'), h('span', { class: 'ko' }, ko)),
              h('div', { class: 'sko-pact' }, h('span', { class: 'sko-pmsg' }, ko === p[1] ? 'Same as the current translation' : 'If you apply it, the line is saved as edited by you'), h('div', { class: 'sko-grow' }), shut, use));
            out.hidden = false;
            try { out.scrollIntoView({ block: 'nearest' }); } catch (e) {}
            rmsg.textContent = `${engLabel(selEng.value)}${selEng.value === 'google' || selEng.value === 'deepl' ? '' : ' · ' + STYLES[selSty.value]}`;
          });
          rt = h('div', { class: 'sko-rt' }, h('div', { class: 'sko-rtrow' }, rmsg, h('div', { class: 'sko-grow' }), change), pickBox, out);
          acts.after(rt);
          again.setAttribute('aria-expanded', 'true');
          try { rt.scrollIntoView({ block: 'nearest' }); } catch (e) {}
          go.click(); // Translates right away (1 request)
        });
        const setMsg = (t, err) => { msg.textContent = t; msg.classList.toggle('err', !!err); };
        const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 160) + 'px'; ta.style.overflowY = ta.scrollHeight + 2 > 160 ? 'auto' : 'hidden'; }; // A scrollbar only when the text is longer than the field
        let busy = false;
        const onKey = ev => {
          if (!ta.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
          // Esc: closes only this field (intercepted first so the whole settings window doesn't close); Esc during Hangul composition cancels the composition and is left alone
          if (ev.key !== 'Escape' || ev.isComposing || ev.keyCode === 229 || !row.contains(ev.target)) return;
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
          finish(false);
        };
        function close() {
          window.removeEventListener('keydown', onKey, true);
          ta.remove(); msg.remove(); acts.remove(); if (prev) prev.remove(); if (rt) { rt.remove(); rt = null; } kb.hidden = false; row.classList.remove('editing');
          if (editing && editing.row === row) editing = null;
          setTimeout(refreshDetail, 0); // Changes that came in while the field was open (does nothing if there are none, or if the next line opens)
        }
        // Writes to the store and matches the screen; on failure keeps the field open and shows the reason
        async function apply(v) {
          busy = true; save.disabled = true; if (revert) revert.disabled = true; setMsg('Saving…');
          let r = null, others = false; // others: the record also changed elsewhere since it was drawn
          try { const b = await dbGet(uri); others = !!b && recSig(b) !== detailSig; r = await editPair(uri, p[0], v); } catch (e) {}
          busy = false; save.disabled = false; if (revert) revert.disabled = false;
          if (!r) { setMsg('Couldn’t save. The saved translation was changed or deleted', true); return false; }
          const was = p[1];
          const now2 = (r.pairs.find(q => Array.isArray(q) && norm(q[0]) === p[0]) || [])[1];
          p[1] = typeof now2 === 'string' ? now2 : was;
          edited = editsOf(r);
          if (!others) detailSig = recSig(r); // Only my own change, so the screen is not redrawn whole
          paint(row, p); renderSub(r); close();
          if (uri === trackUri()) loadSavedInfo(uri); // Also immediately matches "N lines fixed by hand" in the status line below
          return true;
        }
        async function finish(doSave) {
          if (busy) return false;
          if (!doSave) { close(); return true; }
          const v = cleanEdit(ta.value);
          if (!v) { setMsg('It can’t be empty. To hide the translation, type exactly the same text as the original', true); ta.focus(); return false; }
          if (v === p[1]) { close(); return true; } // Nothing changed
          return apply(v);
        }
        ta.addEventListener('input', () => { fit(); if (msg.classList.contains('err')) setMsg(HINT); });
        // Tab / Shift+Tab: saves and moves straight to the next / previous line (hidden lines are skipped)
        async function stepTo(dir) {
          if (busy) return;
          if (!(await finish(true))) return;
          let nx = row;
          do { nx = dir > 0 ? nx.nextElementSibling : nx.previousElementSibling; } while (nx && nx.hidden);
          if (nx && nx.classList.contains('sko-pair')) startEdit(nx);
        }
        ta.addEventListener('keydown', ev => {
          if (ev.isComposing || ev.keyCode === 229) return; // During Hangul composition Enter·Tab do not save
          if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) { ev.preventDefault(); stepTo(ev.shiftKey ? -1 : 1); return; }
          if (ev.key !== 'Enter') return;
          ev.preventDefault(); // A translation is one line
          if (ev.shiftKey) return;
          finish(true);
        });
        save.addEventListener('click', () => finish(true));
        cancel.addEventListener('click', () => finish(false));
        if (revert) revert.addEventListener('click', () => { if (!busy) apply(edited.get(p[0])); });
        window.addEventListener('keydown', onKey, true);
        kb.hidden = true;
        row.classList.add('editing');
        row.querySelector('.bd').append(ta, msg, ...(prev ? [prev] : []), acts);
        editing = { row, finish, focus: () => ta.focus() };
        fit();
        ta.focus();
        try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
        try { row.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      }
      list.addEventListener('click', e => {
        const t = e.target;
        if (!t || !t.closest) return;
        const row = t.closest('.sko-pair');
        if (!row || !list.contains(row)) return;
        if (t.closest('.kb, .pe')) { startEdit(row); return; }
        // Also opens when the source / number side is pressed (not while selecting text by dragging, nor when an open field or the restore button was pressed)
        if (row.classList.contains('editing') || t.closest('.sko-fix, .sko-pact, .sko-rt, .sko-pedit, button, select')) return;
        try { const sel = window.getSelection(); if (sel && !sel.isCollapsed && row.contains(sel.anchorNode)) return; } catch (e) {}
        startEdit(row);
      });
      // Review-fixed lines are restored one by one in the field opened by pressing the line, or all at once with the button below after choosing the 'Changed by review' card
      syncAct();
      dView.textContent = '';
      dView.append(
        h('div', { class: 'sko-dtop' }, dcov, h('div', { class: 'sko-ttl' }, h('div', { class: 'sko-dtitle' }, rec.title ? h('span', { 'data-sko-raw': '' }, rec.title) : 'Untitled'), dnow, subEl)),
        h('div', { class: 'sko-chips' }, sumBox, h('div', { class: 'sko-grow' }), undoEd, undoFx),
        list);
      storeMain.hidden = true; dView.hidden = false;
      detail = { title: String(rec.title || ''), menu: dMenu.wrap };
      head();
      paneBox.scrollTop = 0;
    }
    // If the opened song's record changed (review or re-translation finished etc.), redraws; if an edit field is open, draws after it closes
    let detailBusy = false;
    async function refreshDetail() {
      if (!detailUri || dView.hidden || editing || detailBusy) return;
      const uri = detailUri, nav = detailNav;
      detailBusy = true;
      try {
        const rec = await dbGet(uri);
        if (detailUri !== uri || nav !== detailNav || dView.hidden || editing) return; // In the meantime the user closed it or opened another song
        if (!rec) { closeDetail(); return; }
        if (recSig(rec) === detailSig) return;
        const top = paneBox.scrollTop;
        const f = dView.querySelector('.sko-sum.on');
        if (await showDetail(uri, f ? f.dataset.f : '', nav) !== false && nav === detailNav) paneBox.scrollTop = top;
      } finally { detailBusy = false; }
    }

    // Backup / delete.
    // Import: from a file. Export: to a file if the save dialog works, else the clipboard (the download method isn't used because Chromium shows a download bubble)
    const xfer = h('div', { class: 'sko-sec', hidden: '' });
    const closeXfer = () => { xfer.hidden = true; xfer.textContent = ''; };
    async function doImport(text, parts) {
      try {
        const n = await importData(text, parts);
        const keyNote = S.custom.some(c => !keysOf(c.id).length && needsKey(c)) ? ' (add the API keys of your AI engines again)' : '';
        toast(parts && parts.tr === false ? 'Imported settings' + keyNote : `Imported ${n} ${pl(n, 'song', 'songs')}${keyNote}`);
        closeEditor(); renderEngines(); renderDisplay(); syncMethod(); resync();
        closeXfer();
      } catch (e) { toast('Import failed: ' + (e.message || e)); }
      refreshLib();
    }
    // An older backup with settings in it asks what to take. Same frame as the engine editor (title + ✕ / body / bottom bar). Closes with ✕, Cancel, Esc or a click
    function chooseParts(go) {
      editorBox.classList.remove('sko-redraw');
      editorBox.textContent = '';
      const sws = {};
      const line = (key, name, sub) => {
        const ctl = sw(true, sync, name);
        sws[key] = ctl.querySelector('input');
        return row(name, sub, ctl);
      };
      const goBtn = h('button', { class: 'sko-b primary', type: 'button' }, 'Import');
      const cancel = h('button', { class: 'sko-b', type: 'button' }, 'Cancel');
      function sync() { goBtn.disabled = !(sws.tr.checked || sws.set.checked); }
      cancel.addEventListener('click', () => later(closeEditor));
      goBtn.addEventListener('click', () => { const parts = { tr: sws.tr.checked, set: sws.set.checked }; later(closeEditor); go(parts); });
      const win = editWindow('Import backup', [
        h('div', { class: 'sko-group' }, line('tr', 'Saved translations', 'Songs and their translations'), line('set', 'Settings', 'Engines, style and display')),
        h('div', { class: 'sko-hint' }, 'API keys are not included')
      ], [h('span', { class: 'sko-fsp' }), cancel, goBtn], null, null, true);
      win.classList.add('sko-bk');
      editorBox.append(win);
      sync();
      editorBox.hidden = false; bkOpen = true;
      placeEditor();
      try { goBtn.focus({ preventScroll: true }); } catch (e) {}
    }
    // Only when neither the save dialog nor the clipboard works: shows the export so it can be copied by hand
    function showExport(text) {
      xfer.textContent = '';
      const ta = h('textarea', { class: 'sko-in sko-xfer', rows: '5', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Export contents' });
      const close = h('button', { class: 'sko-b sm', type: 'button' }, 'Close');
      close.addEventListener('click', () => later(closeXfer));
      ta.value = text; ta.readOnly = true;
      xfer.append(h('div', { class: 'sko-hint warn' }, 'Neither the save dialog nor the clipboard was available. Select all of the text below (Ctrl+A / Cmd+A), copy it, paste it into a text editor and save it as a .json file. Later, choose that file with “Import”.'), ta, h('div', { class: 'sko-ctl' }, close));
      xfer.hidden = false;
      ta.focus(); ta.select();
    }
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json,text/plain,.txt', style: 'display:none' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0];
      if (!f) return;
      let text = '';
      try { text = await f.text(); } catch (e) { toast('Couldn’t read the file'); fileIn.value = ''; return; }
      fileIn.value = '';
      // A file with both parts asks what to take; a file with one part just imports it
      let j = null;
      try { j = JSON.parse(text); } catch (e) {}
      const hasTr = !!(j && Array.isArray(j.translations) && j.translations.length), hasSet = !!(j && j.settings && typeof j.settings === 'object');
      if (j && j.app === 'spicy-ko' && hasTr && hasSet) chooseParts(parts => doImport(text, parts));
      else await doImport(text);
    });
    const expBtn = h('button', { class: 'sko-b', type: 'button' }, 'Export');
    async function doExport() {
      const data = await buildExport();
      if (!data.translations.length) { toast('No saved translations yet'); return; }
      const d = new Date();
      const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
      const text = JSON.stringify(data);
      const r = await saveBackup(`spicy-ko-translations-${stamp}.json`, text);
      if (r === 'file') toast('Lyrics file saved');
      else if (r === 'clip') toast('Copied to the clipboard. Paste it into a text editor and save it as a .json file');
      else if (r === 'fail') showExport(text);
    }
    expBtn.addEventListener('click', () => doExport());
    const impBtn = h('button', { class: 'sko-b', type: 'button' }, 'Import');
    impBtn.addEventListener('click', () => fileIn.click());
    // The failure log is its own window: the settings window closes first (reopen it from the profile menu)
    function openRunLogHere() { closeSettings(); setTimeout(openRunLog, 80); }
    // Delete all is in the ⋯ menu of the saved translations screen
    libMenu = moreMenu('More', [
      { label: 'Delete all saved translations', icon: 'trash', danger: true, confirm: 'Delete all saved translations?', yes: 'Delete all', off: () => !(lib.ready && lib.items.length), fn: async () => {
        await deleteAllSaved();
        toast(kx('Deleted all saved translations', '저장된 번역을 모두 삭제했어요')); loadLib();
      } }
    ]);
    const libSec = h('div', { class: 'sko-sec' },
      stats,
      h('div', { class: 'sko-srow' }, search),
      emptyNote,
      libWrap);
    const storeMain = h('div', { class: 'sko-col' }, libSec);

    // Top of the main screen: the current song's state + the main button
    const stEl = h('div', { class: 'sko-st', role: 'status' });
    const warnEl = h('div', { class: 'sko-warnline', hidden: '' });
    const regen = h('button', { class: 'sko-b', type: 'button', title: 'Translate this song again from scratch. Lines you edited stay as they are' }, kx('Retranslate', '다시 번역'));
    // Re-translation doesn't touch hand-fixed lines, so it starts at once
    regen.addEventListener('click', () => { if (regen.dataset.act === 'engine') selectTab('engine'); else if (!enabled && savedInfo.uri === trackUri() && savedInfo.text && !busySong(trackUri())) { onToggle(); refreshNow(); } else regenerate(); });
    // Deletes this song's stored translation; if hand-fixed lines exist it says they go too and needs one more press
    const delNow = h('button', { class: 'sko-b danger', type: 'button', title: 'Delete this song’s saved translation (it won’t be translated again right away)' }, 'Delete');
    let delNowTimer = 0;
    const delNowReset = () => { clearTimeout(delNowTimer); delNow.classList.remove('armed'); delNow.textContent = 'Delete'; };
    delNow.addEventListener('click', async () => {
      const uri = trackUri();
      if (!uri) return;
      if (delNow.classList.contains('armed')) {
        delNowReset();
        if (runs.has(uri)) { toast('You can delete a song that is being translated once it finishes'); return; }
        if (detailUri === uri) await leaveEdit(false);
        await deleteSaved(uri);
        toast('Deleted this song’s saved translation');
        if (detailUri === uri) later(closeDetail);
        refreshNow(); refreshLib();
        return;
      }
      let n = 0;
      try { n = editsOf(await dbGet(uri)).size; } catch (e) {}
      delNow.classList.add('armed');
      delNow.textContent = n ? `Your ${n} edited ${pl(n, 'line', 'lines')} will be deleted too · press once more` : 'Press again to delete';
      clearTimeout(delNowTimer); delNowTimer = setTimeout(delNowReset, 3500);
    });
    // If review fixed lines, shows them right away in the saved lyrics tab (restore per line)
    const fixLink = h('button', { class: 'sko-link sko-fixlink', type: 'button', hidden: '' }, '');
    fixLink.addEventListener('click', async () => {
      const uri = trackUri();
      if (!uri) return;
      selectTab('store');
      await showDetail(uri, 'fixed'); // Opens gathering only the review-fixed lines
    });
    // Deleting this song's translation is in the ⋯ menu (the delNow button itself is no longer shown; it keeps the enabled state and the two-press logic)
    const nowMenu = moreMenu('More', [
      // Review only: fixes awkward lines of this song's saved translation (1 extra request); the translation isn't redone
      { label: 'Review', icon: 'check', fn: () => reviewNow(), off: () => !enabled || runs.has(trackUri()) || !(savedInfo.uri === trackUri() && savedInfo.text) || !refineEngine() },
      { label: 'Delete this song’s translation', icon: 'trash', danger: true, off: () => delNow.disabled, confirm: 'Delete this song’s translation?', yes: 'Delete',
        fn: () => { delNow.classList.add('armed'); delNow.click(); } }
    ]);
    const now = h('div', { class: 'sko-now' }, h('div', { class: 'sko-song' }, stEl, warnEl, fixLink), h('div', { class: 'sko-nowb' }, regen, nowMenu.wrap));
    let savedInfo = { uri: '', rev: -1, text: '', edits: 0, fixes: 0 };
    let infoKey = '';
    async function loadSavedInfo(uri) {
      const rev = dbRev, key = uri + '|' + rev;
      if (infoKey === key) return; // Already reading the same thing
      infoKey = key;
      const rec = uri ? await dbGet(uri) : null;
      const n = rec && Array.isArray(rec.pairs) ? rec.pairs.length : 0;
      const eng = rec ? engineText(rec.engine, rec.model) : '';
      const ed = rec ? editsOf(rec).size : 0;
      savedInfo = { uri, rev, text: n ? 'Translated' : '', style: rec && rec.style && rec.engine !== 'google' && rec.engine !== 'deepl' ? normStyle(rec.style) : '', long: n ? `Saved translation: ${n} ${pl(n, 'line', 'lines')}${eng ? ' · ' + eng : ''}${ed ? ` · ${ed} ${pl(ed, 'line', 'lines')} edited by you` : ''}` : '', edits: ed, fixes: rec ? fixesOf(rec).size : 0 };
      if (root.isConnected || !root.parentNode) refreshNow();
    }
    // "Retranslate as X" (Korean: 으로 / 로 by the last sound of the name)
    const againAs = k => {
      const name = STYLES[k];
      const ko = utx(name, 0), c = ko.charCodeAt(ko.length - 1), jong = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0;
      return kx(`Retranslate as ${name}`, `${ko}${jong && jong !== 8 ? '으로' : '로'} 다시 번역`);
    };
    function refreshNow() {
      const uri = trackUri();
      const playing = !!Spicetify.Player?.data?.item;
      const working = busySong(uri);
      const hasSaved = savedInfo.uri === uri && savedInfo.rev === dbRev && !!savedInfo.text;
      const usable = usableEngines();
      // While waiting, shows whether this song has a stored translation
      const idle = !status.err && status.text === 'Waiting';
      const saved = savedInfo.uri === uri && !!savedInfo.text;
      stEl.textContent = !playing ? 'Nothing is playing' : !idle ? status.text : saved ? savedInfo.text : usable.length ? 'Not translated' : 'No engine is on yet';
      stEl.dataset.tip = idle && saved && savedInfo.long ? ut(savedInfo.long) : ''; // Details on mouse over
      stEl.classList.toggle('err', status.err);
      // An engine that is on but stopped by its limit: said under the status (the next one translates)
      const stopped = S.order.find(k => S.on[k] && ((cool[k] && cool[k].until > Date.now()) || engState(k).label === kx('Limit exceeded', '한도 초과')));
      warnEl.hidden = !stopped;
      if (stopped) {
        const en = engLabel(stopped), ko = ut(en);
        warnEl.textContent = engState(stopped).label === 'Cooling down' ? kx(`${en} is cooling down`, `${ko} 쉬는 중`, { ja: `${ko}は休止中です`, es: `${ko} está en pausa`, 'pt-BR': `${ko} está em pausa` }) : kx(`${en} hit its limit`, `${ko} 한도 초과`, { ja: `${ko}が上限に達しました`, es: `${ko} llegó a su límite`, 'pt-BR': `${ko} atingiu o limite` });
      }
      const viewOnly = !working && hasSaved && !enabled; // Saved translation not shown yet (press-only mode with "show when pressed", or turned off): pressing just shows it
      const noEngine = !working && !viewOnly && playing && !usable.length;
      const top = usable.find(k => !(cool[k] && cool[k].until > Date.now())) || usable[0];
      const other = !working && !viewOnly && hasSaved && !noEngine && top && isAiEngine(top) && savedInfo.style && savedInfo.style !== S.style;
      regen.disabled = working;
      regen.dataset.act = noEngine ? 'engine' : '';
      regen.textContent = working ? kx('Translating…', '번역 중…') : noEngine ? 'Turn on an engine' : viewOnly ? kx('View translation', '번역 보기') : other ? againAs(S.style) : hasSaved ? kx('Retranslate', '다시 번역') : kx('Translate', '번역하기');
      regen.classList.toggle('main', !working && (noEngine || viewOnly || other || !hasSaved)); // The main action is filled; a plain retranslate stays outlined
      regen.dataset.tip = hasSaved && !working ? 'Translate this song again from scratch. Lines you edited stay as they are' : '';
      // Can be deleted only when a stored translation exists
      delNow.disabled = runs.has(uri) || !hasSaved;
      nowMenu.refresh(); // After delNow: the menu reads its enabled state
      if (delNow.disabled && delNow.classList.contains('armed')) delNowReset();
      const fx = hasSaved ? savedInfo.fixes : 0;
      fixLink.hidden = !fx || runs.has(uri);
      fixLink.textContent = `Review: ${fx} ${pl(fx, 'line', 'lines')} ›`;
      if (savedInfo.uri !== uri || savedInfo.rev !== dbRev) loadSavedInfo(uri);
    }
    refreshNow();

    // ── Screens ──
    const fromMain = (label, id) => {
      const b = h('button', { class: 'sko-go sko-tab', type: 'button', 'data-tab': id }, h('span', { class: 'sko-go-n' }, label), h('span', { class: 'sko-go-v' }), icon('right', 'sko-go-i'));
      b.addEventListener('click', () => selectTab(id));
      return b;
    };
    const navs = { engine: fromMain('Engines', 'engine'), method: fromMain('Translation quality', 'method'), store: fromMain('Saved translations', 'store'), etc: fromMain('Other', 'etc') };
    const navVal = (id, text) => { navs[id].querySelector('.sko-go-v').textContent = text; };
    function syncNav() {
      const f = usableEngines()[0];
      navVal('engine', f ? engLabel(f) : 'None');
      const on = [S.review, !LATIN_T() && S.skipFill, KO() && S.nameSearch].filter(Boolean).length;
      navVal('method', on ? `${on} on` : 'Off');
      const rev = dbRev;
      if (navs.store.dataset.rev !== String(rev) + S.lang) {
        navs.store.dataset.rev = String(rev) + S.lang;
        dbCount().then(n => navVal('store', typeof n === 'number' ? `${n} ${pl(n, 'song', 'songs')}` : '')).catch(() => {});
      }
    }
    syncers.push(syncNav);
    mainPage.append(...(langNotice ? [langNotice] : []), banner, now, styleBox, langRow, alwaysRow, savedRow, disp, h('div', { class: 'sko-navs' }, Object.values(navs)));

    // "Other": where it runs, the interface language, backup, the log, the version
    const goRow = (label, key, fn) => { const b = h('button', { class: 'sko-go', type: 'button', 'data-x': key }, h('span', { class: 'sko-go-n' }, label)); b.addEventListener('click', fn); return b; };
    const etcSec = h('div', { class: 'sko-col' },
      devRow,
      brRow,
      h('div', { class: 'sko-r' }, h('span', { class: 'sko-rn' }, 'Interface language'), uiPick.sel),
      h('div', { class: 'sko-navs' }, goRow('Export lyrics', 'export', () => expBtn.click()), goRow('Import lyrics', 'import', () => impBtn.click()), goRow('Translation log', 'log', openRunLogHere)),
      fileIn, xfer,
      h('div', { class: 'sko-ver' }, `Version ${VERSION}`));
    const panes = {
      engine: h('div', { class: 'sko-pane', 'data-tab': 'engine' }, engList),
      method: h('div', { class: 'sko-pane', 'data-tab': 'method' }, qNote, modeBox),
      store: h('div', { class: 'sko-pane', 'data-tab': 'store' }, storeMain, dView),
      etc: h('div', { class: 'sko-pane', 'data-tab': 'etc' }, etcSec)
    };
    paneBox.append(...Object.values(panes));
    const TITLES = { engine: 'Engines', method: 'Translation quality', store: 'Saved translations', etc: 'Other' };
    function head() {
      const song = curPage === 'store' && detail;
      root.dataset.page = curPage || 'main';
      hdBack.hidden = !curPage;
      hdBack.classList.toggle('sko-back', !!song);
      hdTitle.toggleAttribute('data-sko-raw', !curPage || !!(song && detail.title));
      hdTitle.textContent = !curPage ? 'spicy-ko2' : song ? detail.title || ut('Untitled') : TITLES[curPage];
      const act = song ? detail.menu : curPage === 'store' ? libMenu.wrap : null;
      if (act) hdAct.replaceChildren(act); else hdAct.replaceChildren();
    }
    // Opens a screen ('main' or anything unknown = the main screen)
    function selectTab(id) {
      if (!panes[id]) { goMain(); return; }
      const was = curPage;
      curPage = id;
      if (was === 'store' && id !== 'store' && detailUri) closeDetail();
      Object.keys(panes).forEach(k => { panes[k].hidden = k !== id; });
      paneBox.scrollTop = 0;
      root.classList.add('sko-inner');
      mainPage.inert = true; paneBox.inert = false;
      head();
      if (id === 'store') { libMenu.refresh(); refreshLib(); }
      if (id === 'engine') renderUsage();
      try { hdBack.focus({ preventScroll: true }); } catch (e) {}
    }
    function goMain() {
      const was = curPage;
      if (!was) return;
      if (detailUri) closeDetail();
      curPage = '';
      root.classList.remove('sko-inner');
      mainPage.inert = false; paneBox.inert = true;
      head(); resync(); refreshNow();
      try { navs[was].focus({ preventScroll: true }); } catch (e) {}
    }
    // ‹ and Esc: from a song to the list, from a screen to the main screen. false = already on the main screen
    function goBack() {
      if (!curPage) return false;
      if (curPage === 'store' && detailUri) closeDetail(); else goMain();
      return true;
    }
    hdBack.addEventListener('click', () => later(goBack));
    paneBox.inert = true;
    head();

    renderEngines();
    resync();
    // If the window closed and vanished from the screen, cleans itself up at the next notification
    const dispose = () => {
      statusListeners.delete(listener);
      usageListeners.delete(onUsage); clearInterval(usageTimer);
      try { Spicetify.Player.removeEventListener?.('songchange', listener); } catch (e) {}
      if (io) io.disconnect();
      if (moreIo) moreIo.disconnect();
    };
    const listener = () => {
      if (!root.isConnected) { dispose(); return; }
      refreshNow(); resync(); refreshLib(); markNow(); refreshDetail();
      if (curPage === 'engine') renderUsage(); // If an engine failed and started resting, shows it right away
    };
    statusListeners.add(listener);
    Spicetify.Player.addEventListener('songchange', listener);

    root.append(header, h('div', { class: 'sko-body' }, mainPage, paneBox));
    // Events inside the panel stay inside (Spotify's and Spicy's page-wide handlers don't react to them)
    ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend'].forEach(t => root.addEventListener(t, e => e.stopPropagation()));
    root.skoBack = goBack;
    root.skoOpen = selectTab;
    root.skoDispose = () => { closeEditor(); dispose(); };
    if (S.ui !== 'en') { uiTree(root); uiWatch(root); } // If the display language is English, shows both the current text and text that changes later in English
    return root;
  }

  const SET_TITLE = 'spicy-ko2 settings'; // The panel's accessible name (the profile menu item MENU_KO keeps its own name)
  // The panel stands between Spotify's top bar and player bar, at the right. It does not dim the page and stays open on outside clicks, so changes show on the lyrics next to it
  // With Spotify's right sidebar open it takes exactly the sidebar's place and size (1.30.0: only with the lyrics in it, 1.30.1: whatever it shows)
  // With the sidebar closed (or under fullscreen lyrics) it keeps the width the sidebar last had (1.30.2)
  let panel = null, panelRo = null;
  const SIDE_MIN = 240, LS_SIDE = 'spicy_ko2_sidew';
  let sideT = 0;
  const sideSeen = new WeakSet();
  const sideRo = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    clearTimeout(sideT); // Once the size has settled: widths passed while it opens or closes don't count
    sideT = setTimeout(() => { const r = sideRect(); if (r) { try { localStorage.setItem(LS_SIDE, String(Math.round(r.width))); } catch (e) {} } }, 400);
  }) : null;
  function rememberSide() {
    const el = sideRo && document.querySelector('.Root__right-sidebar');
    if (el && !sideSeen.has(el)) { sideSeen.add(el); sideRo.disconnect(); sideRo.observe(el); }
  }
  function lastSide() {
    let w = 0;
    try { w = Number(localStorage.getItem(LS_SIDE)); } catch (e) {}
    return w >= SIDE_MIN && w < 2000 ? Math.min(w, innerWidth - 16) : 0;
  }
  function sideRect() {
    const side = document.querySelector('.Root__right-sidebar');
    if (!side) return null;
    const s = side.getBoundingClientRect();
    if (s.width < SIDE_MIN || s.height < 200 || s.right > innerWidth + 1 || s.left < 0) return null; // Closed, narrowed to a strip, or sliding
    // Lyrics over the sidebar (fullscreen): it can't be seen, so the panel floats as without one
    const mx = s.left + s.width / 2, my = s.top + s.height / 2;
    if (Array.from(document.querySelectorAll('#SpicyLyricsPage')).some(p => { if (side.contains(p)) return false; const r = p.getBoundingClientRect(); return r.left < mx && r.right > mx && r.top < my && r.bottom > my; })) return null;
    // The sidebar may keep a margin inside its box: the visible card is the outermost part with its own background or round corners that still fills it
    const fills = r => r.width >= s.width * 0.9 && r.height >= s.height * 0.9 && r.height <= s.height + 1;
    for (let el = side; el; el = Array.from(el.children).find(x => fills(x.getBoundingClientRect()))) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (parseFloat(cs.borderTopLeftRadius) > 0 || !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor)) return r;
    }
    return s;
  }
  function watchSide() {
    rememberSide(); // The sidebar is dragged wider, opened or closed: the panel follows
    if (typeof ResizeObserver !== 'function') return;
    if (!panelRo) panelRo = new ResizeObserver(() => placePanel());
    document.querySelectorAll('.Root__right-sidebar, .Root__main-view').forEach(el => panelRo.observe(el));
  }
  let placeRaf = 0;
  function queuePlace() { // With the next frame: reading positions right after a change would lay the lyrics out again
    try { rememberSide(); if (panel && !placeRaf) placeRaf = requestAnimationFrame(() => { placeRaf = 0; placePanel(); }); } catch (e) {}
  }
  function placePanel() {
    if (!panel) return;
    const side = sideRect(), st = panel.style;
    panel.classList.toggle('sko-side', !!side);
    if (side) {
      st.top = `${side.top}px`; st.bottom = `${innerHeight - side.bottom}px`; st.right = `${innerWidth - side.right}px`; st.width = `${side.width}px`;
      return;
    }
    const last = lastSide();
    st.right = ''; st.width = last ? `${last}px` : '';
    const rect = sel => { const el = document.querySelector(sel); const r = el && el.getBoundingClientRect(); return r && r.height ? r : null; };
    const nav = rect('.Root__globalNav, .Root__top-bar'), bar = rect('.Root__now-playing-bar');
    panel.style.top = `${Math.round(nav && nav.bottom < innerHeight / 3 ? nav.bottom : 64)}px`;
    panel.style.bottom = `${Math.round(bar && bar.top > innerHeight / 2 ? innerHeight - bar.top : 88)}px`;
  }
  // Esc: closes the inner screen first, then the panel. Menus, the confirm window and open edit fields take Esc before it reaches here
  function panelKey(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229 || !panel) return;
    if (e.target !== document.body && !panel.contains(e.target)) return;
    e.preventDefault();
    if (!panel.skoBack()) closeSettings();
  }
  function openSettings(page) {
    if (!panel || !panel.isConnected) {
      if (panel) closeSettings();
      panel = buildSettings();
      topHost(document).append(panel);
      placePanel();
      watchSide();
      window.addEventListener('resize', placePanel);
      document.addEventListener('keydown', panelKey);
    }
    if (typeof page === 'string') panel.skoOpen(page); // The profile menu passes its item object: that opens the main screen
    else if (!panel.contains(document.activeElement)) { try { panel.focus({ preventScroll: true }); } catch (e) {} }
  }
  function closeSettings() {
    if (!panel) return;
    if (panelRo) { panelRo.disconnect(); panelRo = null; }
    window.removeEventListener('resize', placePanel);
    document.removeEventListener('keydown', panelKey);
    const p = panel;
    panel = null;
    p.skoDispose();
    p.remove();
  }

  // Start.
  // Profile menu item: Spotify redraws the menu content on every open, so Menu.Item alone may not show up; like Spicy Lyrics' own item, it is inserted directly when the menu opens
  const MENU_KO = 'spicy-ko2 settings';
  const menuName = () => ut(MENU_KO);
  const MENU_ID = 'SpicyKoSettingsMenuItem';
  const PROFILE_SEL = '[data-testid="user-widget-link"]';
  // The menu is ul > li[role=presentation] > button[role=menuitem], or under Spotify's "Context Menu 2.0" experiment (1.3.12) div[role=menu] whose rows are the menuitems themselves
  const MENU_SEL = '#context-menu [role="menu"]';
  const ROW_SEL = ':scope > li[role="presentation"], :scope > [role^="menuitem"]';
  const itemOf = row => (row.matches('[role^="menuitem"]') ? row : row.querySelector('[role="menuitem"]'));
  let menuItem = null;
  // Menu.Item fails until Spotify's UI modules (React jsx etc.) are up; waits quietly, retries, and notifies once if it never works. (Meanwhile syncMenu below inserts the item directly, so settings still open)
  function registerMenu(n) {
    try { menuItem = new Spicetify.Menu.Item(menuName(), false, openSettings, trIcon('width="16" height="16"')); menuItem.register(); }
    catch (e) {
      try { menuItem && menuItem.deregister && menuItem.deregister(); } catch (e2) {}
      menuItem = null;
      if (n < 40) setTimeout(() => registerMenu(n + 1), 500);
      else console.warn('Spicy KO: menu registration failed', e);
    }
  }
  registerMenu(0);
  // When the display language changes, re-registers the profile menu item name in the new language
  function setUi(l) {
    if (!uiOk(l) || S.ui === l) return;
    S.ui = l; saveSettings();
    try { menuItem && menuItem.deregister && menuItem.deregister(); } catch (e) {}
    menuItem = null;
    const owned = document.getElementById(MENU_ID);
    if (owned) owned.remove();
    registerMenu(0);
    ensureUi();
  }

  function syncMenu() {
    const profile = document.querySelector(PROFILE_SEL);
    const owned = document.getElementById(MENU_ID);
    const menu = document.querySelector(MENU_SEL);
    if (!profile || profile.getAttribute('aria-expanded') !== 'true' || !menu) { if (owned) owned.remove(); return; }
    const rows = Array.from(menu.querySelectorAll(ROW_SEL));
    const txt = r => (r.textContent || '').trim();
    // Placed right below Spicy Lyrics' own settings item (if absent, before the first link item like Spicy)
    const anchor = rows.find(r => r.id !== MENU_ID && txt(r) === 'Spicy Lyrics Settings');
    const place = el => { if (anchor && el.previousElementSibling !== anchor) anchor.after(el); };
    const other = rows.find(r => r.id !== MENU_ID && (txt(r) === menuName() || txt(r) === MENU_KO)); // The item registered with Menu.Item and drawn by Spotify
    if (other) { if (owned) owned.remove(); place(other); return; }
    if (owned && owned.parentElement === menu) { place(owned); return; }
    if (owned) owned.remove();
    const template = rows.find(r => { const it = itemOf(r); return it && it.getAttribute('role') === 'menuitem' && !it.hasAttribute('aria-haspopup'); });
    const nativeBtn = template && itemOf(template);
    if (!template || !nativeBtn) return;
    let row, btn;
    if (template === nativeBtn) {
      // Spotify's "Context Menu 2.0" (1.3.12): the menu is div[role=menu] and each row is the menuitem itself. Copies the slot wrappers and label classes so it lines up with the native rows
      row = btn = document.createElement('div');
      ['class', 'data-encore-id', 'data-row-size', 'role'].forEach(a => { const v = template.getAttribute(a); if (v !== null) row.setAttribute(a, v); });
      const iconRow = rows.find(r => r.firstElementChild && r.firstElementChild.querySelector('svg'));
      const iconSlot = document.createElement('div');
      iconSlot.className = ((iconRow || template).firstElementChild || {}).className || '';
      iconSlot.innerHTML = trIcon('width="16" height="16"');
      const textSlot = document.createElement('div');
      textSlot.className = (template.children[1] || {}).className || '';
      const label = document.createElement('span');
      const nativeLabel = template.querySelector('span');
      label.className = (nativeLabel && nativeLabel.className) || 'encore-text-body-small ellipsis-one-line';
      label.dataset.encoreId = 'text';
      label.dir = 'auto';
      label.textContent = menuName();
      textSlot.append(label);
      row.append(iconSlot, textSlot);
    } else {
      row = document.createElement('li');
      row.className = template.className;
      row.setAttribute('role', 'presentation');
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = nativeBtn.className;
      btn.setAttribute('role', 'menuitem');
      btn.insertAdjacentHTML('afterbegin', trIcon('width="16" height="16"'));
      const label = document.createElement('span');
      label.className = 'encore-text-body-small ellipsis-one-line';
      label.dir = 'auto';
      label.style.flex = '1';
      label.textContent = menuName();
      btn.append(label);
      row.append(btn);
    }
    row.id = MENU_ID;
    btn.tabIndex = -1;
    // React Aria keeps the last native row lit while ours is hovered; Spicy's stylesheet dims it with this class (harmless without it)
    btn.addEventListener('pointerenter', () => menu.classList.add('SpicyLyricsMenuHover'));
    btn.addEventListener('pointerleave', () => menu.classList.remove('SpicyLyricsMenuHover'));
    btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      menu.classList.remove('SpicyLyricsMenuHover');
      openSettings();
      if (profile.getAttribute('aria-expanded') === 'true') profile.click();
    });
    if (anchor) anchor.after(row);
    else {
      const firstNative = rows.find(r => { const it = itemOf(r); return it && it.matches('a[href]'); });
      if (firstNative) firstNative.before(row); else menu.prepend(row);
    }
  }
  // Profile menu watching has two stages: normally one light observer that wakes only when aria-expanded changes, and only while the menu is open does it watch for redraws. (It used to watch every change on the whole screen and inspect on every playback time / list change)
  const isMenuNode = n => n instanceof Element && (n.matches('#context-menu') || !!n.querySelector('#context-menu'));
  const profileOpen = () => { const p = document.querySelector(PROFILE_SEL); return !!(p && p.getAttribute('aria-expanded') === 'true'); };
  let menuOpenObs = null;
  function watchMenu(open) {
    if (!open) { if (menuOpenObs) { menuOpenObs.disconnect(); menuOpenObs = null; } return; }
    if (menuOpenObs) return;
    menuOpenObs = new MutationObserver(records => {
      if (!profileOpen()) { watchMenu(false); syncMenu(); return; }
      if (records.some(r => {
        const t = r.target;
        if (t instanceof Element && (t.matches(PROFILE_SEL) || t.closest('#context-menu'))) return true;
        return Array.from(r.addedNodes).some(isMenuNode) || Array.from(r.removedNodes).some(isMenuNode);
      })) syncMenu();
    });
    menuOpenObs.observe(document.body, { childList: true, subtree: true });
  }
  const menuObserver = new MutationObserver(records => {
    if (!records.some(r => r.target instanceof Element && r.target.matches(PROFILE_SEL))) return;
    watchMenu(profileOpen());
    syncMenu();
  });
  menuObserver.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['aria-expanded'] });
  observers.push(menuObserver);
  watchMenu(profileOpen());
  syncMenu();

  const onSong = () => {
    const uri = trackUri();
    skip.delete(uri); tried.delete(uri);
    clearAll();
    resetSong(uri);
    fastUntil = Date.now() + 10000;
    ensureUi();
    schedule(0); // Start right away: reads stored translations and starts translating as soon as Spicy stores the lyrics
  };
  Spicetify.Player.addEventListener('songchange', onSong);
  // Checks the screen every 1.5 s; rests while the Spotify window is hidden and checks once right away when visible again. If translation is on or the song kind is unknown, pump does ensureUi and the screen refresh in one go
  const hb = setInterval(() => {
    if (document.hidden && docs().length < 2) return; // Keeps checking while a PiP window is up
    if (enabled || kindUri !== trackUri() || !kindFull) schedule(0);
    else ensureUi();
    if (enabled) queueCredits();
  }, 1500);
  const onVisible = () => { if (!document.hidden) schedule(0); };
  document.addEventListener('visibilitychange', onVisible);

  window.__sko2Cleanup = () => {
    clearInterval(hb);
    try { document.removeEventListener('visibilitychange', onVisible); } catch (e) {}
    try { document.getElementById(MENU_ID)?.remove(); } catch (e) {}
    try { menuItem && menuItem.deregister && menuItem.deregister(); } catch (e) {}
    clearTimeout(pumpTimer); clearTimeout(failTimer); clearTimeout(keyTimer);
    try { restoreCredits(); } catch (e) {}
    try { cancelAnimationFrame(renderRaf); cancelAnimationFrame(metricsRaf); cancelAnimationFrame(progRaf); cancelAnimationFrame(creditRaf); } catch (e) {}
    unhooks.forEach(f => f());
    observers.forEach(o => o.disconnect());
    try { menuOpenObs && menuOpenObs.disconnect(); } catch (e) {}
    ros.forEach(r => r.disconnect());
    try { Spicetify.Player.removeEventListener('songchange', onSong); } catch (e) {}
    try { delete window.__sko2; } catch (e) {}
    docs().forEach(d => {
      d.getElementById('sko-style')?.remove();
      d.querySelectorAll('.sko-box,.sko-status,.sko-note,.sko-btn').forEach(n => n.remove());
      d.querySelectorAll('.sko-plain, .sko-pre').forEach(n => n.classList.remove('sko-plain', 'sko-pre'));
      d.querySelectorAll('.LyricsContent').forEach(c => { c.style.removeProperty('--sko-Em'); c.style.removeProperty('--sko-Ea'); c.style.removeProperty('--sko-Es'); });
      // Display settings are applied to the lyrics container
      d.querySelectorAll('.LyricsContainer').forEach(c => {
        ['data-sko-off', 'data-sko-blur', 'data-sko-gap', 'data-sko-hold', 'data-sko-rel'].forEach(a => c.removeAttribute(a));
        ['--sko-size', '--sko-gap', '--sko-gb', '--sko-gt', '--sko-gs', '--sko-bfloor', '--sko-bright', '--sko-bright-ls', '--sko-acap'].forEach(k => c.style.removeProperty(k));
      });
      try {
        // Also cleans up values that old versions (2.7 and earlier) put on the whole screen (html)
        const de = d.documentElement;
        ['data-sko-off', 'data-sko-blur', 'data-sko-shadow'].forEach(a => de.removeAttribute(a));
        ['--sko-size', '--sko-gap', '--sko-bfloor', '--sko-bright', '--sko-bright-ls', '--sko-acap'].forEach(k => de.style.removeProperty(k));
      } catch (e) {}
    });
  };

  // Access point for tests and problem checking; not created normally (it includes a function that reads API keys).
  // If needed, run localStorage.setItem('spicy_ko2_debug', '1') in developer tools and restart Spotify
  let debugOn = false;
  try { debugOn = localStorage.getItem('spicy_ko2_debug') === '1'; } catch (e) {}
  if (debugOn) window.__sko2 = {
    S: () => S, scan: pump, pump, regenerate, buildExport, importData, onToggle, usableEngines, touch, dbAll, dbGet,
    parseAi, soundKo, soundCopy, prepMeta, pickKo, glossaryFor, nameStore, packLines, splitBack, gtxLines, otherTranslators, songHead, buildPrompt, prevLine, markerLine, normStyle, styleName, foreignEl,
    VERSION, translateLine, isFiller, untranslated, plainCount, probeDevice, deviceBlocks, setOnlyHere, revertFixes, fixesOf, usageOf, keyTag, estTok, cool, keysOf, splitKeys, svcOf, SERVICES, retired, gapVals, gapActive, diagInfo, syncCredits, restoreCredits, creditText, preBg, withKeys, callDef, fetchGeminiModels, normalize,
    engKey, setEngKey, customDef, engineIssue, engineFn, engLabel, engInfo, cleanBase, sanitizeCustom, callFor, saveBackup, renderMounted, norm, lineText, lyricLines,
    applyPrefs, splitSegs, needsTranslate, needsTarget, cleanKorean, expandJobs, buildPromptA, buildReviewPrompt, needsEnglish, cleanEnglish, setLang, setUi, ut, detectUi,
    thinkingFor, reviewThinking, geminiError, liveModel, dbCount, openSettings, closeSettings, protectedLine,
    leftover, leftoverPairs, fixLeftovers, reviewNow, plainWords, reAsk, dbPut, BRIGHT_LV, BRIGHT_CAP, stripExtras, repairRec, repairAll, cleanOut,
    briefReason, prettyModel, modelLabel, engineText, thumbUrl, orderPairs, orderedPairsFor, fmtBytes, byteLen, recBytes, fmtDate,
    deleteSaved, deleteAllSaved, editPair, editsOf, applyFixes, progressText, showFail, dbRev: () => dbRev,
    revertEdits, withPartNames, adlibLine, loneQuotes, dropLoneQuotes, hasForeignWord, setStatus,
    _setIdleMs: ms => { AI_IDLE_MS = ms; }, 
    state: () => ({ status: ut(status.text), enabled, curUri, mapUri, mapSize: curMap.size, lyrUri: lyr.uri, lyrKeys: lyr.keys.length, domSeen: domSeen.size, running: Array.from(runs.keys()), kind, kindUri, kindFull, progress: ut(progressText(trackUri())), failNote: failNote && ut(failNote.text) })
  };
  // Tests read screen text through these, so they return it in the display language
  if (debugOn) {
    const W = f => (...a) => { const r = f(...a); return typeof r === 'string' ? ut(r) : r; };
    Object.assign(window.__sko2, {
      styleName: W(styleName), engineText: W(engineText), engLabel: W(engLabel), progressText: W(progressText), briefReason: W(briefReason), fmtDate: W(fmtDate), prettyModel: W(prettyModel), modelLabel: W(modelLabel),
      engInfo: (...a) => { const r = engInfo(...a); return r && typeof r === 'object' ? { ...r, label: ut(r.label), desc: ut(r.desc) } : r; }
    });
  }

  ensureUi();
  schedule(500);
})();
