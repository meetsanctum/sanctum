import { ManagerRefusal, ManagerUnavailable } from "../manager.js";

// System's refusals (updates, Restart and Shut down, Free up space, wall
// displays), and the manager's answers as them.

export const systemErrorCodes = {
  invalid_version: 400,
  busy: 409,
  // Another program holds a port the core would open, such as the display
  // port.
  port_taken: 409,
  // Another program holds Home Assistant's port, as Home Assistant does on
  // the same machine.
  home_assistant_port_taken: 409,
  manager_unavailable: 503,
} as const;
export type SystemErrorCode = keyof typeof systemErrorCodes;

export class SystemError extends Error {
  readonly status: number;

  constructor(readonly code: SystemErrorCode) {
    super(code);
    this.status = systemErrorCodes[code];
  }
}

// The manager's answers as the core's refusals.
export async function relay<T>(call: () => Promise<T>) {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ManagerUnavailable) {
      throw new SystemError("manager_unavailable");
    }
    if (error instanceof ManagerRefusal) {
      if (error.code === "port_taken") throw new SystemError("port_taken");
      if (error.code === "home_assistant_port_taken") {
        throw new SystemError("home_assistant_port_taken");
      }
      if (error.status === 409) throw new SystemError("busy");
      if (error.status === 400) throw new SystemError("invalid_version");
      // An answer the core cannot read or a call the manager does not know:
      // an older manager, until the update replaces it.
      throw new SystemError("manager_unavailable");
    }
    throw error;
  }
}
