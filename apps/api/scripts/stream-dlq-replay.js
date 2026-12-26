// Replays a stream's dead letters (`<stream>:dlq`) back onto the stream (review round 1, finding 6). Dry run by default.
// Usage: REDIS_URL=... node scripts/stream-dlq-replay.js --stream events:credx.loan-applications.v1 [--execute]
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import { replayStreamDeadLetters } from '../src/platform/stream-consumer.js';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--stream');
  const stream = i > -1 ? process.argv[i + 1] : undefined;
  const execute = process.argv.includes('--execute');
  const url = process.env.REDIS_URL;
  if (!stream || !url) {
    process.stderr.write(
      'usage: REDIS_URL=... node scripts/stream-dlq-replay.js --stream <stream> [--execute]\n',
    );
    process.exit(2);
  }
  const redis = new Redis(url);
  replayStreamDeadLetters(redis, stream, { execute })
    .then((r) =>
      process.stdout.write(`${execute ? 'replayed' : 'would replay (dry run)'} ${r.replayed} entries\n`),
    )
    .finally(() => redis.disconnect());
}
