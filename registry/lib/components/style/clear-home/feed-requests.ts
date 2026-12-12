interface Subscriber<T> {
  resolve(value: T): void
  reject(error: unknown): void
  detach(): void
}

interface ReadJob<T> {
  key: string
  request(signal: AbortSignal): Promise<T>
  subscribers: Set<Subscriber<T>>
  controller?: AbortController
}

const aborted = () => new DOMException('Request aborted', 'AbortError')

/** Only for idempotent reads. Account and resource must both be part of the key. */
export const createFeedReadPool = <T>(limit = 4) => {
  const jobs = new Map<string, ReadJob<T>>()
  let active = 0

  let drain: () => void
  const run = async (job: ReadJob<T>, controller: AbortController) => {
    try {
      const value = await job.request(controller.signal)
      for (const subscriber of job.subscribers) {
        subscriber.resolve(value)
      }
    } catch (error) {
      for (const subscriber of job.subscribers) {
        subscriber.reject(error)
      }
    } finally {
      for (const subscriber of job.subscribers) {
        subscriber.detach()
      }
      job.subscribers.clear()
      // An aborted request can finish after a new request with the same key has started.
      if (jobs.get(job.key) === job) {
        jobs.delete(job.key)
      }
      active--
      drain()
    }
  }
  drain = () => {
    for (const job of jobs.values()) {
      if (active >= limit) {
        break
      }
      if (!job.controller) {
        job.controller = new AbortController()
        active++
        void run(job, job.controller)
      }
    }
  }

  return (key: string, signal: AbortSignal, request: ReadJob<T>['request']) =>
    new Promise<T>((resolve, reject) => {
      if (signal.aborted) {
        reject(aborted())
        return
      }
      let job = jobs.get(key)
      if (!job) {
        job = { key, request, subscribers: new Set() }
        jobs.set(key, job)
      }
      let subscriber: Subscriber<T>
      const cancel = () => {
        job.subscribers.delete(subscriber)
        reject(aborted())
        if (!job.subscribers.size) {
          jobs.delete(key)
          job.controller?.abort()
        }
      }
      subscriber = {
        resolve,
        reject,
        detach: () => signal.removeEventListener('abort', cancel),
      }
      job.subscribers.add(subscriber)
      signal.addEventListener('abort', cancel, { once: true })
      drain()
    })
}
