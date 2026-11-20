import type { ActivityStore } from "./activity.ts";
import { applicationEventSchema } from "./schemas.ts";

export class InvalidMessageError extends Error {}

export async function processMessage(
  body: string | undefined,
  store: ActivityStore,
): Promise<void> {
  let validatedData;

  try {
    const data = JSON.parse(body ?? "");
    validatedData = applicationEventSchema.parse(data);
  } catch (err) {
    throw new InvalidMessageError(`Invalid message: ${err}`);
  }

  await store.record(validatedData);
}
