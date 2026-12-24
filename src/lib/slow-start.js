let slow = false;

/** @description Called when start-up has already waited the slow-start limit before the app mounts, so the start-up fallback says so at once instead of waiting again. */
export function markSlowStart() {
  slow = true;
}

export const startedSlow = () => slow;
