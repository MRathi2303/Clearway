import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';

const cache = new Map();
let ssmClient;

/**
 * Resolve a secret from process.env locally or SSM SecureString on AWS, cached per container.
 */
export async function getSecret(envName, paramEnvName) {
  if (process.env[envName]) {
    return process.env[envName];
  }

  const paramName = paramEnvName ? process.env[paramEnvName] : undefined;
  if (!paramName) return '';

  if (cache.has(paramName)) {
    return cache.get(paramName);
  }

  ssmClient ??= new SSMClient({});
  const res = await ssmClient.send(
    new GetParameterCommand({ Name: paramName, WithDecryption: true }),
  );
  const value = res.Parameter?.Value ?? '';
  cache.set(paramName, value);
  return value;
}
