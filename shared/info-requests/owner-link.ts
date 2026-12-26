/** Lo que firma el enlace de un aviso: el pedido, la acción y hasta qué mensaje del buzón contaba. */
import { OWNER_ACTIONS, type OwnerAction } from "./state";

export interface OwnerLink {
  id: string;
  action: OwnerAction;
  /** Fecha del último mensaje que nombraba el aviso. El enlace no decide sobre los posteriores. */
  seen?: Date | undefined;
}

export function ownerLink(id: string, action: OwnerAction, seen?: Date): string {
  return seen ? `${id}:${action}:${seen.getTime()}` : `${id}:${action}`;
}

export function parseOwnerLink(payload: string): OwnerLink | null {
  const [id, name, seen] = payload.split(":");
  const action = OWNER_ACTIONS.find(a => a === name);
  if (!id || !action || (seen !== undefined && !/^\d+$/.test(seen))) return null;
  return { id, action, seen: seen ? new Date(Number(seen)) : undefined };
}
