import { Worker } from "node:worker_threads";
import { CABINET_MODULE_ID, withCabinetFloor, type CabinetPlan, type GeometryRequest, type GeometryResult, type StructuredIssue } from "@funkonext/contracts";
import type { ForgePlatform, PrivateGeometryData } from "@funkonext/core";
import { combineOutlines, renderMeshSpinStrip, renderMeshStudioThumbnailPng, tracePicture, traceSvg } from "@funkonext/geometry";
import { ForgeFileError, buildCabinetPackage, readForgeFile, surpriseTag, type CabinetPackageJob } from "@funkonext/module-labels";

/**
 * Compute threads for a public server that does not name a number. One core stays free for answering, and each thread
 * needs about 250 MB, so a machine with 2 GB gets one and one with 4 GB up to three.
 */
export function defaultComputeThreads(cores: number, memoryBytes: number): number {
  return Math.max(1, Math.min(3, cores - 1, Math.round(memoryBytes / 1024 ** 3) - 1));
}

export interface ThumbnailSize {
  width: number;
  height: number;
}

/**
 * Everything that computes for a noticeable time. Input and output must survive a structured clone. Bytes (a
 * `Uint8Array` as the result or in its field `bytes`) are handed over instead of copied, whatever their size.
 */
export function createComputeTasks(platform: ForgePlatform) {
  const build = (request: GeometryRequest, privateData: PrivateGeometryData | null): Promise<GeometryResult> => {
    const impl = platform.registry.get(request.moduleId, request.moduleVersion);
    if (!impl) throw new Error(`CORE.ENGINE_UNAVAILABLE: Modul-Release ${request.moduleId}@${request.moduleVersion} ist nicht ausführbar.`);
    return impl.buildGeometry(request, privateData);
  };
  /** The model turned last: its strips are asked for one after the other. */
  let turned: { key: string; result: Promise<GeometryResult> } | null = null;
  return {
    build,
    async thumbnail(request: GeometryRequest, privateData: PrivateGeometryData | null, size: ThumbnailSize): Promise<Uint8Array> {
      const { parts, metadata } = await build(request, privateData);
      return renderMeshStudioThumbnailPng(parts, { ...size, ssaa: 2, moduleId: request.moduleId, metadata });
    },
    /** A strip of the pictures of a full turn (see `SPIN_STRIPS`), for everybody who may look at it but not have its geometry. */
    async spin(request: GeometryRequest, privateData: PrivateGeometryData | null, strip: number): Promise<Uint8Array> {
      const key = JSON.stringify([request.moduleId, request.moduleVersion, request.parameters, privateData]);
      if (turned?.key !== key) turned = { key, result: build(request, privateData) };
      const { parts, metadata } = await turned.result.catch((err) => {
        turned = null;
        throw err;
      });
      const shown = request.moduleId === CABINET_MODULE_ID ? withCabinetFloor(request.parameters as unknown as CabinetPlan, parts) : parts;
      return renderMeshSpinStrip(shown, strip, { moduleId: request.moduleId, metadata });
    },
    /**
     * A preview as the finished JSON answer. A large model costs the server's own thread a noticeable time twice, on
     * arrival from the compute thread and when it is written as JSON; bytes cost it nothing. `blocked` names what
     * keeps the model from being built, so the server need not read the answer.
     */
    async previewJson(request: GeometryRequest, extraIssues: StructuredIssue[]): Promise<{ bytes: Uint8Array; blocked: StructuredIssue[] }> {
      const result = await build(request, null);
      const body: GeometryResult = extraIssues.length > 0 ? { ...result, issues: [...extraIssues, ...result.issues] } : result;
      return { bytes: new TextEncoder().encode(JSON.stringify(body)), blocked: result.issues.filter((i) => i.severity === "blocker") };
    },
    /** The print kit of a cabinet plan, or one file of it: built and packed in one go, only the bytes come back. */
    cabinetPackage: (plan: CabinetPlan, job: CabinetPackageJob) => buildCabinetPackage(plan, job),
    surprise: (...args: Parameters<typeof surpriseTag>) => surpriseTag(...args),
    combine: (...args: Parameters<typeof combineOutlines>) => combineOutlines(...args),
    tracePicture: (...args: Parameters<typeof tracePicture>) => tracePicture(...args),
    traceSvg: (...args: Parameters<typeof traceSvg>) => traceSvg(...args),
    /** A project file of the Keychain Forge; what is wrong with it comes back as a sentence. */
    async forgeFile(raw: string): Promise<{ file: Awaited<ReturnType<typeof readForgeFile>> } | { error: string }> {
      try {
        return { file: await readForgeFile(raw) };
      } catch (err) {
        if (err instanceof ForgeFileError) return { error: err.message };
        throw err;
      }
    },
  };
}

export type ComputeTasks = ReturnType<typeof createComputeTasks>;
type TaskName = keyof ComputeTasks;
type TaskInput<K extends TaskName> = Parameters<ComputeTasks[K]>;
type TaskOutput<K extends TaskName> = Awaited<ReturnType<ComputeTasks[K]>>;

/** Somebody waits for the answer; for a picture among many; for all sides of a model, one of which is there already; nobody waits. */
export type Priority = "interactive" | "picture" | "turn" | "background";

export interface Compute {
  /** Whether the server can answer while something is computed */
  readonly parallel: boolean;
  run<K extends TaskName>(name: K, input: TaskInput<K>, priority?: Priority): Promise<TaskOutput<K>>;
  close(): Promise<void>;
}

export interface ComputeJob {
  name: TaskName;
  input: unknown[];
}
export type ComputeReply = { ready: true } | { value: unknown } | { crash: string } | { error: { name: string; message: string; stack?: string; code?: unknown; issues?: unknown } };

/**
 * The geometry kernel has crashed, not just refused a model. It goes on answering afterwards, but with what the crash
 * left behind in its memory: after a few of them no model can be built anymore.
 */
export const isKernelCrash = (err: unknown): boolean =>
  err instanceof Error && (err.name === "RuntimeError" || err.message.startsWith("Aborted("));

/** The kernel cannot be loaded a second time within a thread. Measured: it survived seven crashes, not the eighth. */
const MAX_KERNEL_CRASHES = 3;

const failedError = () =>
  Object.assign(new Error("CORE.GEOMETRY_FAILED: Die Berechnung ist abgebrochen. Bitte vereinfache das Modell und versuche es erneut."), { statusCode: 500 });

/** What was computed, for the log: never the input itself, which belongs to the member. */
const describeJob = ({ name, input }: ComputeJob) => {
  const { moduleId } = (input[0] ?? {}) as { moduleId?: unknown };
  return typeof moduleId === "string" ? `${name} ${moduleId}` : name;
};

/** Computes in the server's own thread. Nothing else is answered meanwhile. */
export class LocalCompute implements Compute {
  public readonly parallel = false;
  private last: Promise<unknown> = Promise.resolve();
  private lastTurn: Promise<unknown> = Promise.resolve();
  private pictures = 0;

  private crashes = 0;

  /** `onKernelBroken` is called when only a new process can help. */
  constructor(
    private readonly tasks: ComputeTasks,
    private readonly onKernelBroken?: () => void
  ) {}

  public run<K extends TaskName>(name: K, input: TaskInput<K>, priority: Priority = "interactive"): Promise<TaskOutput<K>> {
    const start = async (): Promise<TaskOutput<K>> => {
      try {
        return (await (this.tasks[name] as (...args: unknown[]) => unknown)(...input)) as TaskOutput<K>;
      } catch (err) {
        if (!isKernelCrash(err)) throw err;
        console.error(`[compute] Geometrie-Kern abgestürzt (${describeJob({ name, input })}):`, (err as Error).message);
        if (++this.crashes === MAX_KERNEL_CRASHES) this.onKernelBroken?.();
        throw failedError();
      }
    };
    if (priority === "interactive") return start();
    if (priority === "turn") {
      // Lets every picture go first, also those asked for later
      const job = this.lastTurn.catch(() => {}).then(async (): Promise<TaskOutput<K>> => {
        while (this.pictures > 0) await this.last.catch(() => {});
        return this.run(name, input, "picture");
      });
      this.lastTurn = job;
      return job;
    }
    this.pictures++;
    // Pictures one at a time, with a pause in between for everything else the server has to answer
    const job = this.last.catch(() => {}).then(() => new Promise((resolve) => setImmediate(resolve))).then(start).finally(() => { this.pictures--; });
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
  /** After a failed start, not tried again before this time */
  retryAt: number;
}

/**
 * Computes in threads of its own, so the server keeps answering and a second processor core is used. A thread takes
 * one job at a time, the most urgent first. One that crashes or hangs costs only the job it was working on. While no
 * thread starts at all, the server computes itself: slow answers are better than none.
 */
export class ThreadedCompute implements Compute {
  private readonly queues: Record<Priority, QueuedJob[]> = { interactive: [], picture: [], turn: [], background: [] };
  private readonly slots: Slot[];
  private readonly local: LocalCompute;
  private closed = false;

  constructor(
    threads: number,
    tasks: ComputeTasks,
    private readonly options: { timeoutMs?: number; startTimeoutMs?: number; retryMs?: number; entry?: URL; onKernelBroken?: () => void } = {}
  ) {
    this.local = new LocalCompute(tasks, options.onKernelBroken);
    this.slots = Array.from({ length: threads }, () => ({ worker: null, ready: false, job: null, retryAt: 0 }));
    for (const slot of this.slots) this.start(slot);
  }

  public get parallel(): boolean {
    return this.slots.some((slot) => slot.worker || Date.now() >= slot.retryAt);
  }

  public run<K extends TaskName>(name: K, input: TaskInput<K>, priority: Priority = "interactive"): Promise<TaskOutput<K>> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(closedError());
      this.queues[priority].push({ name, input, resolve, reject });
      if (this.parallel) this.pump();
      else this.computeHere();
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
    const startTimer = setTimeout(() => void worker.terminate(), this.options.startTimeoutMs ?? 60_000);
    let reason: Error | null = null;
    worker.on("message", (reply: ComputeReply) => {
      if ("ready" in reply) {
        clearTimeout(startTimer);
        slot.ready = true;
      } else if ("crash" in reply) {
        // Not to be used again. Its exit answers this job and starts a new thread for those that are waiting.
        reason = new Error(`Geometrie-Kern abgestürzt (${slot.job ? describeJob(slot.job) : "ohne Auftrag"}): ${reply.crash}`);
        void worker.terminate();
        return;
      } else if ("error" in reply) this.finish(slot, (job) => job.reject(Object.assign(new Error(reply.error.message), reply.error)));
      else this.finish(slot, (job) => job.resolve(reply.value));
      this.pump();
    });
    worker.on("error", (err) => {
      reason = err instanceof Error ? err : new Error(String(err));
    });
    worker.on("exit", () => {
      clearTimeout(startTimer);
      const started = slot.ready;
      Object.assign(slot, { worker: null, ready: false });
      this.finish(slot, (job) => job.reject(this.closed ? closedError() : failedError()));
      if (this.closed) return;
      console.error("[compute] Rechen-Thread beendet:", reason?.message ?? "ohne Meldung");
      if (started) return this.pump();
      slot.retryAt = Date.now() + (this.options.retryMs ?? 60_000);
      if (this.parallel) return this.pump();
      console.error("[compute] Rechen-Threads starten nicht, der Server rechnet vorerst selbst.");
      this.computeHere();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.job || this.closed) continue;
      const job = this.queues.interactive[0] ?? this.queues.picture[0] ?? this.queues.turn[0] ?? this.queues.background[0];
      if (!job) return;
      if (!slot.worker && Date.now() >= slot.retryAt) this.start(slot);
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

  private computeHere(): void {
    for (const priority of ["interactive", "picture", "turn"] as const) {
      for (const job of this.queues[priority].splice(0)) this.local.run(job.name, job.input as never, priority).then(job.resolve, job.reject);
    }
    // Nobody waits for these, and they would keep everybody else waiting
    for (const job of this.queues.background.splice(0)) job.reject(new Error("CORE.GEOMETRY_ABORTED: Dafür fehlt gerade ein Rechen-Thread."));
  }
}

const closedError = () => new Error("CORE.GEOMETRY_ABORTED: Der Server wird gerade beendet.");
