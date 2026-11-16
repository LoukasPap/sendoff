import { PublishCommand, type SNSClient } from "@aws-sdk/client-sns";
import { ulid } from "ulid";

export type ApplicationEventType =
  | "application.created"
  | "application.updated"
  | "application.deleted"
  | "application.archived";

export interface ApplicationEvent {
  eventId: string;
  type: ApplicationEventType;
  occurredAt: string;
  userId: string;
  applicationId: string;
  data?: Record<string, unknown>;
}

export interface EventPublisher {
  publish(event: ApplicationEvent): Promise<void>;
}

export function newEvent(
  type: ApplicationEventType,
  userId: string,
  applicationId: string,
  data?: Record<string, unknown>,
): ApplicationEvent {
  return {
    eventId: ulid(),
    type,
    occurredAt: new Date().toISOString(),
    userId,
    applicationId,
    data,
  };
}

export function createSnsPublisher(client: SNSClient, topicArn: string): EventPublisher {
    return {
        async publish(event) {
            const message = JSON.stringify(event);
            await client.send(new PublishCommand({
                TopicArn: topicArn,
                Message: message,
            }));
        }
    }
}

/** Publishes nothing. Used in tests and in local dev when no topic is configured. */
export const noopPublisher: EventPublisher = {
  async publish() {},
};
