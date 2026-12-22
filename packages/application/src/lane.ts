// The command lane (ADR-0009, amended by ADR-0023): a fair read-write lock. Commands that create or
// change cross-stream facts take it exclusively, one at a time, as before. Ballot commands take it
// shared and run together: the facts they read can only change under the exclusive mode, and each
// ballot append is guarded by its own stream's expected version.
// Fair: waiters are served in arrival order, so a stream of shared holders cannot starve an
// exclusive command, and consecutive shared waiters are admitted together.
export class Lane {
  private shared = 0;
  private exclusive = false;
  private readonly queue: { exclusive: boolean; grant: () => void }[] = [];

  /** Runs `fn` alone: no other holder, shared or exclusive, at the same time. */
  alone<T>(fn: () => Promise<T>): Promise<T> {
    return this.run(true, fn);
  }

  /** Runs `fn` alongside other shared holders, never alongside an exclusive one. */
  together<T>(fn: () => Promise<T>): Promise<T> {
    return this.run(false, fn);
  }

  /** Holders right now (for tests and the profile). */
  get holders(): { shared: number; exclusive: boolean; waiting: number } {
    return { shared: this.shared, exclusive: this.exclusive, waiting: this.queue.length };
  }

  private async run<T>(exclusive: boolean, fn: () => Promise<T>): Promise<T> {
    await this.acquire(exclusive);
    try {
      return await fn();
    } finally {
      if (exclusive) this.exclusive = false;
      else this.shared--;
      this.drain();
    }
  }

  private acquire(exclusive: boolean): Promise<void> {
    return new Promise((grant) => {
      this.queue.push({ exclusive, grant });
      this.drain();
    });
  }

  private drain(): void {
    for (;;) {
      const next = this.queue[0];
      if (!next || this.exclusive) return;
      if (next.exclusive) {
        if (this.shared > 0) return;
        this.exclusive = true;
      } else {
        this.shared++;
      }
      this.queue.shift();
      next.grant();
    }
  }
}
