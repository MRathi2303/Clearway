import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';

const cache = new Map();
const CACHE_TTL_MS = 60_000;
let ssmClient;

/**
 * Resolve a secret from process.env locally or a cached SSM SecureString on AWS.
 */
export async function getSecret(envName, paramEnvName) {
  if (process.env[envName]) {
    return process.env[envName];
  }

  const paramName = paramEnvName ? process.env[paramEnvName] : undefined;
  if (!paramName) return '';

  const cached = cache.get(paramName);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  ssmClient ??= new SSMClient({});
  const res = await ssmClient.send(
    new GetParameterCommand({ Name: paramName, WithDecryption: true }),
  );
  const value = res.Parameter?.Value ?? '';
  cache.set(paramName, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}
