import { PutCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { ApplicationEvent } from "./schemas.ts";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";

export interface ActivityStore {
  record(event: ApplicationEvent): Promise<"recorded" | "duplicate">;
}

export function createActivityStore(
  client: DynamoDBDocumentClient,
  tableName: string,
): ActivityStore {
  return {
    async record(event) {
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: { ...event, recordedAt: new Date().toISOString() },
            ConditionExpression: "attribute_not_exists(eventId)",
          }),
        );
        return "recorded";
      } catch (err) {
        if (err instanceof ConditionalCheckFailedException) return "duplicate";
        throw err;
      }
    },
  };
}
