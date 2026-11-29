/**
 * "Latest wins" async runner used for seeking/scrubbing.
 *
 * At most one task runs at a time. Requests that arrive while a task is in flight replace each other
 * (only the newest value is kept) and run once the current task finishes. Every returned promise
 * resolves when the queue drains, i.e. after the newest request has completed — so a burst of
 * scrub seeks costs one decode per in-flight round-trip instead of one per pointer event, and each
 * completed intermediate seek can still be shown for progressive feedback.
 *
 * Tasks never reject the callers: a failing task is reported via `onError` and the queue continues.
 */
export class LatestOnlyRunner<T> {
  private running = false;
  private hasPending = false;
  private pending: T | undefined;
  private waiters: Array<() => void> = [];
  private disposed = false;

  constructor(
    /** `isLatest()` turns false as soon as a newer request is queued. */
    private readonly task: (value: T, isLatest: () => boolean) => Promise<void>,
    private readonly onError?: (err: unknown) => void,
  ) {}

  /** True while a task is running or queued. */
  get busy(): boolean {
    return this.running || this.hasPending;
  }

  request(value: T): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.pending = value;
    this.hasPending = true;
    const done = new Promise<void>((resolve) => this.waiters.push(resolve));
    if (!this.running) void this.drain();
    return done;
  }

  /** Drop queued work and resolve every waiter (used on destroy / reload). */
  cancel(): void {
    this.hasPending = false;
    this.pending = undefined;
    this.flushWaiters();
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
  }

  private readonly isLatest = (): boolean => !this.hasPending;

  private async drain(): Promise<void> {
    this.running = true;
    try {
      while (this.hasPending && !this.disposed) {
        const value = this.pending as T;
        this.hasPending = false;
        this.pending = undefined;
        try {
          await this.task(value, this.isLatest);
        } catch (err) {
          this.onError?.(err);
        }
      }
    } finally {
      this.running = false;
      this.flushWaiters();
    }
  }

  private flushWaiters(): void {
    if (this.waiters.length === 0) return;
    const w = this.waiters;
    this.waiters = [];
    for (let i = 0; i < w.length; i++) w[i]();
  }
}
