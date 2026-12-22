import { parentPort } from "node:worker_threads";
import { ForgePlatform } from "@funkonext/core";
import { getManifoldWasm } from "@funkonext/geometry";
import { createComputeTasks, isKernelCrash, type ComputeJob, type ComputeReply } from "./compute.js";
import { registerModules } from "./modules.js";

// A platform with an empty database of its own: this thread can build models, but reach nobody's data
const platform = new ForgePlatform();
registerModules(platform);
const tasks = createComputeTasks(platform);
const port = parentPort!;
const reply = (message: ComputeReply, transfer: ArrayBuffer[] = []) => port.postMessage(message, transfer);

port.on("message", async ({ name, input }: ComputeJob) => {
  try {
    const value = await (tasks[name] as (...args: unknown[]) => Promise<unknown>)(...input);
    // Bytes change hands instead of being copied once more on arrival. A copy of their own first: the original may
    // be a window into a larger buffer that this thread still needs.
    const packed = value as { bytes?: unknown } | null;
    if (value instanceof Uint8Array) {
      const bytes = new Uint8Array(value);
      reply({ value: bytes }, [bytes.buffer]);
    } else if (typeof packed === "object" && packed?.bytes instanceof Uint8Array) {
      const bytes = new Uint8Array(packed.bytes);
      reply({ value: { ...packed, bytes } }, [bytes.buffer]);
    } else {
      reply({ value });
    }
  } catch (err) {
    if (isKernelCrash(err)) return reply({ crash: (err as Error).message });
    const { name, message, stack, code, issues } = err as Error & { code?: unknown; issues?: unknown };
    reply({ error: { name: name ?? "Error", message: message ?? String(err), stack, ...(code === undefined ? {} : { code }), ...(issues === undefined ? {} : { issues }) } });
  }
});

await getManifoldWasm();
reply({ ready: true });
