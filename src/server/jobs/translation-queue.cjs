'use strict';

/** @typedef {{pid:string, rid:string, n:number, explicit?:boolean, cancel?:boolean}} PageJob */

/**
 * @param {(job: PageJob) => Promise<void>} translate
 * @param {(job: PageJob) => void} onIdle
 */
function createTranslationQueue(translate, onIdle) {
  /** @type {PageJob[]} */
  const pending = [];
  /** @type {Set<PageJob>} */
  const running = new Set();

  /**
   * @param {string} pid
   * @param {string} rid
   */
  function has(pid, rid) {
    /** @param {PageJob} job */
    const matches = job => !job.cancel && job.pid === pid && job.rid === rid;
    return pending.some(matches) || Array.from(running).some(matches);
  }

  /**
   * @param {string} pid
   * @param {string} rid
   * @param {number} [after] 正文結束時保留手動指定的頁面
   */
  function cancel(pid, rid, after) {
    /** @param {PageJob} job */
    const matches = job => job.pid === pid && job.rid === rid &&
      (after === undefined || (!job.explicit && job.n > after));
    for (let i = pending.length - 1; i >= 0; i--) {
      if (matches(pending[i])) pending.splice(i, 1);
    }
    for (const job of running) {
      if (matches(job)) job.cancel = true;
    }
  }

  /** @param {PageJob} job */
  async function run(job) {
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

  function pump() {
    while (running.size < 2 && pending.length) {
      const job = pending.shift();
      if (job) void run(job).catch(error => console.error('更新翻譯狀態失敗', error));
    }
  }

  /** @param {PageJob} job */
  function prioritize(job) {
    /** @param {PageJob} other */
    const samePage = other => other.pid === job.pid && other.rid === job.rid && other.n === job.n;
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

  /** @param {PageJob} job */
  function enqueue(job) {
    pending.push(job);
    pump();
  }

  return { has, cancel, prioritize, enqueue };
}

module.exports = { createTranslationQueue };
