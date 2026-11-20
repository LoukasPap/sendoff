import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
  type Message,
} from "@aws-sdk/client-sqs";
import { loadConfig } from "./src/config.ts";
import { InvalidMessageError, processMessage } from "./src/process-message.ts";
import { createActivityStore } from "./src/activity.ts";
import { createDocumentClient } from "./src/repository.ts";

const config = loadConfig();

const queueUrl = config.SQS_QUEUE_URL;
if (!queueUrl) throw new Error("SQS_QUEUE_URL is required to run the worker");

const dlqUrl = config.SQS_DLQ_URL;
if (!dlqUrl) throw new Error("SQS_DLQ_URL is required to run the worker");

// Everything below is created once and reused for every batch.
const documentClient = createDocumentClient(config);
const local = config.SQS_ENDPOINT;
const sqs = new SQSClient({
  region: config.AWS_REGION,
  ...(local && {
    endpoint: local,
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  }),
});
const store = createActivityStore(documentClient, config.ACTIVITY_TABLE_NAME);

// Ctrl+C or a stop from Docker/the cloud: finish the batch in hand, then exit.
let shuttingDown = false;
const abort = new AbortController();

function shutdown(signal: string) {
  if (shuttingDown) return;
  console.log(`${signal} received, finishing the current batch and stopping`);
  shuttingDown = true;
  // Cuts short a receive call that is waiting on an empty queue.
  abort.abort();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runWorker() {
  console.log(`worker started, polling ${queueUrl}`);

  while (!shuttingDown) {
    let messages: Message[];
    try {
      const result = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: queueUrl,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 20,
        }),
        { abortSignal: abort.signal },
      );
      messages = result.Messages ?? [];
    } catch (err) {
      if (shuttingDown) break;
      console.error("failed to receive messages", err);
      await sleep(5000);
      continue;
    }

    for (const message of messages) {
      if (!message.ReceiptHandle) {
        console.error(
          `message ${message.MessageId} has no receipt handle, skipping`,
        );
        continue;
      }
      try {
        await processMessage(message.Body, store);
        await deleteMessage(message.ReceiptHandle);
      } catch (err) {
        if (err instanceof InvalidMessageError) {
          console.error(
            `invalid message ${message.MessageId}, moving to dead letter queue`,
            message.Body,
            err,
          );
          try {
            // Send first: if this fails the message stays in the main queue.
            await sendToDeadLetterQueue(message.Body);
            await deleteMessage(message.ReceiptHandle);
          } catch (moveErr) {
            console.error(
              `failed to move message ${message.MessageId}, will retry`,
              moveErr,
            );
          }
        } else {
          console.error(
            `failed to process message ${message.MessageId}, will retry`,
            err,
          );
        }
      }
    }
  }

  console.log("worker stopped");
}

async function deleteMessage(receiptHandle: string) {
  await sqs.send(
    new DeleteMessageCommand({
      QueueUrl: queueUrl,
      ReceiptHandle: receiptHandle,
    }),
  );
}

async function sendToDeadLetterQueue(body: string | undefined) {
  await sqs.send(
    new SendMessageCommand({ QueueUrl: dlqUrl, MessageBody: body || "(empty)" }),
  );
}

try {
  await runWorker();
} finally {
  sqs.destroy();
  documentClient.destroy();
}
