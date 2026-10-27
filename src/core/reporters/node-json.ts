// A node:test reporter that prints one JSON line per finished test.
// Defend passes it to `node --test --test-reporter=<this file>`.

interface TestEventData {
  name: string
  file?: string
  details?: {
    type?: string
    error?: { message?: string; failureType?: string; cause?: unknown }
  }
}

interface TestEvent {
  type: string
  data: TestEventData
}

function messageOf(error: NonNullable<NonNullable<TestEventData['details']>['error']>): string {
  const cause = error.cause
  if (cause && typeof cause === 'object' && 'message' in cause) return String(cause.message)
  return String(error.message ?? cause ?? 'failed')
}

export default async function* reporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue
    const { name, file, details } = event.data
    if (details?.type === 'suite') continue
    if (details?.error?.failureType === 'subtestsFailed') continue
    const failed = event.type === 'test:fail'
    const line = { status: failed ? 'failed' : 'passed', name, file, message: failed && details?.error ? messageOf(details.error) : undefined }
    yield `${JSON.stringify(line)}\n`
  }
}
