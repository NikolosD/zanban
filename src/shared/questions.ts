import type { TranscriptSegment } from './types.js'

const MIN_QUESTION_WORDS = 4

const SENTENCE_BREAK = /(?<=[.!?…])\s+/
const ASKING_END = /\?[!?.…"'»”)]*$/
const STATING_END = /[.!…]["'»”)]*$/

function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

/**
 * The last sentence of `text` that ends in "?" and is long enough to search on.
 * Retrieval and auto-answer both take their question from here, so a punctuated
 * question can't mean one thing to the search and another to the detector.
 */
export function lastQuestion(text: string): string | null {
  const sentences = text.split(SENTENCE_BREAK)
  for (let i = sentences.length - 1; i >= 0; i--) {
    const sentence = sentences[i]!
    if (ASKING_END.test(sentence) && wordCount(sentence) >= MIN_QUESTION_WORDS) return sentence
  }
  return null
}

const wordSet = (source: string): Set<string> => new Set(source.split(' '))

const LEADING_FILLERS = wordSet(
  'um uh uhm er erm hmm mm ah oh okay ok so well like yeah yep right alright sure actually basically and but also then now anyway hi hello hey everyone everybody ну э эм ээ мм ага угу да ок окей ладно хорошо значит короче типа так вот и а но тогда итак'
)

const phrase = (source: string): RegExp => new RegExp(`^(?:${source})(?: |$)`, 'u')

// "Can you hear me?" opens every call and answering it is noise.
const AUDIENCE = '(?:you|you all|all of you|everyone|everybody|anyone|anybody|all)'
const CALL_CHECK_INS = [
  phrase(`(?:can|could|do|did) ${AUDIENCE} (?:hear|see) (?:me|us|my screen|the screen)`),
  new RegExp(`^(?:can|could|do|did) ${AUDIENCE} (?:hear|see) (?:this|that|it)$`, 'u'),
  phrase(
    '(?:is|are) (?:everyone|everybody|anyone|you all|all of you) (?:able|ready|here|there|good|ok|okay|fine|with me|following)'
  ),
  phrase('(?:do|does|did) (?:that|this|it) make sense'),
  phrase('(?:is|was) (?:that|this|it) (?:clear|ok|okay|fine|good)'),
  phrase('you know what i'),
  phrase('(?:(?:do|did) you )?see what i mean'),
  phrase('(?:do|did) you (?:get|follow) (?:me|it|that|what i)'),
  phrase('(?:are )?you (?:still )?(?:there|with me)'),
  phrase(
    "how(?:'s| is| are) (?:you|everyone|everybody|it going|everything|things|your (?:day|week|morning|weekend))"
  ),
  phrase('(?:вы )?(?:меня |нас )?(?:хорошо |нормально |отлично )?(?:слышите|видите)'),
  phrase('(?:все |всем |вам |мне )?(?:меня |нас )?(?:хорошо |нормально )?(?:слышно|видно)'),
  phrase('все (?:меня |нас )?(?:хорошо |нормально )?(?:слышат|видят)'),
  phrase('(?:мой |наш )?экран (?:всем |вам )?(?:виден|видно|видите)'),
  phrase('(?:вам |всем )?(?:все )?(?:понятно|ясно)'),
  phrase('вы меня понимаете'),
  phrase('как (?:ваши |у вас |твои |у тебя )?дела'),
  phrase('как (?:вы )?(?:поживаете|себя чувствуете)'),
  phrase('вы (?:еще )?(?:здесь|тут|на связи|со мной)')
]

const EN_WH = wordSet(
  "what why how when where who whom whose which what's why's how's when's where's who's what're who're"
)
const EN_AUX = wordSet(
  'do does did is are was were can could would will should shall have has had may might am'
)
const EN_SUBJECTS = wordSet(
  'you i we they he she it there your my our their anyone anybody everyone this that these those the'
)
const EN_IMPERATIVE_DO = wordSet('it this that these those the')
// "what I mean", "when we ship": a clause, not a question.
const EN_CLAUSE_SUBJECTS = wordSet('i we you they he she a an')
const EN_HOW_FOLLOW = wordSet('many much long often far about soon big old come else')

const RU_WH = wordSet(
  'что кто как какой какая какое какие каких каким какую какому какого где куда откуда когда почему зачем сколько чей чья чье чьи чем кому кого отчего насколько неужели разве'
)
// "что ж", "как правило", "где-то": the word is an idiom, not a question.
const RU_IDIOM_FOLLOW = wordSet(
  'ж же бы только раз правило обычно известно уже и касается до то нибудь либо ни'
)
const RU_CLAUSE_SUBJECTS = wordSet('я мы')
const RU_REQUEST_OPENERS = wordSet('можете можешь сможете сможешь расскажете')

function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[’‘`´]/g, "'")
      .match(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu) ?? []
  )
}

function withoutLeadingFillers(tokens: string[]): string[] {
  let start = 0
  while (start < tokens.length && LEADING_FILLERS.has(tokens[start]!)) start++
  return tokens.slice(start)
}

function opensWithEnglishQuestion(words: string[]): boolean {
  const [first = '', second = ''] = words
  if (EN_WH.has(first)) {
    if (EN_CLAUSE_SUBJECTS.has(second)) return false
    return (
      first.includes("'") ||
      EN_HOW_FOLLOW.has(second) ||
      words.slice(1, 4).some((w) => EN_AUX.has(w))
    )
  }
  if (first === 'do' && EN_IMPERATIVE_DO.has(second)) return false
  return EN_AUX.has(first) && EN_SUBJECTS.has(second)
}

function opensWithRussianQuestion(words: string[]): boolean {
  const [first = '', second = ''] = words
  if (RU_WH.has(first)) return !RU_IDIOM_FOLLOW.has(second) && !RU_CLAUSE_SUBJECTS.has(second)
  return RU_REQUEST_OPENERS.has(first) || words.slice(1, 3).includes('ли')
}

export function endsWithQuestionMark(sentence: string): boolean {
  return ASKING_END.test(sentence)
}

/**
 * The question the other side just asked, if the last sentence of what they
 * said is one: it ends in "?", or has no closing punctuation and opens with a
 * question word. Null for statements, fillers, interjections shorter than
 * MIN_QUESTION_WORDS ("ok?", "да?") and call check-ins ("can you hear me?").
 */
export function findQuestion(utterance: string): string | null {
  const sentence = utterance.trim().split(SENTENCE_BREAK).at(-1) ?? ''
  const words = withoutLeadingFillers(tokenize(sentence))
  if (words.length < MIN_QUESTION_WORDS) return null
  const spoken = words.join(' ')
  if (CALL_CHECK_INS.some((re) => re.test(spoken))) return null
  if (endsWithQuestionMark(sentence)) return lastQuestion(sentence)
  // Punctuation from the speech recognizer beats guessing from the first word;
  // the opener is only a fallback for text that arrives unpunctuated.
  if (STATING_END.test(sentence)) return null
  return opensWithEnglishQuestion(words) || opensWithRussianQuestion(words) ? sentence : null
}

/** Stable across punctuation, casing and leading fillers, so a repeat is recognised. */
export function questionKey(question: string): string {
  return withoutLeadingFillers(tokenize(question)).join(' ')
}

/** The latest thing the other side said, once the recognizer committed it. */
export function lastSystemFinal(
  finals: readonly TranscriptSegment[]
): TranscriptSegment | undefined {
  for (let i = finals.length - 1; i >= 0; i--) {
    const s = finals[i]!
    if (s.channel === 'system' && s.text.trim().length > 0) return s
  }
  return undefined
}

/**
 * Everything the other side said after segment `afterId` (all of it when null or
 * gone), joined the way retrieval joins it, so a question the recognizer split
 * across segments is read whole.
 */
export function systemSpeechSince(
  finals: readonly TranscriptSegment[],
  afterId: string | null
): { text: string; lastId: string } | null {
  const spoken = finals
    .slice(afterId === null ? 0 : finals.findIndex((s) => s.id === afterId) + 1)
    .filter((s) => s.channel === 'system' && s.text.trim().length > 0)
  const last = spoken.at(-1)
  return last ? { text: spoken.map((s) => s.text.trim()).join(' '), lastId: last.id } : null
}

/**
 * What an Answer now responds to: the question retrieval searches for, else
 * their latest words. A recognizer that cut the question in two finals leaves
 * neither half alone worth showing.
 */
export function currentQuestion(finals: readonly TranscriptSegment[]): string | undefined {
  const spoken = systemSpeechSince(finals, null)
  if (!spoken) return undefined
  return lastQuestion(spoken.text) ?? lastSystemFinal(finals)?.text.trim()
}

const SHORT_FOLLOW_UP = /^(?:почему|зачем|как именно|например|why|how so|for example)$/u
const TASK_OPENER =
  /^(?:пожалуйста |please )?(?:напиши(?:те)?|реализуй(?:те)?|реши(?:те)?|спроектируй(?:те)?|составь(?:те)?|write|implement|solve|design) /u
const TASK_SUBJECT =
  /(?:^| )(?:функцию|программу|код|метод|запрос|алгоритм|решение|задачу|сервис|структуру|тесты?|обработчик|класс|систему|api|sql|function|program|code|method|query|algorithm|solution|problem|service|tests?|handler|class|system)(?: |$)/u

export function isShortFollowUp(key: string): boolean {
  return SHORT_FOLLOW_UP.test(key)
}

export function interviewQuestions(text: string, followUp: boolean): string[] {
  const parts = text.trim().split(SENTENCE_BREAK)
  return parts.flatMap((raw) => {
    const part = raw.replace(
      /(?<![\p{L}])г[ао]р{1,2}утин(а|у|ы|ой|е|ами|ах|ам)?(?![\p{L}])/giu,
      (_, suffix: string | undefined) => 'горутин' + (suffix ?? '')
    )
    const normalized = withoutLeadingFillers(tokenize(part)).join(' ')
    if (CALL_CHECK_INS.some((re) => re.test(normalized))) return []
    if (/^(?:расскажи(?:те)?|объясни(?:те)?|опиши(?:те)?) пожалуйста$/u.test(normalized)) return []
    if (TASK_OPENER.test(normalized) && TASK_SUBJECT.test(normalized)) return [part]
    if (
      /^(?:а )?(?:когда|как|зачем|почему|где)\s+(?:(?:его|её|ее|их|это|здесь|там)\s+)?(?:нужно|надо|следует|можно|стоит|лучше)\s+[^,;.?!]{3,}\.?$/iu.test(
        part
      )
    )
      return [part.replace(/\.?$/, '?')]
    const found = findQuestion(part)
    if (found) return [found]
    if (
      /^(?:расскажи(?:те)?|опиши(?:те)?|объясни(?:те)?|приведи(?:те)?|назови(?:те)?|tell me|describe|explain)[,:]?\s+.{4,}/iu.test(
        part
      )
    )
      return [part]
    if (
      /^(?:что такое|как [а-яё]+(?:ть|ти|чь)(?:ся)?|зачем нужен|для чего нужен)\s+.{2,}[.!]?$/iu.test(
        part
      ) ||
      (/^(?:почему|зачем|когда|какие|какой|сколько|чем|как|что такое|а в|а на|что за|где|какая|как именно|какой был|how about|what about|why|what is)\s+.+\?$/iu.test(
        part
      ) &&
        !/^как (?:у вас )?дела/iu.test(part))
    )
      return [part]
    if (followUp && endsWithQuestionMark(part) && isShortFollowUp(normalized)) return [part]
    return []
  })
}
