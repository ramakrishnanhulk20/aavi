export interface GateStep {
  name: string;
  args: string[];
  cwd: string;
}

export interface StepResult {
  code: number;
  output: string;
  timedOut: boolean;
}

export type GateRunner = (step: GateStep) => Promise<StepResult>;

export type GateResult =
  | { ok: true; report: string }
  | { ok: false; message: string };

export interface GateOptions {
  build?: boolean;
  test?: boolean;
}

export function findAcceptedKeys(event: unknown, repoRoot: string): string[];

export function makeRunner(platform: string): GateRunner;

export interface HookEventResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function runHookEvent(
  eventText: string,
  repoRoot: string,
  runStep: GateRunner,
  env: Record<string, string | undefined> | undefined,
  now: () => Date
): Promise<HookEventResult>;

export function runGateForKey(
  key: string,
  repoRoot: string,
  runStep: GateRunner,
  options?: GateOptions,
  env?: Record<string, string | undefined>
): Promise<GateResult>;
