import {setTimeout as delay} from 'node:timers/promises';

const maxAttempts = 24;
const serverSelectionTimeoutMS = 3000;

export async function connectMongo(url, service) {
  const {MongoClient, MongoServerSelectionError} = await import('mongodb');
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const client = new MongoClient(url, {serverSelectionTimeoutMS});
    try {
      return await client.connect();
    } catch (error) {
      await client.close();
      if (!(error instanceof MongoServerSelectionError) || attempt === maxAttempts) {
        throw error;
      }
      const pause = Math.min(1000 * 2 ** (attempt - 1), 5000);
      console.warn(`[${service}] MongoDB ещё недоступна, попытка ${attempt}/${maxAttempts}. Повтор через ${pause} мс.`);
      await delay(pause);
    }
  }
}
