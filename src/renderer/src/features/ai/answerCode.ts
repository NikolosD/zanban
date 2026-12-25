/** Detect a fenced block as soon as its opening line streams in. */
export const hasCode = (answer: string) => /^[ \t]*(?:```|~~~)/m.test(answer)
