import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

const memoryStore = new Map();
let docClient;

function getDocClient() {
  if (!docClient) {
    const client = new DynamoDBClient({});
    docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return docClient;
}

export function buildCacheKey(provider, gridKey, validHourUtc) {
  return `${provider}#${gridKey}#${validHourUtc}`;
}

/**
 * Read a cached forecast entry if present and unexpired. Uses DynamoDB when
 * WEATHER_CACHE_TABLE is set, otherwise an in-memory Map for local development.
 */
export async function getCachedForecast(pk) {
  const nowSec = Math.floor(Date.now() / 1000);
  const tableName = process.env.WEATHER_CACHE_TABLE;

  if (!tableName) {
    const entry = memoryStore.get(pk);
    if (!entry || entry.ttl <= nowSec) {
      memoryStore.delete(pk);
      return null;
    }
    return entry;
  }

  const res = await getDocClient().send(new GetCommand({ TableName: tableName, Key: { pk } }));
  if (!res.Item || res.Item.ttl <= nowSec) {
    return null;
  }
  return res.Item;
}

/**
 * Store a permitted forecast entry with an explicit TTL in seconds.
 */
export async function putCachedForecast(pk, payload, ttlSeconds = 3600, options = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = nowSec + ttlSeconds;
  const item = { pk, ttl, ...payload };
  const tableName = process.env.WEATHER_CACHE_TABLE;
  const hasExpectedVersion = typeof options.expectedVersion === 'number';

  if (!tableName) {
    if (hasExpectedVersion) {
      const existing = memoryStore.get(pk);
      const currentVersion = existing && existing.ttl > nowSec ? (existing.version ?? 0) : 0;
      if (currentVersion !== options.expectedVersion) {
        const err = new Error('Concurrent cache update conflict');
        err.name = 'ConditionalCheckFailedException';
        throw err;
      }
    }
    memoryStore.set(pk, item);
    return;
  }

  const commandInput = { TableName: tableName, Item: item };
  if (hasExpectedVersion) {
    if (options.expectedVersion === 0) {
      commandInput.ConditionExpression = 'attribute_not_exists(pk) OR #ttl <= :nowSec';
      commandInput.ExpressionAttributeNames = { '#ttl': 'ttl' };
      commandInput.ExpressionAttributeValues = { ':nowSec': nowSec };
    } else {
      commandInput.ConditionExpression = 'version = :expectedVersion';
      commandInput.ExpressionAttributeValues = { ':expectedVersion': options.expectedVersion };
    }
  }

  await getDocClient().send(new PutCommand(commandInput));
}
