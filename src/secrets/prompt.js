/**
 * Ask for the master password in the terminal without showing it. Enter on an empty line skips
 * (the dashboard's Configuration tab can unlock later).
 */
export function askHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    if (!input.isTTY || typeof input.setRawMode !== 'function') return resolve('');
    output.write(question);
    let value = '';
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    const done = (v) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      output.write('\n');
      resolve(v);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(value);
        if (ch === '\u0003') { output.write('\n'); process.exit(130); } // Ctrl+C
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    input.on('data', onData);
  });
}
