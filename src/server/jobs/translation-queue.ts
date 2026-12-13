export interface PageJob {
  pid: string;
  rid: string;
  n: number;
  explicit?: boolean;
  cancel?: boolean;
}

export function createTranslationQueue(
  translate: (job: PageJob) => Promise<void>,
  onIdle: (job: PageJob) => void,
) {
  const pending: PageJob[] = [];
  const running = new Set<PageJob>();

  function has(pid: string, rid: string): boolean {
    const matches = (job: PageJob) => !job.cancel && job.pid === pid && job.rid === rid;
    return pending.some(matches) || Array.from(running).some(matches);
  }

  /**
   * @param after 正文結束時保留手動指定的頁面
   */
  function cancel(pid: string, rid: string, after?: number): void {
    const matches = (job: PageJob) =>
      job.pid === pid &&
      job.rid === rid &&
      (after === undefined || (!job.explicit && job.n > after));
    for (let i = pending.length - 1; i >= 0; i--) {
      if (matches(pending[i])) pending.splice(i, 1);
    }
    for (const job of running) {
      if (matches(job)) job.cancel = true;
    }
  }

  async function run(job: PageJob): Promise<void> {
    running.add(job);
    try {
      await translate(job);
    } catch (error) {
      console.error('翻譯工作失敗', error);
    } finally {
      running.delete(job);
      pump();
    }
    if (!job.cancel && !has(job.pid, job.rid)) onIdle(job);
  }

  function pump(): void {
    while (running.size < 2 && pending.length) {
      const job = pending.shift();
      if (job) void run(job).catch(error => console.error('更新翻譯狀態失敗', error));
    }
  }

  function prioritize(job: PageJob): void {
    const samePage = (other: PageJob) => other.pid === job.pid && other.rid === job.rid && other.n === job.n;
    for (const active of running) {
      if (!active.cancel && samePage(active)) {
        active.explicit = true;
        return;
      }
    }
    const index = pending.findIndex(samePage);
    if (index >= 0) pending.splice(index, 1);
    pending.unshift({ ...job, explicit: true });
    pump();
  }

  function enqueue(job: PageJob): void {
    pending.push(job);
    pump();
  }

  return { has, cancel, prioritize, enqueue };
}
