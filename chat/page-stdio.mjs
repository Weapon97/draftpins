import { createConnection } from 'node:net';

const socket = createConnection(process.argv[2]);
socket.on('error', () => process.exit(1));
socket.on('close', () => process.stdin.destroy());
socket.write(process.env.DRAFTPINS_PAGE_KEY + '\n');
process.stdin.pipe(socket).pipe(process.stdout);
