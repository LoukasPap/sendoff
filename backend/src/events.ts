import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import { monotonicFactory } from "ulid";
import type { Config } from "./config.ts";
import type { ApplicationEvent, ApplicationEventType } from "./schemas.ts";

// Plain ulid() sorts randomly within the same millisecond; this keeps ids increasing.
const ulid = monotonicFactory();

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

function createSnsPublisher(
  client: SNSClient,
  topicArn: string,
): EventPublisher {
  return {
    async publish(event) {
      const message = JSON.stringify(event);
      await client.send(
        new PublishCommand({
          TopicArn: topicArn,
          Message: message,
        }),
      );
    },
  };
}

/** Publishes nothing. Used in tests and in local dev when no topic is configured. */
export const noopPublisher: EventPublisher = {
  async publish() {},
};

export function createPublisher(
  config: Pick<Config, "AWS_REGION" | "SNS_ENDPOINT" | "SNS_TOPIC_ARN">,
): EventPublisher {
  if (!config.SNS_TOPIC_ARN) return noopPublisher;

  const local = config.SNS_ENDPOINT;
  const client = new SNSClient({
    region: config.AWS_REGION,
    ...(local && {
      endpoint: local,
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    }),
  });


  return createSnsPublisher(client, config.SNS_TOPIC_ARN);
}
