// Re-publish dead-lettered events to their original topic, then stop with Ctrl+C.
import { KafkaBus, TOPICS } from '../src/bus/index.js';
const bus = new KafkaBus();
await bus.subscribe('dlq-replay', [TOPICS.dead], async (event) => {
  const { failedTopic, failedGroup, error, ...original } = event;
  // Consumers are idempotent, so groups that already handled the event ignore it.
  await bus.publish(failedTopic, original);
  console.log(`replayed ${original.eventId} -> ${failedTopic} (failed in ${failedGroup}: ${error})`);
});
console.log('Waiting for NEW dead-letter messages... Ctrl+C to stop');
