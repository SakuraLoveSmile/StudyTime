type Listener = () => void;

interface Entry {
  listeners: Set<Listener>;
}

const jobs = new Map<string, Entry>();

export function subscribeImport(sourceId: string, listener: Listener): () => void {
  const entry = jobs.get(sourceId) ?? { listeners: new Set<Listener>() };
  entry.listeners.add(listener);
  jobs.set(sourceId, entry);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) jobs.delete(sourceId);
  };
}

export function notifyImport(sourceId: string): void {
  jobs.get(sourceId)?.listeners.forEach((listener) => listener());
}

export function hasImportJob(sourceId: string): boolean {
  return jobs.has(sourceId);
}

/** 进程内任务：不阻塞 HTTP 响应；SSE 通过 subscribeImport 接收变化。 */
export function startImportJob(
  sourceId: string,
  task: (notify: () => void) => Promise<void>,
): Promise<void> {
  const notify = () => notifyImport(sourceId);
  jobs.set(sourceId, jobs.get(sourceId) ?? { listeners: new Set<Listener>() });
  return task(notify).finally(() => {
    notify();
    jobs.delete(sourceId);
  });
}