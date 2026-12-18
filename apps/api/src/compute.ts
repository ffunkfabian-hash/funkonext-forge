import { Worker } from "node:worker_threads";
import type { GeometryRequest, GeometryResult } from "@funkonext/contracts";
import type { ForgePlatform, PrivateGeometryData } from "@funkonext/core";
import { combineOutlines, renderMeshStudioThumbnailPng } from "@funkonext/geometry";

export interface ThumbnailSize {
  width: number;
  height: number;
}

/** Everything that computes for a noticeable time. Input and output must survive a structured clone. */
export function createComputeTasks(platform: ForgePlatform) {
  const build = (request: GeometryRequest, privateData: PrivateGeometryData | null): Promise<GeometryResult> => {
    const impl = platform.registry.get(request.moduleId, request.moduleVersion);
    if (!impl) throw new Error(`CORE.ENGINE_UNAVAILABLE: Modul-Release ${request.moduleId}@${request.moduleVersion} ist nicht ausführbar.`);
    return impl.buildGeometry(request, privateData);
  };
  return {
    build,
    async thumbnail(request: GeometryRequest, privateData: PrivateGeometryData | null, size: ThumbnailSize): Promise<Uint8Array> {
      const { parts, metadata } = await build(request, privateData);
      return renderMeshStudioThumbnailPng(parts, { ...size, ssaa: 2, moduleId: request.moduleId, metadata });
    },
    combine: (...args: Parameters<typeof combineOutlines>) => combineOutlines(...args),
  };
}

export type ComputeTasks = ReturnType<typeof createComputeTasks>;
type TaskName = keyof ComputeTasks;
type TaskInput<K extends TaskName> = Parameters<ComputeTasks[K]>;
type TaskOutput<K extends TaskName> = Awaited<ReturnType<ComputeTasks[K]>>;

/** Somebody waits for the answer; somebody waits for a picture among many; nobody waits. */
export type Priority = "interactive" | "picture" | "background";

export interface Compute {
  run<K extends TaskName>(name: K, input: TaskInput<K>, priority?: Priority): Promise<TaskOutput<K>>;
  close(): Promise<void>;
}

export interface ComputeJob {
  name: TaskName;
  input: unknown[];
}
export type ComputeReply = { ready: true } | { value: unknown } | { error: { message: string; code?: unknown; issues?: unknown } };

/** Computes in the server's own thread. Nothing else is answered meanwhile. */
export class LocalCompute implements Compute {
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly tasks: ComputeTasks) {}

  public run<K extends TaskName>(name: K, input: TaskInput<K>, priority: Priority = "interactive"): Promise<TaskOutput<K>> {
    const start = async (): Promise<TaskOutput<K>> => (await (this.tasks[name] as (...args: unknown[]) => unknown)(...input)) as TaskOutput<K>;
    if (priority === "interactive") return start();
    // Pictures one at a time, with a pause in between for everything else the server has to answer
    const job = this.last.catch(() => {}).then(() => new Promise((resolve) => setImmediate(resolve))).then(start);
    this.last = job;
    return job;
  }

  public async close(): Promise<void> {}
}

interface QueuedJob extends ComputeJob {
  resolve(value: any): void;
  reject(error: Error): void;
}
interface Slot {
  worker: Worker | null;
  ready: boolean;
  job: QueuedJob | null;
  timer?: NodeJS.Timeout;
}

/**
 * Computes in threads of its own, so the server keeps answering and a second processor core is used. A thread takes
 * one job at a time, the most urgent first. One that crashes or hangs costs only the job it was working on.
 */
export class ThreadedCompute implements Compute {
  private readonly queues: Record<Priority, QueuedJob[]> = { interactive: [], picture: [], background: [] };
  private readonly slots: Slot[];
  private closed = false;
  /** Set when threads do not start at all: slow answers are better than none. */
  private fallback: Compute | null = null;

  constructor(
    threads: number,
    private readonly tasks: ComputeTasks,
    private readonly options: { timeoutMs?: number; entry?: URL } = {}
  ) {
    this.slots = Array.from({ length: threads }, () => ({ worker: null, ready: false, job: null }));
    for (const slot of this.slots) this.start(slot);
  }

  public run<K extends TaskName>(name: K, input: TaskInput<K>, priority: Priority = "interactive"): Promise<TaskOutput<K>> {
    if (this.fallback) return this.fallback.run(name, input, priority);
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(closedError());
      this.queues[priority].push({ name, input, resolve, reject });
      this.pump();
    });
  }

  public async close(): Promise<void> {
    this.closed = true;
    for (const queue of Object.values(this.queues)) for (const job of queue.splice(0)) job.reject(closedError());
    await Promise.all(this.slots.map((slot) => slot.worker?.terminate()));
  }

  private start(slot: Slot): void {
    const worker = new Worker(this.options.entry ?? new URL("./compute-worker.ts", import.meta.url), {
      execArgv: ["--import", import.meta.resolve("tsx")],
    });
    worker.unref();
    Object.assign(slot, { worker, ready: false });
    let reason: Error | null = null;
    worker.on("message", (reply: ComputeReply) => {
      if ("ready" in reply) slot.ready = true;
      else if ("error" in reply) this.finish(slot, (job) => job.reject(Object.assign(new Error(reply.error.message), reply.error)));
      else this.finish(slot, (job) => job.resolve(reply.value));
      this.pump();
    });
    worker.on("error", (err) => {
      reason = err instanceof Error ? err : new Error(String(err));
    });
    worker.on("exit", () => {
      const started = slot.ready;
      Object.assign(slot, { worker: null, ready: false });
      this.finish(slot, (job) => job.reject(this.closed ? closedError() : new Error("CORE.GEOMETRY_FAILED: Die Berechnung ist abgebrochen. Bitte vereinfache das Modell und versuche es erneut.")));
      if (this.closed) return;
      console.error("[compute] Rechen-Thread beendet:", reason?.message ?? "ohne Meldung");
      if (started) return this.pump();
      console.error("[compute] Rechen-Threads starten nicht, der Server rechnet selbst.");
      this.useFallback();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.job || this.closed || this.fallback) continue;
      const job = this.queues.interactive[0] ?? this.queues.picture[0] ?? this.queues.background[0];
      if (!job) return;
      if (!slot.worker) this.start(slot);
      if (!slot.ready) continue;
      for (const queue of Object.values(this.queues)) if (queue[0] === job) queue.shift();
      slot.job = job;
      // Keeps the process alive exactly as long as somebody waits
      slot.worker!.ref();
      slot.timer = setTimeout(() => void slot.worker?.terminate(), this.options.timeoutMs ?? 180_000);
      try {
        slot.worker!.postMessage({ name: job.name, input: job.input } satisfies ComputeJob);
      } catch (err) {
        this.finish(slot, (j) => j.reject(err as Error));
      }
    }
  }

  private finish(slot: Slot, settle: (job: QueuedJob) => void): void {
    const job = slot.job;
    clearTimeout(slot.timer);
    slot.job = null;
    slot.worker?.unref();
    if (job) settle(job);
  }

  private useFallback(): void {
    this.fallback ??= new LocalCompute(this.tasks);
    for (const [priority, queue] of Object.entries(this.queues) as Array<[Priority, QueuedJob[]]>) {
      for (const job of queue.splice(0)) this.fallback.run(job.name, job.input as never, priority).then(job.resolve, job.reject);
    }
  }
}

const closedError = () => new Error("CORE.GEOMETRY_ABORTED: Der Server wird gerade beendet.");
