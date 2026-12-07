#!/usr/bin/env node
// npm run stop: stops the bot started with npm start, also when it runs in the background (after a Telegram /reset).
// It is asked to stop the normal way (SIGTERM), so it saves the account and settings first.
import { readPid, isAlive, pidPath } from '../src/pidFile.js';

const info = readPid();
if (!info) {
  console.log(`No running bot found (no ${pidPath()}). If the port is still busy, stop the program that uses it.`);
  process.exit(0);
}
if (!isAlive(info.pid)) {
  console.log(`The bot (process ${info.pid}) is not running any more.`);
  process.exit(0);
}
console.log(`Stopping the bot (process ${info.pid}, port ${info.port})...`);
try { process.kill(info.pid, 'SIGTERM'); } catch (err) { console.error(`Could not stop it: ${err.message}`); process.exit(1); }
for (let i = 0; i < 60; i++) {
  await new Promise(r => setTimeout(r, 250));
  if (!isAlive(info.pid)) { console.log('Stopped. The account and settings were saved; npm start brings it back.'); process.exit(0); }
}
console.error(`It is still running after 15 seconds. Stop it by hand: kill ${info.pid}`);
process.exit(1);
