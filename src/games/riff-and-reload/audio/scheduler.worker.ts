interface SchedulerCommand {
  readonly type: "start" | "stop";
  readonly intervalMs?: number;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<SchedulerCommand>) => void) | null;
  postMessage(message: string): void;
}

const workerSelf = globalThis as unknown as WorkerScope;
let timerId: ReturnType<typeof setInterval> | null = null;

workerSelf.onmessage = (event: MessageEvent<SchedulerCommand>): void => {
  const data = event.data;
  if (data.type === "start") {
    if (timerId !== null) {
      clearInterval(timerId);
    }
    const intervalMs = typeof data.intervalMs === "number" ? data.intervalMs : 25;
    timerId = setInterval(() => {
      workerSelf.postMessage("tick");
    }, intervalMs);
  } else {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }
};
