import React from "react";

/** Runs an action unless the same one is still running, so that a double click does not create two projects. */
export function createOnce() {
  const running = new Set<string>();
  return async (key: string, action: () => Promise<void>): Promise<void> => {
    if (running.has(key)) return;
    running.add(key);
    try {
      await action();
    } finally {
      running.delete(key);
    }
  };
}

export function useOnce() {
  return React.useState(createOnce)[0];
}
